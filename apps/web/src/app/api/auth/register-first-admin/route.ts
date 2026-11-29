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
import { createSession } from '@/server/db/sessions';
import { hashPassword, validatePasswordPolicy } from '@/server/auth/password';
import { noteSignInFailure, signInBlocked, signInClientIp } from '@/server/auth/sign-in-guard';
import { logLoginSuccess } from '@/server/auth/events';
import { setSessionCookie } from '@/server/auth/session-cookie';
import { rememberWebDevice } from '@/server/auth/known-device';

export const dynamic = 'force-dynamic';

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
    const passwordHash = await hashPassword(parsed.data.password);
    // Re-checked under the write lock together with the insert (a racing
    // registration may have won while we hashed).
    const user = await insertFirstUser({
      username: parsed.data.email,
      email: parsed.data.email,
      passwordHash,
      role: 'admin',
      mustChangePassword: false,
    });
    if (user === null) {
      noteSignInFailure(keys);
      return NextResponse.json({ message: 'First admin already registered' }, { status: 409 });
    }
    const session = await createSession({
      userId: user.id,
      userAgent: req.headers.get('user-agent'),
      ipAddress: extractClientIp(req),
    });
    logLoginSuccess({
      userId: user.id,
      username: user.username,
      ipAddress: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    });
    const res = NextResponse.json(
      { user: { id: user.id, username: user.username, email: user.email, role: user.role } },
      { status: 201 },
    );
    setSessionCookie(res, session.token, req);
    // A completed sign-in like any other: remember this browser.
    await rememberWebDevice(res, user, req);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      return NextResponse.json(
        { message: 'An account with this email already exists' },
        { status: 409 },
      );
    }
    return NextResponse.json({ message: 'Failed to create admin', detail: msg }, { status: 500 });
  }
}
