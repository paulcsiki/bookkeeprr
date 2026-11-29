import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { NextResponse } from 'next/server';
import { MobileLoginBody as Body } from '@/server/openapi/schemas/auth';
import { updateUser } from '@/server/db/users';
import { checkLocalCredentials, loginFailureMessage } from '@/server/auth/local-login';
import { logLoginSuccess, logLoginFailure } from '@/server/auth/events';
import { signChallengeToken } from '@/server/auth/totp-challenge';
import { signPasswordChangeToken } from '@/server/auth/password-change-token';
import { issueMobileToken } from '@/server/mobile/tokens';
import { mobileTokenLabel } from '@/server/mobile/pair-status';
import { beginSignInAttempt, signInKeysFor } from '@/server/auth/sign-in-guard';
import { signKnownDeviceToken } from '@/server/auth/known-device';
import { isLocalLoginDisabled, LOCAL_LOGIN_DISABLED_MESSAGE } from '@/server/db/settings/oidc';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/auth/login - anonymous, native mobile sign-in.
 *
 * The mobile counterpart of POST /api/auth/login: it never creates a web
 * session or sets a cookie (the app holds a bearer token, and a session
 * cookie in the native cookie jar could outlive a 401 sign-out). One of
 * three 200 bodies:
 *   { token, refreshToken, expiresAt, knownDeviceToken }  signed in
 *   { requiresTotp: true, challengeToken }   finish at /api/mobile/auth/login/totp
 *   { mustChangePassword: true, changeToken } finish at /api/mobile/auth/change-password
 * 401 `{ message }` for wrong credentials or a disabled account, 403 when
 * password sign-in is turned off (SSO only).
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

  // SSO only: refuse before looking at the credentials (same rule as the web route).
  if (await isLocalLoginDisabled()) {
    return NextResponse.json({ message: LOCAL_LOGIN_DISABLED_MESSAGE }, { status: 403 });
  }

  const ip = extractClientIp(req);
  const ua = req.headers.get('user-agent');
  const username = parsed.data.username;
  // A known-device token for this account (X-Bookkeeprr-Device) lifts the
  // account/IP lockouts.
  const keys = await signInKeysFor(req, username);
  const attempt = beginSignInAttempt(keys);
  if (attempt.blocked !== undefined) return attempt.blocked;
  const { ticket } = attempt;

  let check: Awaited<ReturnType<typeof checkLocalCredentials>>;
  try {
    check = await checkLocalCredentials(username, parsed.data.password);
  } catch (e) {
    ticket.release();
    throw e;
  }
  if (!check.ok) {
    ticket.fail();
    logLoginFailure({ username, ipAddress: ip, reason: check.reason });
    return NextResponse.json({ message: loginFailureMessage(check.reason) }, { status: 401 });
  }
  const user = check.user;

  // A correct password on a TOTP account settles nothing yet: the counters
  // are cleared only once the second factor succeeds.
  if (user.totpEnabledAt !== null) {
    ticket.release();
    return NextResponse.json({
      requiresTotp: true,
      challengeToken: await signChallengeToken(user),
    });
  }

  // A temporary password is never turned into a bearer token. The password
  // was right and there is no second factor pending, so the account's
  // failure count is cleared here too.
  if (user.mustChangePassword) {
    ticket.succeed();
    return NextResponse.json({
      mustChangePassword: true,
      changeToken: await signPasswordChangeToken(user.id, user.passwordHash),
    });
  }

  ticket.succeed();
  await updateUser(user.id, { lastLoginAt: new Date() });
  logLoginSuccess({ userId: user.id, username: user.username, ipAddress: ip, userAgent: ua });
  const issued = await issueMobileToken(user.id, {
    label: mobileTokenLabel(parsed.data.device_name, ua),
  });
  return NextResponse.json({
    token: issued.token,
    refreshToken: issued.refreshToken,
    expiresAt: issued.expiresAt.toISOString(),
    knownDeviceToken: await signKnownDeviceToken(user),
  });
}
