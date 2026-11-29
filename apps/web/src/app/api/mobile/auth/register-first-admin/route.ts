import { extractClientIp } from '@/server/auth/forward-auth/peer';
import {
  SETUP_TOKEN_MESSAGE,
  presentedSetupToken,
  setupTokenMatches,
} from '@/server/first-run/setup-token';
import { emailProblem, isValidEmail } from '@/lib/email';
import { NextResponse } from 'next/server';
import { RegisterFirstAdminBody as Body } from '@/server/openapi/schemas/auth';
import { countUsers, insertFirstUser } from '@/server/db/users';
import { hashPassword, validatePasswordPolicy } from '@/server/auth/password';
import { noteSignInFailure, signInBlocked, signInClientIp } from '@/server/auth/sign-in-guard';
import { logLoginSuccess } from '@/server/auth/events';
import { issueMobileToken } from '@/server/mobile/tokens';
import { mobileTokenLabel } from '@/server/mobile/pair-status';
import { signKnownDeviceToken } from '@/server/auth/known-device';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/auth/register-first-admin - anonymous; the mobile
 * counterpart of POST /api/auth/register-first-admin for "Set it up on this
 * phone". Same rules (only while zero users exist, 409 afterwards; the email
 * doubles as the username), but the reply is a mobile bearer + refresh pair
 * instead of a session cookie, so the app can finish the first-run steps.
 * Like the other mobile sign-ins it also returns a knownDeviceToken.
 */
export async function POST(req: Request): Promise<NextResponse> {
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
  // The same email rule as the sign-up forms (web and mobile), so a client
  // check that passes is never refused here.
  if (!isValidEmail(parsed.data.email)) {
    return NextResponse.json({ message: emailProblem(parsed.data.email) }, { status: 400 });
  }
  // Anonymous password-accepting route: same per-IP budget as sign-in, a
  // refused (409) attempt counts as a failure.
  const keys = { ip: await signInClientIp(req) };
  const blocked = signInBlocked(keys);
  if (blocked !== null) return blocked;
  const policy = validatePasswordPolicy(parsed.data.password);
  if (!policy.ok) {
    return NextResponse.json({ message: policy.reason }, { status: 400 });
  }
  if ((await countUsers()) > 0) {
    noteSignInFailure(keys);
    return NextResponse.json({ message: 'First admin already registered' }, { status: 409 });
  }
  // Optional BOOKKEEPRR_SETUP_TOKEN: only its holder may claim a fresh install.
  if (!setupTokenMatches(presentedSetupToken(req, parsed.data.setupToken))) {
    noteSignInFailure(keys);
    return NextResponse.json({ message: SETUP_TOKEN_MESSAGE }, { status: 403 });
  }
  try {
    // Re-checked under the write lock together with the insert (a racing
    // registration may have won while we hashed).
    const user = await insertFirstUser({
      username: parsed.data.email,
      email: parsed.data.email,
      passwordHash: await hashPassword(parsed.data.password),
      role: 'admin',
      mustChangePassword: false,
    });
    if (user === null) {
      noteSignInFailure(keys);
      return NextResponse.json({ message: 'First admin already registered' }, { status: 409 });
    }
    const ua = req.headers.get('user-agent');
    logLoginSuccess({
      userId: user.id,
      username: user.username,
      ipAddress: extractClientIp(req),
      userAgent: ua,
    });
    const issued = await issueMobileToken(user.id, {
      label: mobileTokenLabel(parsed.data.device_name, ua),
    });
    return NextResponse.json(
      {
        token: issued.token,
        refreshToken: issued.refreshToken,
        expiresAt: issued.expiresAt.toISOString(),
        knownDeviceToken: await signKnownDeviceToken(user),
      },
      { status: 201 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      return NextResponse.json(
        { message: 'An account with this email already exists' },
        { status: 409 },
      );
    }
    return NextResponse.json({ message: 'Failed to create admin' }, { status: 500 });
  }
}
