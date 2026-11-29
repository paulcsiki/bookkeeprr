import { hashPassword, validatePasswordPolicy } from '@/server/auth/password';
import { getUserByUsername, listUsers, updateUser } from '@/server/db/users';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { clearTwoFactor } from '@/server/auth/two-factor-reset';

/**
 * Logic behind the bundled `reset-user-password` recovery script (see
 * scripts/reset-user-password.ts). Kept here so it can be tested.
 */

export type CliResetResult =
  | { kind: 'ok'; userId: number; username: string }
  | { kind: 'policy'; reason: string }
  | { kind: 'not_found' };

/**
 * Set a new temporary password (forced change on next sign-in) and sign the
 * user out everywhere, like an admin reset from Settings > Users: web
 * sessions, mobile tokens, pending sign-in codes, AI agent grants and the
 * calendar feed link.
 */
export async function cliResetUserPassword(
  username: string,
  newPassword: string,
): Promise<CliResetResult> {
  const policy = validatePasswordPolicy(newPassword);
  if (!policy.ok) return { kind: 'policy', reason: policy.reason };
  const user = await getUserByUsername(username);
  if (user === null) return { kind: 'not_found' };
  const hash = await hashPassword(newPassword);
  await updateUser(user.id, { passwordHash: hash, mustChangePassword: true });
  await signOutEverywhere(user.id, {}, { rotateCalendarFeed: true });
  return { kind: 'ok', userId: user.id, username: user.username };
}

/** Enabled admin accounts (sign-in names), for `--list-admins`. */
export async function cliListAdmins(): Promise<{ username: string; authSource: string }[]> {
  const all = await listUsers();
  return all
    .filter((u) => u.role === 'admin' && !u.disabled)
    .map((u) => ({ username: u.username, authSource: u.authSource }));
}

export type CliResetTwoFactorResult =
  | { kind: 'ok'; userId: number; username: string }
  | { kind: 'not_enabled'; username: string }
  | { kind: 'not_found' };

/**
 * Turn two-factor off for an account (recovery when the only admin lost the
 * authenticator and the recovery codes). Pending two-factor challenges and
 * remembered devices are invalidated; the password is not touched.
 */
export async function cliResetTwoFactor(username: string): Promise<CliResetTwoFactorResult> {
  const user = await getUserByUsername(username);
  if (user === null) return { kind: 'not_found' };
  if (user.totpEnabledAt === null && user.totpSecretEncrypted === null) {
    return { kind: 'not_enabled', username: user.username };
  }
  await clearTwoFactor(user.id);
  return { kind: 'ok', userId: user.id, username: user.username };
}
