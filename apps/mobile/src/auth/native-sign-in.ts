// Native (in-app form) sign-in against the server's anonymous mobile routes:
//   POST /api/mobile/auth/login            -> tokens | TOTP challenge | must change
//   POST /api/mobile/auth/login/totp       -> tokens | must change
//   POST /api/mobile/auth/change-password  -> tokens
//   POST /api/mobile/auth/register-first-admin -> tokens (201)
// Every token-minting body carries `device_name` (deviceLabel), which labels
// the token in Account > Devices > Paired phones (the server otherwise falls
// back to the User-Agent).
// None of these set a cookie, and none of them is called with stored
// credentials, so a 401 (or a 429 rate limit) here is a form error, never a
// sign-out. The password and two-factor steps send the server's known-device
// token (X-Bookkeeprr-Device, see known-device-store.ts) when we have one for
// this server, and every completed sign-in stores the fresh one it returns.

import {
  FirstRunPaths,
  HandshakeResponse,
  NativeLoginResponse,
  NativeTokenResponse,
  OidcInfoResponse,
} from '@/api/schemas';
import type { Credentials } from './token-store';
import { knownDeviceStore } from './known-device-store';
import { classifyServerUrl, serverUrlRefusal } from '@bookkeeprr/logic';
import { TLS_ERROR_TEXT, transportErrorText } from './transport-error';
import { deviceLabel } from './device-label';
import { retryAfterSeconds, tooManyAttemptsMessage } from './rate-limit';

const TIMEOUT_MS = 15_000;

export type NativeAuthErrorKind =
  /** 401: wrong credentials / code, or an expired challenge. */
  | 'invalid'
  /** 401 "Account disabled": right password, but an admin disabled the account. */
  | 'disabled'
  /** 403: password sign-in is turned off on this server (SSO only). */
  | 'sso_only'
  /** 400: the server refused the input (password policy, bad email). */
  | 'rejected'
  /** 409: the first admin already exists. */
  | 'conflict'
  /** 429: too many failed attempts; try again after `retryAfterSeconds`. */
  | 'rate_limited'
  /** No response at all (network, timeout). */
  | 'unreachable'
  /** Plain http outside the home network: refused before any request. */
  | 'insecure'
  /** Anything else. */
  | 'server';

export class NativeAuthError extends Error {
  readonly kind: NativeAuthErrorKind;
  readonly status: number;
  /** Seconds to wait, from the 429's Retry-After header (null otherwise). */
  readonly retryAfterSeconds: number | null;
  constructor(
    kind: NativeAuthErrorKind,
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'NativeAuthError';
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function base(serverUrl: string): string {
  return serverUrl.replace(/\/+$/, '');
}

type Reply = { status: number; body: unknown; retryAfter: string | null };

async function request(
  serverUrl: string,
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown; knownDevice?: boolean },
): Promise<Reply> {
  const refusal = serverUrlRefusal(serverUrl);
  if (refusal) throw new NativeAuthError('insecure', 0, refusal);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (init.knownDevice) {
    const device = await knownDeviceStore.get(base(serverUrl));
    if (device !== null) headers['X-Bookkeeprr-Device'] = device;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${base(serverUrl)}${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? null : JSON.stringify(init.body),
      signal: controller.signal,
    });
  } catch {
    throw new NativeAuthError(
      'unreachable',
      0,
      "Couldn't reach the server. Check your connection and try again.",
    );
  } finally {
    clearTimeout(timer);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* no JSON body */
  }
  return { status: res.status, body, retryAfter: res.headers.get('retry-after') };
}

export { formatWait } from './rate-limit';

function messageOf(body: unknown): string | null {
  if (body && typeof body === 'object' && 'message' in body) {
    const m = (body as { message: unknown }).message;
    if (typeof m === 'string' && m.length > 0) return m;
  }
  return null;
}

function fail(reply: Reply, fallback401: string, fallback400?: string): never {
  const { status, body } = reply;
  const msg = messageOf(body);
  if (status === 429) {
    // Rate limited: a form error with the wait time, never a sign-out.
    const wait = retryAfterSeconds(reply.retryAfter);
    throw new NativeAuthError('rate_limited', status, tooManyAttemptsMessage(wait), wait);
  }
  if (status === 401) {
    // The server reveals this only after the correct password.
    if (msg === 'Account disabled') {
      throw new NativeAuthError(
        'disabled',
        status,
        'This account is disabled. Ask an admin to turn it back on.',
      );
    }
    throw new NativeAuthError('invalid', status, fallback401);
  }
  if (status === 403) {
    throw new NativeAuthError(
      'sso_only',
      status,
      msg ?? 'Password sign-in is turned off on this server. Use single sign-on.',
    );
  }
  if (status === 400)
    throw new NativeAuthError('rejected', status, fallback400 ?? msg ?? 'Check what you entered.');
  if (status === 409) throw new NativeAuthError('conflict', status, msg ?? 'Already set up.');
  throw new NativeAuthError(
    'server',
    status,
    `The server answered with an error (HTTP ${status}).`,
  );
}

