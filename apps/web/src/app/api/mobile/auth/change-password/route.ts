import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { NextResponse } from 'next/server';
import { MobileChangePasswordBody as Body } from '@/server/openapi/schemas/auth';
import { getUser, updateUserIf } from '@/server/db/users';
import type { UserRow } from '@/server/db/schema';
import { hashPassword, validatePasswordPolicy } from '@/server/auth/password';
import { logLoginSuccess, logPasswordChange } from '@/server/auth/events';
import {
  matchesPasswordFingerprint,
  verifyPasswordChangeToken,
} from '@/server/auth/password-change-token';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { issueMobileToken } from '@/server/mobile/tokens';
import { mobileTokenLabel } from '@/server/mobile/pair-status';
import { signKnownDeviceToken } from '@/server/auth/known-device';
import { noteSignInFailure, signInBlocked, signInClientIp } from '@/server/auth/sign-in-guard';
import { isLocalLoginDisabled, LOCAL_LOGIN_DISABLED_MESSAGE } from '@/server/db/settings/oidc';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/auth/change-password - anonymous, gated by the changeToken
 * that /api/mobile/auth/login (or /login/totp) returned for a temporary-password
 * user. Sets the new password, clears `mustChangePassword` and issues the
 * mobile bearer + refresh pair. The token is bound to the password hash it was
 * issued for and is checked and spent atomically, so it is single-use and an
 * admin reset in between invalidates it.
 */
export async function POST(req: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  if (await isLocalLoginDisabled()) {
    return NextResponse.json({ message: LOCAL_LOGIN_DISABLED_MESSAGE }, { status: 403 });
  }

  // Anonymous and token-gated: bad tokens are limited per client IP so the
  // route cannot be hammered. A valid token is not held back by that IP
  // lockout (clients behind one untrusted proxy share an IP; the token
  // itself is the secret).
  const keys = { ip: await signInClientIp(req) };

  const claim = await verifyPasswordChangeToken(parsed.data.changeToken);
  const expired = (): Response => {
    const blocked = signInBlocked(keys);
    if (blocked !== null) return blocked;
    noteSignInFailure(keys);
    return NextResponse.json(
      { message: 'This sign-in expired. Please sign in again.' },
      { status: 401 },
    );
  };
  // The token only works for the credential it was issued for, while the
  // forced change is still pending (see password-change-token.ts).
  const pending = (u: UserRow): boolean =>
    !u.disabled && u.mustChangePassword && u.authSource !== 'oidc' && u.passwordHash !== null;
  const candidate = claim === null ? null : await getUser(claim.userId);
  if (
    claim === null ||
    candidate === null ||
    !pending(candidate) ||
    !(await matchesPasswordFingerprint(claim.pwf, candidate.passwordHash!))
  ) {
    return expired();
  }
  // Re-checked under the write lock below: still pending, and still the
  // password hash the fingerprint was just matched against.
  const issuedForHash = candidate.passwordHash;
  const stillValid = (u: UserRow): boolean => pending(u) && u.passwordHash === issuedForHash;

  const policy = validatePasswordPolicy(parsed.data.newPassword);
  if (!policy.ok) {
    return NextResponse.json({ message: policy.reason }, { status: 400 });
  }

  // Hash outside the write lock (slow), then re-check and write atomically:
  // a concurrent post of the same token, or an admin reset in between, makes
  // the guard fail here.
  const passwordHash = await hashPassword(parsed.data.newPassword);
  const user = await updateUserIf(candidate.id, stillValid, {
    passwordHash,
    mustChangePassword: false,
    lastLoginAt: new Date(),
  });
  if (user === null) return expired();

  // Same as the web change-password: every other session, mobile token and
  // AI agent connection is cut off; this phone gets a fresh token below.
  await signOutEverywhere(user.id, {}, { rotateCalendarFeed: false });
  logPasswordChange({
    userId: user.id,
    username: user.username,
    byUserId: user.id,
    byUsername: user.username,
    forced: true,
  });

  const ip = extractClientIp(req);
  const ua = req.headers.get('user-agent');
  logLoginSuccess({ userId: user.id, username: user.username, ipAddress: ip, userAgent: ua });
  const issued = await issueMobileToken(user.id, {
    label: mobileTokenLabel(parsed.data.device_name, ua),
  });
  // signOutEverywhere moved the credential epoch on: sign the known-device
  // token against the current row.
  const current = (await getUser(user.id)) ?? user;
  return NextResponse.json({
    token: issued.token,
    refreshToken: issued.refreshToken,
    expiresAt: issued.expiresAt.toISOString(),
    knownDeviceToken: await signKnownDeviceToken(current),
  });
}
