import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { NextRequest, NextResponse } from 'next/server';
import { ChangePasswordBody as Body } from '@/server/openapi/schemas/auth';
import { getSessionByToken, createSession } from '@/server/db/sessions';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { getUser, updateUser } from '@/server/db/users';
import type { SessionRow, UserRow } from '@/server/db/schema';
import { hashPassword, validatePasswordPolicy } from '@/server/auth/password';
import { logPasswordChange } from '@/server/auth/events';
import { readSessionCookie, setSessionCookie } from '@/server/auth/session-cookie';
import { createExchangeCode } from '@/server/mobile/exchange-codes';
import { validateReturnTo, appendExchangeCode } from '@/server/mobile/return-to';
import { confirmCurrentPassword } from '@/server/auth/sign-in-guard';
import { rememberWebDevice, signKnownDeviceToken } from '@/server/auth/known-device';
import { authenticateRequest, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { extractBearerToken } from '@/server/mobile/bearer-middleware';
import { denyIfAgent } from '@/server/mcp/deny-agent';

export const dynamic = 'force-dynamic';

const REFUSED =
  'Changing the password is only possible while signed in, not with an API key or agent.';

/** Who is asking: a browser (session cookie) or the phone (Bearer token). */
type Caller = { kind: 'browser'; session: SessionRow } | { kind: 'mobile'; bearer: string };

function unauthorized(): NextResponse {
  return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
}

/**
 * Change the signed-in user's own password. Takes the browser session cookie
 * or, when there is none, the mobile app's Bearer token. A personal API key
 * or an AI agent gets 403: it acts on the user's behalf and must not be able
 * to lock the user out. Either way every OTHER credential is revoked and the
 * caller stays signed in (a fresh cookie for the browser, the same token plus
 * a fresh `knownDeviceToken` for the phone).
 */
export async function POST(req: Request): Promise<NextResponse> {
  const token = readSessionCookie(req);
  let caller: Caller;
  let user: UserRow;
  // Wrapping a plain Request in a NextRequest takes over its body stream, so
  // the body is read from whichever request was authenticated.
  let bodySource: Request = req;
  if (token !== null) {
    const session = await getSessionByToken(token);
    if (session === null || session.expiresAt <= new Date()) return unauthorized();
    const u = await getUser(session.userId);
    if (u === null || u.disabled) return unauthorized();
    user = u;
    caller = { kind: 'browser', session };
  } else {
    // No session cookie: the mobile app's Bearer token is the only other
    // credential accepted. Forward-auth browsers always carry the session
    // cookie the proxy minted for them.
    const denied = denyIfAgent();
    if (denied !== null) return NextResponse.json({ message: REFUSED }, { status: 403 });
    const nextReq = req instanceof NextRequest ? req : new NextRequest(req);
    bodySource = nextReq;
    const auth = await authenticateRequest(nextReq, { createForwardAuthSession: false });
    if (auth.kind !== 'authenticated' || auth.actor === 'system') return unauthorized();
    const refused = ownCredentialRefusal(auth, REFUSED);
    if (refused !== null) return refused;
    if (auth.credential !== 'mobile') return unauthorized();
    const bearer = extractBearerToken(req.headers.get('authorization'));
    if (bearer === null) return unauthorized();
    const u = await getUser(auth.actor.userId);
    if (u === null || u.disabled) return unauthorized();
    user = u;
    caller = { kind: 'mobile', bearer };
  }

  let raw: unknown;
  try {
    raw = await bodySource.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  // Mobile onboarding: same rule as /api/auth/login, checked before any
  // side effect so a bad return_to never changes the password.
  let validatedReturnTo: string | null = null;
  if (parsed.data.return_to !== undefined) {
    validatedReturnTo = validateReturnTo(parsed.data.return_to);
    if (validatedReturnTo === null) {
      return NextResponse.json({ error: 'invalid return_to scheme' }, { status: 400 });
    }
  }

  // Single sign-on accounts (OIDC, forward-auth) have no local password. The
  // DB invariant ties those sources to passwordHash===null; we test both so
  // TypeScript can narrow passwordHash to a non-null string below.
  if (user.authSource === 'oidc' || user.passwordHash === null) {
    return NextResponse.json(
      { message: 'Password change is not available for single sign-on accounts.' },
      { status: 400 },
    );
  }

  // Voluntary change requires current-password check; forced change skips it.
  if (!user.mustChangePassword) {
    if (parsed.data.currentPassword === undefined) {
      return NextResponse.json({ message: 'Current password required' }, { status: 400 });
    }
    // Throttled on the signed-in budget: someone guessing at the sign-in
    // form cannot lock this session out, and a stolen session is not a free
    // password-guessing oracle (see confirmCurrentPassword).
    const refused = await confirmCurrentPassword(
      req,
      { ...user, passwordHash: user.passwordHash },
      parsed.data.currentPassword,
      'Current password incorrect',
    );
    if (refused !== null) return refused;
  }

  const policy = validatePasswordPolicy(parsed.data.newPassword);
  if (!policy.ok) {
    return NextResponse.json({ message: policy.reason }, { status: 400 });
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  const wasForced = user.mustChangePassword;
  await updateUser(user.id, { passwordHash: newHash, mustChangePassword: false });

  // Sign out every other device (sessions, mobile tokens, AI agents); the
  // caller stays signed in: this browser gets a fresh session below, this
  // phone keeps its own token.
  await signOutEverywhere(user.id, caller.kind === 'mobile' ? { bearerToken: caller.bearer } : {}, {
    rotateCalendarFeed: false,
  });
  // Keep the cookie's persistence: an explicit `remember` wins, otherwise the
  // re-issued cookie matches what the user chose when signing in (a
  // voluntary change from Account sends none).
  const remember =
    caller.kind === 'browser' ? (parsed.data.remember ?? caller.session.remember) : false;
  const newSession =
    caller.kind === 'browser'
      ? await createSession({
          userId: user.id,
          userAgent: req.headers.get('user-agent'),
          ipAddress: extractClientIp(req),
          remember,
        })
      : null;

  logPasswordChange({
    userId: user.id,
    username: user.username,
    byUserId: user.id,
    byUsername: user.username,
    forced: wasForced,
  });

  // A temporary-password user signing in from the mobile app had the
  // exchange code withheld at login; hand it over now that the password is
  // their own. A voluntary change never mints one.
  let redirectTo: string | null = null;
  if (validatedReturnTo !== null && wasForced) {
    const code = await createExchangeCode(user.id);
    redirectTo = appendExchangeCode(validatedReturnTo, code);
  }

  const body: { ok: true; redirect_to?: string; knownDeviceToken?: string } = { ok: true };
  if (redirectTo !== null) body.redirect_to = redirectTo;

  if (newSession === null) {
    // The change revoked every known-device token (new password hash, new
    // credential epoch); this phone keeps its standing with a fresh one.
    // No cookie: the app authenticates with its Bearer token.
    const current = await getUser(user.id);
    if (current !== null && current.passwordHash !== null) {
      body.knownDeviceToken = await signKnownDeviceToken(current);
    }
    return NextResponse.json(body);
  }

  const res = NextResponse.json(body);
  setSessionCookie(res, newSession.token, req, { remember });
  // The change revoked every known-device token (new password hash, new
  // credential epoch); this browser keeps its standing with a fresh one.
  await rememberWebDevice(res, await getUser(user.id), req, { remember });
  return res;
}
