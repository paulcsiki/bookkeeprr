import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Optional one-time setup token (`BOOKKEEPRR_SETUP_TOKEN`). When set, the
 * steps that run before any account exists (creating the first admin, the
 * first-run probe and write routes) require it, so an install reachable from
 * a network before its owner opens it cannot be claimed by someone else.
 * Unset, first-run behaves as before.
 *
 * Clients send it as `setupToken` in the register-first-admin body, or in the
 * `X-Bookkeeprr-Setup-Token` header (first-run routes; register accepts the
 * header too).
 */
export const SETUP_TOKEN_ENV = 'BOOKKEEPRR_SETUP_TOKEN';
export const SETUP_TOKEN_HEADER = 'x-bookkeeprr-setup-token';

export const SETUP_TOKEN_MESSAGE =
  'This server needs its setup token to be set up. Find it in the BOOKKEEPRR_SETUP_TOKEN setting of the server.';

function configured(): string | null {
  const v = process.env[SETUP_TOKEN_ENV]?.trim();
  return v !== undefined && v.length > 0 ? v : null;
}

export function setupTokenRequired(): boolean {
  return configured() !== null;
}

function digest(v: string): Buffer {
  return createHash('sha256').update(v, 'utf8').digest();
}

/** True when no token is configured, or `presented` matches it (constant time). */
export function setupTokenMatches(presented: string | null | undefined): boolean {
  const expected = configured();
  if (expected === null) return true;
  if (typeof presented !== 'string' || presented.length === 0) return false;
  return timingSafeEqual(digest(presented.trim()), digest(expected));
}

/** The token a request carries: the body value when given, else the header. */
export function presentedSetupToken(req: Request, bodyValue?: string | null): string | null {
  if (typeof bodyValue === 'string' && bodyValue.length > 0) return bodyValue;
  return req.headers.get(SETUP_TOKEN_HEADER);
}
