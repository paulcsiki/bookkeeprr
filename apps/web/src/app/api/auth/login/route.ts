import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { NextResponse } from 'next/server';
import { LoginBody as Body } from '@/server/openapi/schemas/auth';
import { updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { checkLocalCredentials, loginFailureMessage } from '@/server/auth/local-login';
import { logLoginSuccess, logLoginFailure } from '@/server/auth/events';
import { setSessionCookie } from '@/server/auth/session-cookie';
import { createExchangeCode } from '@/server/mobile/exchange-codes';
import { validateReturnTo, appendExchangeCode } from '@/server/mobile/return-to';
import { signChallengeToken } from '@/server/auth/totp-challenge';
import { beginSignInAttempt, signInKeysFor } from '@/server/auth/sign-in-guard';
import { rememberWebDevice } from '@/server/auth/known-device';
import { isLocalLoginDisabled, LOCAL_LOGIN_DISABLED_MESSAGE } from '@/server/db/settings/oidc';

export const dynamic = 'force-dynamic';

/**
 * Content negotiation for the mobile onboarding flow:
 *
 * `expo-web-browser.openAuthSessionAsync` listens for browser navigation
 * events, so the cleanest signal that "auth is complete, dispatch the
 * deep link" is a real HTTP 302 to `bookkeeprr://...`. That works for a
 * traditional `<form method="post">` no-JS submit: the browser follows
 * the redirect natively.
 *
 * A `fetch()`-based caller (our own <LoginForm>) cannot follow a 302 to
 * a non-http scheme — browsers reject the cross-scheme redirect. So
 * fetch callers ask for JSON (either via Content-Type: application/json
 * on the request, or Accept: application/json) and the route returns
 * `{ redirect_to: 'bookkeeprr://...?exchange=...' }`. The fetch caller
 * then navigates manually via `window.location.href`.
 *
 * Detection: a request is treated as JSON-preferring iff its
 * Content-Type or Accept header mentions `application/json`. Everything
 * else — i.e. the default browser-form Accept: text/html — gets the 302.
 */
function prefersJsonResponse(req: Request): boolean {
  const ct = (req.headers.get('content-type') ?? '').toLowerCase();
  if (ct.includes('application/json')) return true;
  const accept = (req.headers.get('accept') ?? '').toLowerCase();
  if (accept.includes('application/json')) return true;
  return false;
}

async function readBody(req: Request): Promise<{ ok: true; raw: unknown } | { ok: false }> {
  const ct = (req.headers.get('content-type') ?? '').toLowerCase();
  // A traditional <form> POST submits application/x-www-form-urlencoded (or
  // multipart/form-data). Accept those so the no-JS 302 branch is reachable
  // from a real HTML form without forcing JS to JSON-encode the payload.
  if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
    try {
      const fd = await req.formData();
      const obj: Record<string, unknown> = {};
      for (const [k, v] of fd.entries()) {
        if (typeof v === 'string') obj[k] = v;
      }
      // Form fields are strings; the schema wants a boolean.
      if (typeof obj.remember === 'string') {
        obj.remember = !['false', '0', 'off'].includes(obj.remember.toLowerCase());
      }
      return { ok: true, raw: obj };
    } catch {
      return { ok: false };
    }
  }
  try {
    return { ok: true, raw: await req.json() };
  } catch {
    return { ok: false };
  }
}

export async function POST(req: Request): Promise<Response> {
  const preferJson = prefersJsonResponse(req);
  const bodyResult = await readBody(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = Body.safeParse(bodyResult.raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  // Mobile onboarding: `return_to` MUST start with `bookkeeprr://`. Any
  // other scheme is rejected up-front so the server never authenticates a
  // user for a payload it can't safely redirect to.
  let validatedReturnTo: string | null = null;
  if (parsed.data.return_to !== undefined) {
    validatedReturnTo = validateReturnTo(parsed.data.return_to);
    if (validatedReturnTo === null) {
      return NextResponse.json({ error: 'invalid return_to scheme' }, { status: 400 });
    }
  }

  // SSO only: refuse before looking at the credentials, so the response
  // never says whether they were right.
  if (await isLocalLoginDisabled()) {
    return NextResponse.json({ message: LOCAL_LOGIN_DISABLED_MESSAGE }, { status: 403 });
  }

  const ip = extractClientIp(req);
  const ua = req.headers.get('user-agent');

  // A known-device cookie for this account lifts the account/IP lockouts.
  const keys = await signInKeysFor(req, parsed.data.username);
  const attempt = beginSignInAttempt(keys);
  if (attempt.blocked !== undefined) return attempt.blocked;
  const { ticket } = attempt;

  let check: Awaited<ReturnType<typeof checkLocalCredentials>>;
  try {
    check = await checkLocalCredentials(parsed.data.username, parsed.data.password);
  } catch (e) {
    ticket.release();
    throw e;
  }
  if (!check.ok) {
    ticket.fail();
    logLoginFailure({ username: parsed.data.username, ipAddress: ip, reason: check.reason });
    return NextResponse.json({ message: loginFailureMessage(check.reason) }, { status: 401 });
  }
  const user = check.user;

  // TOTP challenge: if the user has 2FA enabled, don't issue a session yet.
  // Return a short-lived challenge token instead.
  // A correct password on a TOTP account settles nothing yet: the counters
  // are cleared only once the second factor succeeds.
  if (user.totpEnabledAt !== null) {
    ticket.release();
    const challengeToken = await signChallengeToken(user);
    return NextResponse.json({ requiresTotp: true, challengeToken });
  }

  ticket.succeed();
  const session = await createSession({
    userId: user.id,
    userAgent: ua,
    ipAddress: ip,
    remember: parsed.data.remember ?? true,
  });
  await updateUser(user.id, { lastLoginAt: new Date() });
  logLoginSuccess({ userId: user.id, username: user.username, ipAddress: ip, userAgent: ua });

  // A temporary-password user must choose a new password before the app
  // gets a token: no exchange code yet. The session cookie is still set so
  // POST /api/auth/change-password (with the same return_to) can finish the
  // hand-off.
  let redirectTo: string | null = null;
  if (validatedReturnTo !== null && !user.mustChangePassword) {
    const code = await createExchangeCode(user.id);
    redirectTo = appendExchangeCode(validatedReturnTo, code);
  }

  // No-JS form POST with a valid bookkeeprr:// return_to: emit a real 302
  // so the in-app browser sees a navigation event and dispatches the deep
  // link without any client JS needing to run. Fetch callers (JSON-prefer)
  // fall through to the JSON branch below.
  if (!preferJson && redirectTo !== null) {
    const res = new NextResponse(null, {
      status: 302,
      headers: { Location: redirectTo },
    });
    setSessionCookie(res, session.token, req, { remember: parsed.data.remember });
    await rememberWebDevice(res, user, req, { remember: parsed.data.remember });
    return res;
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
  setSessionCookie(res, session.token, req, { remember: parsed.data.remember });
  // A full sign-in: remember this browser (see known-device.ts).
  await rememberWebDevice(res, user, req, { remember: parsed.data.remember });
  return res;
}
