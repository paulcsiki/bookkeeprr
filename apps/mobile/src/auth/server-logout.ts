// The app's own sign-out tells the server too (POST /api/mobile/auth/logout,
// Bearer): it deletes this phone's token and its refresh token, so a copy of
// them stops working at once, and with `device_token` it also removes this
// install's push registration. Best effort and never in the way: a 5 s
// ceiling, errors ignored, and the local sign-out never waits for it. Signed
// out offline, or when the server did not run it (no answer, 5xx, 429), it is
// kept in the Keychain and sent the next time the phone is online, then
// dropped (MP7-8, MP8-1). Not called
// after "Sign out everywhere" or an account deletion (the server already
// revoked everything) or after a 401.

import { isOnlineNow, useConnectivity } from '@/state/connectivityStore';
import { serverUrlRefusal } from '@bookkeeprr/logic';
import * as SecureStore from '@/lib/secure-storage';
import { retryAfterSeconds } from './rate-limit';
import type { Credentials } from './token-store';
import { sameServer } from './live-session';

const LOGOUT_TIMEOUT_MS = 5_000;

/** Keychain key of the sign-outs still to tell their server about. */
export const PENDING_LOGOUT_KEY = 'bookkeeprr.pending-logout.v1';

/** A queued sign-out older than this is dropped (its token has expired anyway). */
const PENDING_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** At most this many queued sign-outs are kept. */
const PENDING_MAX = 5;

export interface PendingLogout {
  serverUrl: string;
  token: string;
  deviceToken: string | null;
  at: number;
  /** The server's stable id and the account, when known (R10-1). */
  serverId?: string;
  userId?: number;
  /** Not before this (epoch ms): a 429's Retry-After. */
  notBefore?: number;
}

/**
 * `done`: the server ran the logout (2xx) or the token is already dead (401),
 * the only answers the route gives on purpose. `retry`: anything else (5xx,
 * 408, 429 from a proxy or the limiter, no answer at all): the route did not
 * run, so the token is still valid (MP8-1). `retryAfterMs` from a 429.
 */
type Sent = { kind: 'done' } | { kind: 'retry'; retryAfterMs?: number };

/** POST the logout. */
function postLogout(serverUrl: string, token: string, deviceToken: string | null): Promise<Sent> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOGOUT_TIMEOUT_MS);
  // Never throws, not even synchronously (a test double or a bad URL).
  return Promise.resolve()
    .then(() =>
      fetch(`${serverUrl.replace(/\/$/, '')}/api/mobile/auth/logout`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(deviceToken ? { device_token: deviceToken } : {}),
        signal: controller.signal,
      }),
    )
    .then((res): Sent => {
      const status = typeof res?.status === 'number' ? res.status : 0;
      if ((status >= 200 && status < 300) || status === 401) return { kind: 'done' };
      if (status === 429) {
        const wait = retryAfterSeconds(res?.headers?.get?.('retry-after') ?? null);
        return wait !== null ? { kind: 'retry', retryAfterMs: wait * 1000 } : { kind: 'retry' };
      }
      return { kind: 'retry' };
    })
    .catch((): Sent => ({ kind: 'retry' }))
    .finally(() => clearTimeout(timer));
}

async function loadPending(): Promise<PendingLogout[]> {
  try {
    const raw = await SecureStore.getItemAsync(PENDING_LOGOUT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is PendingLogout =>
        typeof p === 'object' &&
        p !== null &&
        typeof (p as PendingLogout).serverUrl === 'string' &&
        typeof (p as PendingLogout).token === 'string' &&
        typeof (p as PendingLogout).at === 'number',
    );
  } catch {
    return [];
  }
}

async function savePending(list: PendingLogout[]): Promise<void> {
  try {
    if (list.length === 0) await SecureStore.deleteItemAsync(PENDING_LOGOUT_KEY);
    else await SecureStore.setItemAsync(PENDING_LOGOUT_KEY, JSON.stringify(list));
  } catch {
    // Keychain unavailable: the sign-out simply isn't retried.
  }
}

/**
 * The queue is read-modify-written under one lock (MP8-2), so a sign-out
 * queued while a flush is sending can't be overwritten by the flush's save.
 */
let lock: Promise<unknown> = Promise.resolve();
function withQueue<T>(
  fn: (list: PendingLogout[]) => Promise<{ next: PendingLogout[]; out: T }>,
): Promise<T> {
  const run = lock.then(async () => {
    const { next, out } = await fn(await loadPending());
    await savePending(next);
    return out;
  });
  lock = run.catch(() => undefined);
  return run;
}

function queueLogout(p: PendingLogout): Promise<void> {
  return withQueue(async (list) => ({
    next: [...list.filter((x) => x.token !== p.token), p].slice(-PENDING_MAX),
    out: undefined,
  }));
}

