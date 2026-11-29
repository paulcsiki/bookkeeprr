/**
 * Short-lived "choose your password" tokens for the native mobile sign-in.
 *
 * When a temporary-password user signs in from the mobile app, the mobile
 * login routes hand back a changeToken instead of a bearer token. The app then
 * posts it with the new password to POST /api/mobile/auth/change-password.
 * It is an HS256 JWT (own issuer + audience, so a TOTP challenge token can
 * never stand in for it) with a 10-minute TTL, signed with its own key
 * derived from the app signing secret (see signing-secret.ts).
 *
 * The token is bound to the credential it was issued for: it carries a short
 * HMAC fingerprint of the user's current password hash. Any password change
 * (the forced change itself, or an admin reset to a new temporary password)
 * changes the hash, so the token stops matching. Together with the atomic
 * check-and-update in the route this makes it strictly single-use.
 */

import { SignJWT, jwtVerify } from 'jose';
import { fingerprintWithKey, safeEqual, signingKey } from './signing-secret';

const ISSUER = 'bookkeeprr-password-change';
const AUDIENCE = 'bookkeeprr-mobile-login';
const TTL_SECONDS = 10 * 60;

/** Short keyed fingerprint of a password hash (never the hash itself). */
async function passwordFingerprint(passwordHash: string): Promise<string> {
  return fingerprintWithKey(await signingKey('password-change/fingerprint'), passwordHash);
}

/** True when `fingerprint` was taken from `passwordHash` (constant time). */
export async function matchesPasswordFingerprint(
  fingerprint: string,
  passwordHash: string,
): Promise<boolean> {
  return safeEqual(fingerprint, await passwordFingerprint(passwordHash));
}

export async function signPasswordChangeToken(
  userId: number,
  passwordHash: string,
): Promise<string> {
  return new SignJWT({ userId, pwf: await passwordFingerprint(passwordHash) })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime(`${TTL_SECONDS}s`)
    .setIssuedAt()
    .sign(await signingKey('password-change'));
}

/**
 * The userId and password fingerprint, or null when the token is invalid,
 * expired, of another kind, or predates credential binding.
 */
export async function verifyPasswordChangeToken(
  token: string,
): Promise<{ userId: number; pwf: string } | null> {
  try {
    const { payload } = await jwtVerify(token, await signingKey('password-change'), {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    const userId = payload['userId'];
    const pwf = payload['pwf'];
    if (typeof userId !== 'number' || typeof pwf !== 'string') return null;
    return { userId, pwf };
  } catch {
    return null;
  }
}
