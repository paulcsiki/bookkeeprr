// Token refresh (P-12): trades the stored refresh token for a new pair at
// POST /api/mobile/auth/refresh. The server rotates in place: the old bearer
// stops working at once, refresh tokens rotated out in the last 60 seconds
// still work (a lost or crossed response), and presenting an older one is
// reuse that signs this install out. So:
//
//   - one refresh at a time per sign-in (single flight): every caller that
//     finds the token rejected joins the refresh already running;
//   - the new pair is saved to the Keychain / Keystore BEFORE any request
//     uses it, and only then published (live session + listeners);
//   - a refresh that finishes after the user signed out, signed in again or
//     switched server never writes its pair back (MP-7);
//   - a caller holding a token that was already rotated just gets the
//     current pair.
//
// 401 from the refresh route means the sign-in is over (expired, reused,
// revoked or a disabled account). Network errors, 5xx and 429 are transient:
// the session stays and a later request tries again.

import { NativeTokenResponse } from '@/api/schemas';
import { deviceLabel } from './device-label';
import { getLiveCreds, sameSession, setLiveCreds } from './live-session';
import { retryAfterSeconds, tooManyAttemptsMessage } from './rate-limit';
import { toast } from '@/state/toastStore';
import { revokeOnServer } from './server-logout';
import { tokenStore, type Credentials } from './token-store';

export type RefreshResult =
  | { kind: 'ok'; creds: Credentials }
  /**
   * The server refused the refresh token: the sign-in is over. `ssoLifetime`
   * when it said why: the single sign-on 7-day lifetime ended
   * (`code: 'sso-lifetime'`).
   */
  | { kind: 'invalid'; ssoLifetime: boolean }
  /**
   * No answer, a server error or a 429: keep the session, try later (not
   * before `retryAfterSeconds`; `rateLimited` for a 429).
   */
  | { kind: 'transient'; retryAfterSeconds: number | null; rateLimited?: boolean }
  /** These credentials are no longer the signed-in session. */
  | { kind: 'stale' };

/** How long the refresh request may take. */
const REFRESH_TIMEOUT_MS = 15_000;

/** Refresh ahead of time once the token has less than this left. */
export const REFRESH_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;

/** A token this close to `expiresAt` counts as expired (clock skew). */
const EXPIRY_SKEW_MS = 60_000;

type Listener = (creds: Credentials) => void;
const listeners = new Set<Listener>();
const inFlight = new Map<string, Promise<RefreshResult>>();
/** In-flight refreshes a non-quiet caller joined (its 429 toast is wanted). */
const loudKeys = new Set<string>();
const cooldowns = new Map<string, { until: number; failures: number; rateLimited: boolean }>();

/** Backoff after a refresh that got no usable answer (no Retry-After). */
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 60_000;