export type SignInStep =
  | { kind: 'done'; creds: Credentials }
  | { kind: 'totp'; challengeToken: string }
  | { kind: 'change_password'; changeToken: string };

/** Keep the known-device token a completed sign-in returned (older servers send none). */
async function rememberDevice(serverUrl: string, token: string | undefined): Promise<void> {
  if (!token) return;
  try {
    await knownDeviceStore.save(base(serverUrl), token);
  } catch {
    // Secure storage refused: the sign-in still succeeded; carry on without it.
  }
}

async function toStep(
  serverUrl: string,
  certFingerprint: string | null,
  raw: unknown,
): Promise<SignInStep> {
  const parsed = NativeLoginResponse.safeParse(raw);
  if (!parsed.success) {
    throw new NativeAuthError('server', 200, "The server's reply wasn't understood.");
  }
  const d = parsed.data;
  if ('requiresTotp' in d) return { kind: 'totp', challengeToken: d.challengeToken };
  if ('mustChangePassword' in d) return { kind: 'change_password', changeToken: d.changeToken };
  await rememberDevice(serverUrl, d.knownDeviceToken);
  return {
    kind: 'done',
    creds: {
      serverUrl: base(serverUrl),
      token: d.token,
      refreshToken: d.refreshToken,
      expiresAt: d.expiresAt,
      certFingerprint,
    },
  };
}

async function toCreds(
  serverUrl: string,
  certFingerprint: string | null,
  raw: unknown,
): Promise<Credentials> {
  const parsed = NativeTokenResponse.safeParse(raw);
  if (!parsed.success) {
    throw new NativeAuthError('server', 200, "The server's reply wasn't understood.");
  }
  await rememberDevice(serverUrl, parsed.data.knownDeviceToken);
  return {
    serverUrl: base(serverUrl),
    token: parsed.data.token,
    refreshToken: parsed.data.refreshToken,
    expiresAt: parsed.data.expiresAt,
    certFingerprint,
  };
}

export async function signInWithPassword(
  serverUrl: string,
  username: string,
  password: string,
  certFingerprint: string | null,
): Promise<SignInStep> {
  const reply = await request(serverUrl, '/api/mobile/auth/login', {
    method: 'POST',
    body: { username: username.trim(), password, device_name: deviceLabel() },
    knownDevice: true,
  });
  if (reply.status !== 200) fail(reply, 'Wrong email or password.');
  return await toStep(serverUrl, certFingerprint, reply.body);
}

export async function verifyTwoFactor(
  serverUrl: string,
  challengeToken: string,
  code: string,
  certFingerprint: string | null,
): Promise<SignInStep> {
  const reply = await request(serverUrl, '/api/mobile/auth/login/totp', {
    method: 'POST',
    body: { challengeToken, code, device_name: deviceLabel() },
    knownDevice: true,
  });
  if (reply.status !== 200) {
    const msg = messageOf(reply.body) ?? '';
    const fallback401 = /too many wrong codes/i.test(msg)
      ? 'Too many wrong codes. Go back and sign in again.'
      : /expired|sign in again/i.test(msg)
        ? 'This sign-in expired. Go back and sign in again.'
        : /just used/i.test(msg)
          ? // The code was already used (say, on the web a moment ago).
            'This code was just used. Wait for the next code and try again.'
          : "That code didn't match. Codes change every 30 seconds.";
    // 400 "Invalid state.": the account changed between the password and the
    // code (disabled, or 2FA turned off).
    const fallback400 = /invalid state/i.test(msg)
      ? "This sign-in can't be finished. The account may have been disabled. Go back and try again, or ask an admin."
      : undefined;
    fail(reply, fallback401, fallback400);
  }
  return await toStep(serverUrl, certFingerprint, reply.body);
}

export async function chooseNewPassword(
  serverUrl: string,
  changeToken: string,
  newPassword: string,
  certFingerprint: string | null,
): Promise<Credentials> {
  const reply = await request(serverUrl, '/api/mobile/auth/change-password', {
    method: 'POST',
    body: { changeToken, newPassword, device_name: deviceLabel() },
  });
  if (reply.status !== 200) fail(reply, 'This sign-in expired. Go back and sign in again.');
  return await toCreds(serverUrl, certFingerprint, reply.body);
}

export async function registerFirstAdmin(
  serverUrl: string,
  email: string,
  password: string,
  certFingerprint: string | null,
): Promise<Credentials> {
  const reply = await request(serverUrl, '/api/mobile/auth/register-first-admin', {
    method: 'POST',
    body: { email: email.trim(), password, device_name: deviceLabel() },
  });
  if (reply.status !== 201 && reply.status !== 200) fail(reply, 'Could not create the account.');
  return await toCreds(serverUrl, certFingerprint, reply.body);
}