/**
 * Fire the server-side sign-out for `creds`; resolves when it settled (tests).
 * `deviceToken` (this install's push token) also removes the push
 * registration, so the phone stops receiving the account's notifications.
 * Offline, or with no answer, it is queued for the next time the phone is
 * online.
 */
export async function revokeOnServer(
  creds: Credentials,
  deviceToken?: string | null,
): Promise<void> {
  if (serverUrlRefusal(creds.serverUrl)) return;
  const pending: PendingLogout = {
    serverUrl: creds.serverUrl,
    token: creds.token,
    deviceToken: deviceToken ?? null,
    at: Date.now(),
    ...(creds.serverId ? { serverId: creds.serverId } : {}),
    ...(typeof creds.userId === 'number' ? { userId: creds.userId } : {}),
  };
  if (!isOnlineNow()) {
    await queueLogout(pending);
    return;
  }
  const sent = await postLogout(creds.serverUrl, creds.token, deviceToken ?? null);
  if (sent.kind === 'retry') {
    await queueLogout(
      sent.retryAfterMs !== undefined
        ? { ...pending, notBefore: Date.now() + sent.retryAfterMs }
        : pending,
    );
  }
}

let flushing: Promise<void> | null = null;

/** Push tokens being registered right now (R11-2): their logouts wait. */
const registering = new Set<string>();
let skippedForRegister = false;

/**
 * Call before registering `deviceToken`: a queued logout carrying it is not
 * sent until the returned release runs, and a send of it already in progress
 * is waited for, so no logout lands after the registration (R10-2). The
 * token is dropped from those logouts only when the registration succeeded
 * (`forgetQueuedPushToken`, R11-2); release then lets them go.
 */
export async function holdQueuedPushToken(deviceToken: string): Promise<() => void> {
  registering.add(deviceToken);
  await lock.catch(() => undefined);
  return () => {
    registering.delete(deviceToken);
    if (skippedForRegister && registering.size === 0) {
      skippedForRegister = false;
      void flushPendingLogouts();
    }
  };
}

/**
 * Send the queued sign-outs (online only, one run at a time). A 2xx or a 401
 * (the token already died) ends one; anything else (5xx, 429 after its
 * Retry-After, no answer) keeps it for the next try; one older than 30 days is
 * dropped unsent.
 */
export function flushPendingLogouts(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    if (!isOnlineNow()) return;
    const tokens = (await loadPending()).map((p) => p.token);
    // One entry at a time, each read and settled under the lock (R10-2): a
    // push token dropped by a registration since the run started is not
    // sent, and a registration waits until a send of its token is over.
    for (const token of tokens) {
      if (!isOnlineNow()) return;
      await withQueue(async (current) => {
        const p = current.find((x) => x.token === token);
        if (!p) return { next: current, out: undefined };
        const now = Date.now();
        if (now - p.at > PENDING_MAX_AGE_MS || serverUrlRefusal(p.serverUrl)) {
          return { next: current.filter((x) => x !== p), out: undefined };
        }
        if (p.notBefore !== undefined && p.notBefore > now)
          return { next: current, out: undefined };
        if (p.deviceToken && registering.has(p.deviceToken)) {
          skippedForRegister = true; // sent once the registration settled
          return { next: current, out: undefined };
        }
        const sent = await postLogout(p.serverUrl, p.token, p.deviceToken);
        if (sent.kind === 'done') return { next: current.filter((x) => x !== p), out: undefined };
        if (sent.retryAfterMs === undefined) return { next: current, out: undefined };
        const notBefore = Date.now() + sent.retryAfterMs;
        return {
          next: current.map((x) => (x === p ? { ...x, notBefore } : x)),
          out: undefined,
        };
      });
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** Send queued sign-outs now and whenever the phone comes back online. */
export function startPendingLogoutSender(): () => void {
  void flushPendingLogouts();
  let wasOnline = isOnlineNow();
  return useConnectivity.subscribe(() => {
    const online = isOnlineNow();
    if (online && !wasOnline) void flushPendingLogouts();
    wasOnline = online;
  });
}

/**
 * This phone is about to register its push token for `owner` again (the same
 * account signed back in, R9-5): a queued logout of that same account on that
 * same server must not unregister it, so the token is dropped from it; its
 * bearer is still revoked. Queued logouts of other servers or accounts keep
 * the token, or those would go on pushing to this phone (R10-1). Waits for a
 * send in progress (the queue lock), so call it before registering (R10-2).
 */
export function forgetQueuedPushToken(
  deviceToken: string,
  owner: { serverUrl: string; serverId?: string | undefined; userId: number },
): Promise<void> {
  return withQueue(async (list) => ({
    next: list.map((p) =>
      p.deviceToken === deviceToken &&
      p.userId === owner.userId &&
      sameServer(p, { serverUrl: owner.serverUrl, serverId: owner.serverId })
        ? { ...p, deviceToken: null }
        : p,
    ),
    out: undefined,
  }));
}
