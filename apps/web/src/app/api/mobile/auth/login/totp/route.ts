import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { challengeMatchesUser, verifyChallengeToken } from '@/server/auth/totp-challenge';
import {
  noteSignInFailure,
  noteSignInSuccess,
  signInBlocked,
  signInClientIp,
  signInKeysFor,
} from '@/server/auth/sign-in-guard';
import { signKnownDeviceToken } from '@/server/auth/known-device';
import { isChallengeExhausted, noteChallengeFailure } from '@/server/auth/sign-in-limiter';
import {
  decryptSecret,
  spendRecoveryCode,
  spendTotpCode,
  TOTP_CODE_REUSED_MESSAGE,
  verifyTotpCode,
} from '@/server/auth/totp';
import { getUser, updateUserWith } from '@/server/db/users';
import { logLoginSuccess } from '@/server/auth/events';
import { issueMobileToken } from '@/server/mobile/tokens';
import { mobileTokenLabel } from '@/server/mobile/pair-status';
import { signPasswordChangeToken } from '@/server/auth/password-change-token';
import { isLocalLoginDisabled, LOCAL_LOGIN_DISABLED_MESSAGE } from '@/server/db/settings/oidc';

export const dynamic = 'force-dynamic';

const Body = z.object({
  challengeToken: z.string().min(1),
  code: z.string().min(1).max(64),
  device_name: z.unknown().optional(),
});

const RECOVERY_CODE_PATTERN = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/i;

function challengeExhausted(): Response {
  return NextResponse.json(
    { message: 'Too many wrong codes. Please sign in again.' },
    { status: 401 },
  );
}

/**
 * POST /api/mobile/auth/login/totp
 *
 * Mobile-specific TOTP challenge endpoint. On success, issues a mobile
 * bearer token instead of a session cookie.
 *
 * Body: { challengeToken: string, code: string }
 * Returns: { token, refreshToken, expiresAt, knownDeviceToken }, or
 * { mustChangePassword: true, changeToken } for a temporary-password user.
 */
export async function POST(req: Request): Promise<Response> {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  // SSO only: same rule as /api/auth/login/totp. A challenge token minted
  // before the switch flipped must not finish a password sign-in.
  if (await isLocalLoginDisabled()) {
    return NextResponse.json({ message: LOCAL_LOGIN_DISABLED_MESSAGE }, { status: 403 });
  }

  const clientIp = await signInClientIp(req);
  // A bad or stale challenge token names no account, so it is limited per
  // client IP only (strictly). A valid one is limited per account below,
  // which still lets one household member in while the shared proxy IP is
  // locked (see sign-in-limiter.ts).
  const challengeInvalid = (): Response => {
    const ipBlocked = signInBlocked({ ip: clientIp });
    if (ipBlocked !== null) return ipBlocked;
    noteSignInFailure({ ip: clientIp });
    return NextResponse.json(
      { message: 'Challenge token expired or invalid. Please sign in again.' },
      { status: 401 },
    );
  };
  const claim = await verifyChallengeToken(body.challengeToken);
  if (claim === null) return challengeInvalid();

  const user = await getUser(claim.userId);
  if (
    user === null ||
    user.disabled ||
    user.totpEnabledAt === null ||
    user.totpSecretEncrypted === null
  ) {
    return NextResponse.json({ message: 'Invalid state.' }, { status: 400 });
  }
  // Issued before a password change/reset or "sign out everywhere": dead.
  if (!(await challengeMatchesUser(claim, user))) return challengeInvalid();

  // Too many wrong codes on this challenge: it is dead, start over.
  if (isChallengeExhausted(body.challengeToken)) return challengeExhausted();
  // A known device of this user skips the account/IP lockouts.
  const keys = await signInKeysFor(req, user.username, user);
  const blocked = signInBlocked(keys);
  if (blocked !== null) return blocked;
  const wrongCode = (message: string): Response => {
    noteChallengeFailure(body.challengeToken);
    noteSignInFailure(keys);
    if (isChallengeExhausted(body.challengeToken)) return challengeExhausted();
    return NextResponse.json({ message }, { status: 401 });
  };

  const code = body.code.trim().toUpperCase();
  const isRecovery = RECOVERY_CODE_PATTERN.test(code);

  if (isRecovery) {
    // Check and spend in one step under the write lock, against the current
    // row, so a code cannot be used twice in parallel. A used recovery code
    // is spent whatever happens next.
    const spent = await updateUserWith(user.id, spendRecoveryCode(code));
    if (spent === null) {
      return wrongCode('Invalid recovery code.');
    }
  } else {
    // TOTP path: verify and record the code's time step in one step under
    // the write lock, so a code (or an earlier one) cannot be replayed.
    const spent = await updateUserWith(user.id, spendTotpCode(body.code.trim()));
    if (spent === null) {
      // A valid code that was refused was already used (say, on the web a
      // moment before the phone). Not a guess: say so, and don't count it
      // against the challenge or the account.
      if (verifyTotpCode(decryptSecret(user.totpSecretEncrypted), body.code.trim())) {
        return NextResponse.json({ message: TOTP_CODE_REUSED_MESSAGE }, { status: 401 });
      }
      return wrongCode('Invalid code. Please try again.');
    }
  }

  // The second factor passed: forget the account's failures.
  noteSignInSuccess(keys);

  // A temporary password is never turned into a bearer token: the app asks
  // for a new password and finishes at /api/mobile/auth/change-password.
  if (user.mustChangePassword) {
    if (user.passwordHash === null) {
      return NextResponse.json({ message: 'Invalid state.' }, { status: 400 });
    }
    return NextResponse.json({
      mustChangePassword: true,
      changeToken: await signPasswordChangeToken(user.id, user.passwordHash),
    });
  }

  const ip = extractClientIp(req);
  const ua = req.headers.get('user-agent');
  logLoginSuccess({ userId: user.id, username: user.username, ipAddress: ip, userAgent: ua });

  const { token, refreshToken, expiresAt } = await issueMobileToken(user.id, {
    label: mobileTokenLabel(body.device_name, ua),
  });

  return NextResponse.json({
    token,
    refreshToken,
    expiresAt: expiresAt.toISOString(),
    // Both factors passed: the app keeps this in the Keychain/Keystore and
    // sends it back on later sign-ins (see known-device.ts).
    knownDeviceToken: await signKnownDeviceToken(user),
  });
}
