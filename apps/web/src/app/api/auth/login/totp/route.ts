import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { LoginTotpBody as Body } from '@/server/openapi/schemas/auth';
import { challengeMatchesUser, verifyChallengeToken } from '@/server/auth/totp-challenge';
import {
  noteSignInFailure,
  noteSignInSuccess,
  signInBlocked,
  signInClientIp,
  signInKeysFor,
} from '@/server/auth/sign-in-guard';
import { rememberWebDevice } from '@/server/auth/known-device';
import { isChallengeExhausted, noteChallengeFailure } from '@/server/auth/sign-in-limiter';
import {
  decryptSecret,
  spendRecoveryCode,
  spendTotpCode,
  TOTP_CODE_REUSED_MESSAGE,
  verifyTotpCode,
} from '@/server/auth/totp';
import { getUser, updateUserWith } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { updateUser as updateLastLogin } from '@/server/db/users';
import { logLoginSuccess } from '@/server/auth/events';
import { setSessionCookie } from '@/server/auth/session-cookie';
import { createExchangeCode } from '@/server/mobile/exchange-codes';
import { validateReturnTo, appendExchangeCode } from '@/server/mobile/return-to';
import { isLocalLoginDisabled, LOCAL_LOGIN_DISABLED_MESSAGE } from '@/server/db/settings/oidc';

export const dynamic = 'force-dynamic';

const RECOVERY_CODE_PATTERN = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/i;

function challengeExhausted(): Response {
  return NextResponse.json(
    { message: 'Too many wrong codes. Please sign in again.' },
    { status: 401 },
  );
}

/**
 * POST /api/auth/login/totp
 *
 * Completes the TOTP challenge step. Accepts either a 6-digit TOTP code or
 * a xxxx-xxxx-xxxx recovery code.
 *
 * On success, issues a session cookie.
 * Body: { challengeToken: string, code: string, return_to?: string, remember?: boolean }
 */
export async function POST(req: Request): Promise<Response> {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  // Mobile onboarding: same rule as /api/auth/login, checked before any side
  // effect (a recovery code is not spent, no session is created).
  let validatedReturnTo: string | null = null;
  if (body.return_to !== undefined) {
    validatedReturnTo = validateReturnTo(body.return_to);
    if (validatedReturnTo === null) {
      return NextResponse.json({ error: 'invalid return_to scheme' }, { status: 400 });
    }
  }

  // SSO only: a challenge token minted before the switch flipped must not
  // finish a password sign-in.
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
    // Recovery code path: check and spend in one step under the write lock,
    // against the current row, so a code cannot be used twice in parallel.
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

  // Both factors passed: forget the account's failures.
  noteSignInSuccess(keys);

  const ip = extractClientIp(req);
  const ua = req.headers.get('user-agent');

  const session = await createSession({
    userId: user.id,
    userAgent: ua,
    ipAddress: ip,
    remember: body.remember ?? true,
  });
  await updateLastLogin(user.id, { lastLoginAt: new Date() });
  logLoginSuccess({ userId: user.id, username: user.username, ipAddress: ip, userAgent: ua });

  // Handle mobile return_to (exchange code flow). Deferred for a
  // temporary-password user until POST /api/auth/change-password.
  let redirectTo: string | null = null;
  if (validatedReturnTo !== null && !user.mustChangePassword) {
    const exchangeCode = await createExchangeCode(user.id);
    redirectTo = appendExchangeCode(validatedReturnTo, exchangeCode);
  }

  const res = NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
    ...(redirectTo !== null ? { redirect_to: redirectTo } : {}),
  });
  setSessionCookie(res, session.token, req, { remember: body.remember });
  // Both factors passed: remember this browser (see known-device.ts).
  await rememberWebDevice(res, user, req, { remember: body.remember });
  return res;
}