/** Hear about every rotated pair (AuthProvider re-renders with it). */
export function onCredentialsRotated(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Why a sign-in whose refresh was refused ended: `lifetime` (show "Your
 * sign-in expired, scan a new code") when the server said the single sign-on
 * lifetime ended, or, for servers that don't say, when the token is past its
 * `expiresAt` or the sign-in was lifetime-capped; `revoked` otherwise.
 */
export function sessionEndKind(
  creds: Credentials,
  refused?: { ssoLifetime: boolean },
): 'lifetime' | 'revoked' {
  if (refused?.ssoLifetime === true) return 'lifetime';
  return tokenExpired(creds) || creds.lifetimeCapped === true ? 'lifetime' : 'revoked';
}

/** Whether these credentials' token has reached its `expiresAt`. */
export function tokenExpired(creds: Credentials, now: number = Date.now()): boolean {
  const at = Date.parse(creds.expiresAt);
  return Number.isFinite(at) && at - EXPIRY_SKEW_MS <= now;
}

/**
 * Whether to refresh now without waiting for a 401: the token has under
 * REFRESH_AHEAD_MS left, and refreshing can still extend it (a capped sign-in
 * can't, so it is left alone until it ends).
 */
export function shouldRefreshAhead(creds: Credentials, now: number = Date.now()): boolean {
  if (creds.lifetimeCapped === true || !creds.refreshToken) return false;
  const at = Date.parse(creds.expiresAt);
  return Number.isFinite(at) && at - now < REFRESH_AHEAD_MS;
}

/**
 * Refresh the signed-in session that `creds` belong to. Single flight: while
 * one refresh runs, every other call for the same sign-in waits for it. A call
 * with an already rotated token resolves to the current pair at once.
 */
export function refreshSession(
  creds: Credentials,
  opts: RefreshOptions = {},
): Promise<RefreshResult> {
  const live = getLiveCreds();
  if (live === null || !sameSession(live, creds)) return Promise.resolve({ kind: 'stale' });
  if (live.token !== creds.token) return Promise.resolve({ kind: 'ok', creds: live });
  if (!live.refreshToken) return Promise.resolve({ kind: 'invalid', ssoLifetime: false });
  const key = `${live.serverUrl}\n${live.refreshToken}`;
  const running = inFlight.get(key);
  if (running) {
    // A request that joins a quiet background refresh still gets its toast.
    if (opts.quiet !== true) loudKeys.add(key);
    return running;
  }
  // After a refresh that got no answer, a 5xx or a 429, wait before asking
  // again (Retry-After, else 5 s doubling to 60 s): every screen's 401 must
  // not hit the refresh route, whose failures count against the sign-in
  // budget (MR-3).
  const sk = sessionKey(live);
  const wait = cooldowns.get(sk);
  const now = Date.now();
  if (wait && wait.until > now) {
    return Promise.resolve({
      kind: 'transient',
      retryAfterSeconds: Math.ceil((wait.until - now) / 1000),
      rateLimited: wait.rateLimited,
    });
  }
  const p = rotate(live)
    .then((r) => {
      if (r.kind === 'transient') {
        const failures = (wait?.failures ?? 0) + 1;
        const delay =
          r.retryAfterSeconds !== null
            ? r.retryAfterSeconds * 1000
            : Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (failures - 1));
        cooldowns.set(sk, {
          until: Date.now() + delay,
          failures,
          rateLimited: r.rateLimited === true,
        });
        // A request that failed on it says why; a background refresh ahead of
        // expiry (the session still works) stays quiet (MR2-3).
        if (r.rateLimited === true && (opts.quiet !== true || loudKeys.has(key))) {
          toast({
            message: 'Couldn’t renew your sign-in',
            sub: tooManyAttemptsMessage(r.retryAfterSeconds),
            tone: 'err',
          });
        }
      } else {
        cooldowns.delete(sk);
      }
      return r;
    })
    .finally(() => {
      inFlight.delete(key);
      loudKeys.delete(key);
    });
  inFlight.set(key, p);
  return p;
}

export interface RefreshOptions {
  /**
   * A background refresh ahead of expiry: the token still works, so a 429 is
   * not worth a toast (the caller retries after Retry-After).
   */
  quiet?: boolean;
}

/** One sign-in on one server (an install id survives token rotation). */
function sessionKey(c: Credentials): string {
  return `${c.serverUrl}\n${c.installId ?? c.refreshToken}`;
}

async function rotate(from: Credentials): Promise<RefreshResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${from.serverUrl.replace(/\/$/, '')}/api/mobile/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      // `device_name` also names an install paired before device names existed.
      body: JSON.stringify({ refreshToken: from.refreshToken, device_name: deviceLabel() }),
      signal: controller.signal,
    });
  } catch {
    return { kind: 'transient', retryAfterSeconds: null };
  } finally {
    clearTimeout(timer);
  }
  if (typeof res?.status !== 'number') return { kind: 'transient', retryAfterSeconds: null };
  if (res.status === 429) {
    return {
      kind: 'transient',
      retryAfterSeconds: retryAfterSeconds(res.headers?.get('retry-after') ?? null),
      rateLimited: true,
    };
  }
  if (res.status === 401 || res.status === 400) {
    // A refusal for a session that is no longer the signed-in one (signed
    // out, signed in again, re-paired, switched server meanwhile) must not
    // end the new session (MR-2).
    if (!isStillCurrent(from)) return { kind: 'stale' };
    const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
    return { kind: 'invalid', ssoLifetime: body?.code === 'sso-lifetime' };
  }
  if (!res.ok) return { kind: 'transient', retryAfterSeconds: null };
  const parsed = NativeTokenResponse.safeParse(await res.json().catch(() => null));
  if (!parsed.success) return { kind: 'transient', retryAfterSeconds: null };

  // Signed out, re-signed-in or switched while the request ran: this pair
  // belongs to a session that is over. Never save it (MP-7), and revoke it on
  // the server, or it would stay a live paired phone nothing can use (MR2-2).
  if (!isStillCurrent(from)) {
    void revokeOnServer({ ...from, token: parsed.data.token });
    return { kind: 'stale' };
  }
  const oldAt = Date.parse(from.expiresAt);
  const newAt = Date.parse(parsed.data.expiresAt);
  // Built on the live pair, not the one the request started from, so what
  // was learned meanwhile (the account id from /me) is kept (MR-4).
  const base = getLiveCreds() ?? from;
  const next: Credentials = {
    ...base,
    token: parsed.data.token,
    refreshToken: parsed.data.refreshToken,
    expiresAt: parsed.data.expiresAt,
    // The lifetime did not move: the server caps this sign-in (SSO, 7 days).
    lifetimeCapped:
      from.lifetimeCapped === true ||
      (Number.isFinite(oldAt) && Number.isFinite(newAt) && newAt <= oldAt + EXPIRY_SKEW_MS),
  };

  try {
    await tokenStore.save(next);
  } catch {
    // Keep going in memory: the old pair is dead on the server already, and
    // the next save (a later refresh, a sign-in) writes the store again.
  }
  if (!isStillCurrent(from)) {
    // The session changed during the save: put the store back to the truth.
    const now = getLiveCreds();
    try {
      if (now === null) await tokenStore.clear();
      else await tokenStore.save(now);
    } catch {
      /* best effort */
    }
    void revokeOnServer(next);
    return { kind: 'stale' };
  }
  setLiveCreds(next);
  for (const l of listeners) l(next);
  return { kind: 'ok', creds: next };
}

/** `from` is still exactly the signed-in pair (same sign-in, not yet rotated). */
function isStillCurrent(from: Credentials): boolean {
  const live = getLiveCreds();
  return live !== null && sameSession(live, from) && live.refreshToken === from.refreshToken;
}

/** Test hook: forget refreshes in flight and listeners. */
export function __resetSessionRefresh(): void {
  inFlight.clear();
  loudKeys.clear();
  cooldowns.clear();
  listeners.clear();
}
