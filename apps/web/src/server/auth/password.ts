import { hash, verify } from '@node-rs/argon2';
import { MAX_PASSWORD_LENGTH } from '@/server/openapi/schemas/auth';

export { MAX_PASSWORD_LENGTH };

export async function hashPassword(plain: string): Promise<string> {
  // Routes refuse longer passwords with a 400; this is the backstop.
  if (plain.length > MAX_PASSWORD_LENGTH) throw new Error('password too long');
  return hash(plain, {
    algorithm: 2, // Algorithm.Argon2id
    memoryCost: 65536, // 64 MB
    timeCost: 3,
    parallelism: 4,
    outputLen: 32,
  });
}

/**
 * A real argon2id hash (same cost parameters as hashPassword) of a random
 * value nobody knows. Login verifies against it when the username is unknown
 * or has no local password, so those answers take as long as a wrong
 * password and the timing does not reveal which accounts exist.
 */
export const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$YgfoBZlyHpEDtd2UugCs2Q$Wa9jmKE0m68YRNSEQ5Ez0KL7OeAgIHmDhZErJxGtFJ8';

export async function verifyPassword(plain: string, hashStr: string): Promise<boolean> {
  if (plain.length > MAX_PASSWORD_LENGTH) return false;
  try {
    return await verify(hashStr, plain);
  } catch {
    return false;
  }
}

export function validatePasswordPolicy(
  plain: string,
): { ok: true } | { ok: false; reason: string } {
  if (typeof plain !== 'string') return { ok: false, reason: 'password required' };
  if (plain.length < 8) return { ok: false, reason: 'password must be at least 8 characters' };
  if (plain.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, reason: `password must be at most ${MAX_PASSWORD_LENGTH} characters` };
  }
  return { ok: true };
}
