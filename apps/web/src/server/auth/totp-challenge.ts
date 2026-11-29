/**
 * Short-lived challenge tokens for the TOTP login step.
 *
 * When a user passes credential verification but has TOTP enabled,
 * the login route issues a challengeToken instead of a session.
 * The token is a HS256 JWT with a 5-minute TTL, signed with its own key derived
 * from the app signing secret (see signing-secret.ts).
 *
 * It is bound to the credential it was issued under: it carries a keyed
 * fingerprint of the user's password hash and the user's credential epoch.
 * A password change or reset, or "sign out everywhere", in between makes
 * challengeMatchesUser() fail, so the code step refuses it.
 */

import { SignJWT, jwtVerify } from 'jose';
import { fingerprintWithKey, safeEqual, signingKey } from './signing-secret';

const ISSUER = 'bookkeeprr-totp-challenge';
const AUDIENCE = 'bookkeeprr-login';
const TTL_SECONDS = 5 * 60; // 5 minutes

async function fingerprint(passwordHash: string): Promise<string> {
  return fingerprintWithKey(await signingKey('totp-challenge/fingerprint'), passwordHash);
}

/** The user fields a challenge is bound to. */
export type ChallengeSubject = {
  id: number;
  passwordHash: string | null;
  credentialEpoch: number;
};

export type ChallengeClaim = { userId: number; pwf: string; ep: number };

/** Sign a TOTP challenge token for the given user (valid for 5 minutes). */
export async function signChallengeToken(user: ChallengeSubject): Promise<string> {
  return new SignJWT({
    userId: user.id,
    pwf: await fingerprint(user.passwordHash ?? ''),
    ep: user.credentialEpoch,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime(`${TTL_SECONDS}s`)
    .setIssuedAt()
    .sign(await signingKey('totp-challenge'));
}

/**
 * Verify a TOTP challenge token. Returns its claim, or null if the token is
 * invalid, expired, signed with a different secret, or predates credential
 * binding. Check the claim against the current user row with
 * challengeMatchesUser().
 */
export async function verifyChallengeToken(token: string): Promise<ChallengeClaim | null> {
  try {
    const { payload } = await jwtVerify(token, await signingKey('totp-challenge'), {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    const userId = payload['userId'];
    const pwf = payload['pwf'];
    const ep = payload['ep'];
    if (typeof userId !== 'number' || typeof pwf !== 'string' || typeof ep !== 'number') {
      return null;
    }
    return { userId, pwf, ep };
  } catch {
    return null;
  }
}

/** True while the user still has the password and epoch the challenge was issued under. */
export async function challengeMatchesUser(
  claim: ChallengeClaim,
  user: ChallengeSubject,
): Promise<boolean> {
  if (claim.userId !== user.id || user.passwordHash === null) return false;
  if (claim.ep !== user.credentialEpoch) return false;
  return safeEqual(claim.pwf, await fingerprint(user.passwordHash));
}