/** SSO button label; null when the server has no SSO or the call fails. */
export async function fetchOidcInfo(serverUrl: string): Promise<OidcInfoResponse | null> {
  try {
    const { status, body } = await request(serverUrl, '/api/auth/oidc/info', { method: 'GET' });
    if (status !== 200) return null;
    const parsed = OidcInfoResponse.safeParse(body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** First-run path check (open while setting up). */
export async function checkFirstRunPaths(
  serverUrl: string,
  mediaRoot?: string,
  client?: { get: <T = unknown>(path: string) => Promise<T> } | null,
): Promise<FirstRunPaths> {
  const q = mediaRoot ? `?mediaRoot=${encodeURIComponent(mediaRoot)}` : '';
  // Once the admin exists the server requires the admin's credentials here:
  // the wizard creates the account first, so it signs this with that token.
  if (client) return FirstRunPaths.parse(await client.get(`/api/first-run/check-paths${q}`));
  const reply = await request(serverUrl, `/api/first-run/check-paths${q}`, {
    method: 'GET',
  });
  if (reply.status !== 200) fail(reply, 'Could not check the folders.');
  return FirstRunPaths.parse(reply.body);
}

// ---------------------------------------------------------------- probe ----

export type ProbeFailure = 'unreachable' | 'not_bookkeeprr' | 'tls' | 'insecure';
export type ProbeResult =
  { ok: true; info: HandshakeResponse } | { ok: false; kind: ProbeFailure; message: string };

/**
 * Turn what the user typed into the URL we will use: trimmed, no trailing
 * slashes, `https://` when no scheme was given. '' for empty input.
 */
export function normalizeServerUrl(input: string): string {
  const u = input.trim().replace(/\/+$/, '');
  if (!u) return '';
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

/** A plausible http(s) URL with a host. */
export function isPlausibleServerUrl(url: string): boolean {
  return /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(url) && !/^https?:\/\/$/i.test(url);
}

/** Probe `<url>/api/mobile/handshake` and classify the failure modes the UI shows. */
export async function probeServer(serverUrl: string): Promise<ProbeResult> {
  // Plain http only on the home network (MP-12): refuse before any request.
  const refusal = serverUrlRefusal(serverUrl);
  if (refusal) return { ok: false, kind: 'insecure', message: refusal };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${base(serverUrl)}/api/mobile/handshake`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (e: unknown) {
    // Our own timeout is never a TLS failure.
    const timedOut = controller.signal.aborted;
    let msg = e instanceof Error ? e.message : String(e);
    // RN's fetch hides the native error ("Network request failed"): recover it
    // so a TLS failure can be told apart from a refused connection.
    if (!timedOut && !TLS_ERROR_TEXT.test(msg)) {
      msg =
        (await transportErrorText(`${base(serverUrl)}/api/mobile/handshake`, TIMEOUT_MS)) ?? msg;
    }
    // Platform TLS error text (the trust-cert flow and the http fallback rely on it).
    if (!timedOut && TLS_ERROR_TEXT.test(msg)) {
      return {
        ok: false,
        kind: 'tls',
        message: "This server's certificate isn't trusted by your device.",
      };
    }
    return {
      ok: false,
      kind: 'unreachable',
      message: 'Check the address and that this device is on the same network or VPN as the server.',
    };
  } finally {
    clearTimeout(timer);
  }
  let raw: unknown = null;
  try {
    raw = await res.json();
  } catch {
    /* not JSON: not bookkeeprr */
  }
  const parsed = res.ok ? HandshakeResponse.safeParse(raw) : null;
  if (!parsed || !parsed.success || parsed.data.brand !== 'bookkeeprr') {
    return {
      ok: false,
      kind: 'not_bookkeeprr',
      message: "Something answered, but it isn't bookkeeprr. Check the address and port.",
    };
  }
  return { ok: true, info: parsed.data };
}

export interface TypedProbe {
  result: ProbeResult;
  /** The URL the result is for (http when the fallback answered). */
  url: string;
  /** https failed with a TLS error and the home-network http address answered. */
  httpsFailed: boolean;
}

/**
 * Probe what the user typed (MP3-2). With no scheme, https comes first. For a
 * home-network host only, an https TLS or certificate failure (not a timeout
 * or a refused connection) is retried over http; if http answers, that is the
 * result and `httpsFailed` is set so the screen can say so. A public host, or
 * an explicit scheme, is probed as typed.
 */
export async function probeTypedServer(input: string): Promise<TypedProbe> {
  const url = normalizeServerUrl(input);
  const result = await probeServer(url);
  const typedScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input.trim());
  if (result.ok || result.kind !== 'tls' || typedScheme) {
    return { result, url, httpsFailed: false };
  }
  const httpUrl = url.replace(/^https:\/\//i, 'http://');
  if (classifyServerUrl(httpUrl) !== 'home-http') return { result, url, httpsFailed: false };
  const viaHttp = await probeServer(httpUrl);
  if (!viaHttp.ok) return { result, url, httpsFailed: false };
  return { result: viaHttp, url: httpUrl, httpsFailed: true };
}

/** Where a successful probe leads: first-admin setup or sign-in. */
export function needsFirstAdmin(info: HandshakeResponse): boolean {
  return info.setup_required && info.admin_exists !== true;
}
