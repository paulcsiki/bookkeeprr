import type { UserRow } from '@/server/db/schema';
import { getUserByUsername } from '@/server/db/users';
import { DUMMY_PASSWORD_HASH, verifyPassword } from '@/server/auth/password';
import type { LoginFailureReason } from '@/server/auth/events';

export type LocalCredentialResult =
  | { ok: true; user: UserRow & { passwordHash: string } }
  | { ok: false; reason: LoginFailureReason; user: UserRow | null };

/** The 401 message for a failed password sign-in (see checkLocalCredentials). */
export function loginFailureMessage(reason: LoginFailureReason): string {
  return reason === 'disabled' ? 'Account disabled' : 'Invalid username or password';
}

/**
 * Check a username + password for the password sign-in routes (web and
 * mobile) without leaking which accounts exist:
 * - an unknown user, or one with no local password (OIDC / forward-auth),
 *   still pays an argon2 verify against DUMMY_PASSWORD_HASH, so the timing
 *   matches a wrong password;
 * - "disabled" is only reported after the correct password; with a wrong one
 *   a disabled account fails like any other bad login.
 */
export async function checkLocalCredentials(
  username: string,
  password: string,
): Promise<LocalCredentialResult> {
  const user = await getUserByUsername(username);
  // The DB invariant ties authSource==='oidc' to passwordHash===null; test
  // both so TypeScript can narrow passwordHash below.
  if (user === null || user.authSource === 'oidc' || user.passwordHash === null) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return { ok: false, reason: user === null ? 'user_not_found' : 'bad_password', user };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    return { ok: false, reason: 'bad_password', user };
  }
  if (user.disabled) return { ok: false, reason: 'disabled', user };
  return { ok: true, user: { ...user, passwordHash: user.passwordHash } };
}
