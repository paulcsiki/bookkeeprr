import type { Credentials } from '@/auth/token-store';
import { requestServerRecheck, useConnectivity } from '@/state/connectivityStore';
import { noteSessionExpired } from '@/auth/sign-out-reason';
import { getLiveCreds, isReplacedSession } from '@/auth/live-session';
import { refreshSession, sessionEndKind } from '@/auth/session-refresh';
import { tooManyAttemptsMessage } from '@/auth/rate-limit';
import { PUBLIC_HTTP_MESSAGE, serverUrlRefusal } from '@bookkeeprr/logic';

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown, message: string) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/**
 * A 401 the app could not renew for now: the refresh got no answer, a server
 * error or a 429 (or is waiting out its backoff). The session is still signed
 * in, unlike a real 401 sign-out, so callers that stay quiet on a 401 (the
 * sign-out already happened) must show `message` for this one instead.
 */
export class SessionNotRenewedError extends ApiError {
  constructor(message: string, what: string) {
    super(401, { message }, `${what} failed: 401 (not renewed)`);
    this.name = 'SessionNotRenewedError';
  }
}

/**
 * A 401 that signed this phone out (or came from a replaced session): the
 * reset to onboarding is the feedback, so show nothing. False for a renewal
 * that failed for now (SessionNotRenewedError), which needs its message shown.
 */
export function isSignedOut401(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401 && !(err instanceof SessionNotRenewedError);
}

/** The "couldn't renew your sign-in" message of a SessionNotRenewedError, else null. */
export function notRenewedMessage(err: unknown): string | null {
  if (!(err instanceof SessionNotRenewedError)) return null;
  const m = (err.body as { message?: unknown } | null)?.message;
  return typeof m === 'string' ? m : null;
}

/**
 * The server is plain http outside the home network, or its address is one a
 * URL parser would rewrite: refused before any request (MP-12). Not a network
 * failure (connectivity is untouched) and not an auth failure (never signs
 * out).
 */
export class InsecureServerError extends Error {
  constructor(message: string = PUBLIC_HTTP_MESSAGE) {
    super(message);
    this.name = 'InsecureServerError';
  }
}

/** Per-call extras (the Authorization header is always the client's own). */
export interface RequestOptions {
  headers?: Record<string, string>;
  /** Replaces the default 30 s ceiling for a call known to be slow. */
  timeoutMs?: number;
}

export interface ApiClient {
  get: <T = unknown>(path: string, opts?: RequestOptions) => Promise<T>;
  post: <T = unknown>(path: string, body: unknown, opts?: RequestOptions) => Promise<T>;
  put: <T = unknown>(path: string, body: unknown) => Promise<T>;
  patch: <T = unknown>(path: string, body: unknown) => Promise<T>;
  delete: <T = unknown>(path: string, body?: unknown) => Promise<T>;
}

export interface ClientOptions {
  onAuthFail?: () => void;
}

// Hard ceiling on a single request. Without it, a server that accepts the
// connection but never responds (e.g. a handler blocked on an unreachable
// qBittorrent) leaves the fetch pending forever — which surfaces as a screen
// stuck on its loading skeleton. With it, the request aborts and the query
// settles into an error state the UI can show + retry.
const REQUEST_TIMEOUT_MS = 30_000;

