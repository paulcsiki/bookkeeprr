/**
 * Startup sanity checks that only log (nothing here may stop the server).
 * Pure functions over an env object so they can be tested directly.
 */

/**
 * The production entry point is server-wrapper.mjs (the Docker entrypoint
 * runs it). Started any other way (`next start`, `node server.js`) the app
 * cannot see the TCP peer address: forward-auth never trusts a proxy, and
 * sign-in rate limits have no client IP, so only the per-account and
 * known-device budgets apply.
 */
export function peerStampWarning(env: Record<string, string | undefined>): string | null {
  if (env.NODE_ENV !== 'production' || env.BOOKKEEPRR_PEER_STAMPED === '1') return null;
  return (
    'bookkeeprr was started without server-wrapper.mjs, so it cannot see client IP ' +
    'addresses: sign-in rate limits fall back to per-account budgets and forward-auth ' +
    'trusts no proxy. Start it with `node server-wrapper.mjs` (the Docker image does this).'
  );
}

export const SIGNING_SECRET_ENV = 'BOOKKEEPRR_SESSION_SECRET';
export const SIGNING_SECRET_MIN_LENGTH = 32;

/**
 * BOOKKEEPRR_SESSION_SECRET is optional (a per-install secret is generated
 * otherwise), but a set value shorter than the minimum is ignored. Never
 * includes the value.
 */
export function signingSecretWarning(env: Record<string, string | undefined>): string | null {
  const v = env[SIGNING_SECRET_ENV];
  if (v === undefined || v === '' || v.length >= SIGNING_SECRET_MIN_LENGTH) return null;
  return (
    `${SIGNING_SECRET_ENV} is shorter than ${SIGNING_SECRET_MIN_LENGTH} characters and is ` +
    'ignored; a generated per-install secret is used instead. Set a longer value or unset it.'
  );
}
