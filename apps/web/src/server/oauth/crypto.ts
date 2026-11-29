import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export type TokenPrefix = 'bkm_' | 'bkmr_' | 'code_' | 'cid_';

/** Prefix + 32 random bytes, base64url. */
export function generateToken(prefix: TokenPrefix): string {
  return prefix + randomBytes(32).toString('base64url');
}

/** sha256 hex digest; only hashes are stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** PKCE S256: base64url(sha256(verifier)) must equal the challenge. */
export function verifyPkceS256(verifier: string, challenge: string): boolean {
  const computed = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const expected = Buffer.from(challenge);
  if (computed.length !== expected.length) return false;
  return timingSafeEqual(computed, expected);
}
