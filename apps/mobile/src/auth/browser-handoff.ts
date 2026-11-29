import { ExchangeResponse } from '@/api/schemas';
import type { Credentials } from './token-store';
import { deviceLabel } from './device-label';
import { retryAfterSeconds, tooManyAttemptsMessage } from './rate-limit';

export function buildLoginUrl(serverUrl: string): string {
  const base = serverUrl.replace(/\/$/, '');
  const returnTo = encodeURIComponent('bookkeeprr://auth/callback');
  return `${base}/login?return_to=${returnTo}`;
}

/** Single sign-on straight to the IdP (the server's GET /api/auth/oidc/start). */
export function buildSsoUrl(serverUrl: string): string {
  const base = serverUrl.replace(/\/$/, '');
  const returnTo = encodeURIComponent('bookkeeprr://auth/callback');
  return `${base}/api/auth/oidc/start?return_to=${returnTo}`;
}

/**
 * A refused `POST /api/mobile/exchange`. `message` is the server's own
 * explanation when it sent one (disabled account, temporary password), so
 * sign-in screens can show it as is; otherwise `exchange failed: <status>`.
 */
export class ExchangeError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly serverMessage: string | null;
  /** 429: seconds from Retry-After (null when absent or not a 429). */
  readonly retryAfterSeconds: number | null;
  constructor(
    status: number,
    code: string | null,
    serverMessage: string | null,
    retryAfter: number | null = null,
  ) {
    super(serverMessage ?? `exchange failed: ${status}`);
    this.name = 'ExchangeError';
    this.status = status;
    this.code = code;
    this.serverMessage = serverMessage;
    this.retryAfterSeconds = retryAfter;
  }
}

/** How long the exchange may take before it is treated as unreachable. */
const EXCHANGE_TIMEOUT_MS = 15_000;

export async function exchangeCode(
  serverUrl: string,
  code: string,
  certFingerprint: string | null,
): Promise<Credentials> {
  // A server that accepts the connection but stalls must not leave the
  // scanner or the SSO button spinning forever (same 15 s as native sign-in).
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXCHANGE_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${serverUrl.replace(/\/$/, '')}/api/mobile/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      // `device_name` labels the token and tells the web pair dialog who scanned.
      body: JSON.stringify({ exchange_code: code, device_name: deviceLabel() }),
      signal: controller.signal,
    });
  } catch {
    throw new ExchangeError(0, 'unreachable', null);
  } finally {
    clearTimeout(timer);
  }
  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const body = (raw ?? {}) as { error?: unknown; message?: unknown };
    throw new ExchangeError(
      res.status,
      typeof body.error === 'string' ? body.error : null,
      typeof body.message === 'string' && body.message.trim() !== '' ? body.message : null,
      res.status === 429 ? retryAfterSeconds(res.headers.get('retry-after')) : null,
    );
  }
  const parsed = ExchangeResponse.parse(raw);
  return {
    serverUrl,
    token: parsed.token,
    refreshToken: parsed.refresh_token,
    expiresAt: parsed.expires_at,
    certFingerprint,
  };
}

/** What a browser (SSO / web) sign-in shows when the exchange fails. */
export function exchangeErrorMessage(e: unknown): string {
  if (e instanceof ExchangeError) {
    // Too many failed codes from this address: wait, the code itself is fine.
    if (e.status === 429) return tooManyAttemptsMessage(e.retryAfterSeconds);
    if (e.status === 401) return 'This sign-in expired. Try again.';
    if (e.status === 0) return "Couldn't reach the server. Check your connection and try again.";
    if (e.serverMessage !== null && e.status !== 500) return e.serverMessage;
  }
  return 'Sign-in failed. Try again.';
}