export function createApiClient(initial: Credentials, opts: ClientOptions = {}): ApiClient {
  async function call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    extra: RequestOptions = {},
  ): Promise<T> {
    return send<T>(initial, method, path, body, extra, false);
  }
  async function send<T>(
    creds: Credentials,
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body: unknown,
    extra: RequestOptions,
    retried: boolean,
  ): Promise<T> {
    const refusal = serverUrlRefusal(creds.serverUrl);
    if (refusal) throw new InsecureServerError(refusal);
    const url = `${creds.serverUrl.replace(/\/$/, '')}${path}`;
    const controller = new AbortController();
    const timeoutMs = extra.timeoutMs ?? REQUEST_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // A FormData body goes as multipart (fetch sets the boundary header).
    const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          ...extra.headers,
          Accept: 'application/json',
          ...(multipart ? {} : { 'Content-Type': 'application/json' }),
          Authorization: `Bearer ${creds.token}`,
        },
        body: body === undefined ? null : multipart ? body : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        // One slow request (a long release search, a handler stuck on an
        // unreachable torrent client) timing out says nothing about the server
        // as a whole: don't mark it unreachable (that pauses every query).
        // Let a quick health ping decide instead.
        requestServerRecheck();
        throw new ApiError(0, null, `${method} ${path} timed out after ${timeoutMs}ms`);
      }
      // A connection-level failure: the server is not reachable from here.
      useConnectivity.getState().noteServerReachable(false);
      throw err;
    } finally {
      clearTimeout(timer);
    }
    // A Response was received — regardless of status (even 4xx/5xx, which throw
    // an ApiError below) bytes came back, so the server is reachable.
    useConnectivity.getState().noteServerReachable(true);
    // Only 401 means the stored credentials are no longer good → sign out and
    // bounce to onboarding. 403 is "authenticated but not allowed" (e.g. a
    // non-admin hitting an admin route) — surface it as an error; do NOT sign
    // out, or visiting an admin-only screen as a non-admin would log you out.
    //
    // A late 401 for a request made with credentials that are no longer the
    // signed-in session (the user signed in again, re-paired or switched
    // server while it was in flight) must not sign out the new session.
    //
    // For the signed-in session a 401 first tries a token refresh (P-12): once
    // per request, joining any refresh already running, then the request goes
    // again with the new token. Only a refused refresh (or a 401 on the retry)
    // signs out; a refresh that couldn't reach the server keeps the session.
    if (res.status === 401 && !isReplacedSession(creds)) {
      let refused: { ssoLifetime: boolean } | undefined;
      if (!retried && getLiveCreds() !== null) {
        const r = await refreshSession(creds);
        if (r.kind === 'ok') return send<T>(r.creds, method, path, body, extra, true);
        // Re-check after the wait: a sign-in, re-pair or server switch while the
        // refresh ran must not be signed out by its answer (MR-2).
        if (r.kind === 'stale' || isReplacedSession(creds)) {
          throw new ApiError(401, null, `${method} ${path} failed: 401 (session replaced)`);
        }
        if (r.kind === 'transient') {
          // Not renewed for now (no answer, a server error, or rate limited):
          // keep the session and say why, with the wait when there is one.
          const message = r.rateLimited
            ? tooManyAttemptsMessage(r.retryAfterSeconds)
            : 'Couldn’t renew your sign-in. Try again in a moment.';
          throw new SessionNotRenewedError(message, `${method} ${path}`);
        }
        refused = r;
      }
      // Tell the sign-out that follows it was an expiry, not the user's choice,
      // and whether the sign-in reached the end of its lifetime (the server's
      // `sso-lifetime`, else a token past `expiresAt`): single sign-on phones
      // re-pair weekly.
      noteSessionExpired(sessionEndKind(creds, refused));
      opts.onAuthFail?.();
    }
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      /* no body */
    }
    if (!res.ok) {
      throw new ApiError(res.status, parsed, `${method} ${path} failed: ${res.status}`);
    }
    return parsed as T;
  }
  return {
    get: <T>(p: string, o?: RequestOptions) => call<T>('GET', p, undefined, o),
    post: <T>(p: string, b: unknown, o?: RequestOptions) => call<T>('POST', p, b, o),
    put: <T>(p: string, b: unknown) => call<T>('PUT', p, b),
    patch: <T>(p: string, b: unknown) => call<T>('PATCH', p, b),
    delete: <T>(p: string, b?: unknown) => call<T>('DELETE', p, b),
  };
}
