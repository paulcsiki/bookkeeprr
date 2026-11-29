import { NextResponse, type NextRequest } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { buildRenewedSessionCookie, buildSessionCookie } from '@/server/auth/session-cookie';
import { countUsers, getUser } from '@/server/db/users';
import { getSessionByToken } from '@/server/db/sessions';

// Note: Next.js 16's proxy convention (the rename of middleware in 15→16)
// always runs on the Node.js runtime; the `export const runtime` directive
// that the old middleware accepted is forbidden in proxy files.

// Exclude public static assets from the auth gate. `_next` is build output;
// `covers` are the vendored sign-in cover images (served on the unauthenticated
// /login page); `img` holds public branding (OG preview, icons) that social
// crawlers and the browser fetch without a session. Without these exclusions
// the proxy 307-redirects every asset request to /login.
export const config = {
  matcher: ['/((?!_next|covers|img|favicon\\.ico).*)'],
};

// Native mobile sign-in (pre-auth, self-gated: credentials, a TOTP challenge
// token, a password-change token, or "no users yet" for the first admin).
function isMobileSignInPath(path: string): boolean {
  return (
    path === '/api/mobile/auth/login' ||
    path === '/api/mobile/auth/login/totp' ||
    path === '/api/mobile/auth/change-password' ||
    path === '/api/mobile/auth/register-first-admin' ||
    path === '/api/mobile/auth/refresh'
  );
}

// Anonymous mobile-onboarding endpoints. These must be reachable WITHOUT a
// session cookie or the mobile app can never connect or log in: handshake
// (server capabilities) and version are pure-anon, and exchange is public but
// self-gated by a one-time exchange code (it returns 401 on a bad code). The
// authenticated mobile endpoints (push/register, changelog-seen) are NOT here —
// they carry the mobile bearer token and pass authenticateRequest normally.
function isAnonMobilePath(path: string): boolean {
  return (
    path === '/api/mobile/handshake' ||
    path === '/api/mobile/version' ||
    path === '/api/mobile/exchange' ||
    isMobileSignInPath(path)
  );
}

// OAuth discovery, registration, token and revoke endpoints plus the MCP
// endpoint are called by agents that have no session cookie. Each self-gates
// (token/revoke by grant, /api/mcp by bearer token). /api/oauth/authorize/*
// is deliberately NOT here: it needs a logged-in session.
function isOauthPublicPath(path: string): boolean {
  return (
    path.startsWith('/.well-known/oauth-') ||
    path === '/api/oauth/metadata/authorization-server' ||
    path === '/api/oauth/metadata/protected-resource' ||
    path === '/api/oauth/register' ||
    path === '/api/oauth/token' ||
    path === '/api/oauth/revoke' ||
    path === '/api/mcp'
  );
}

function isPathExemptDuringFirstRun(path: string): boolean {
  if (path === '/first-run') return true;
  if (path.startsWith('/api/first-run/')) return true;
  if (path === '/api/health') return true;
  if (path.startsWith('/api/auth/')) return true;
  if (isAnonMobilePath(path)) return true;
  if (isOauthPublicPath(path)) return true;
  return false;
}

// Calendar apps can't send credentials: the iCal feed self-authenticates with
// the per-user read-only token in its query string.
const CALENDAR_FEED_PATH = '/api/calendar/feed.ics';

function isPathExemptWhenAuthEnabled(path: string): boolean {
  if (path === '/api/health') return true;
  if (path === CALENDAR_FEED_PATH) return true;
  // Once an account exists only the wizard's status read stays anonymous. Its
  // write and probe routes need the admin's credentials (they self-gate too).
  if (path === '/api/first-run/status') return true;
  if (path.startsWith('/api/auth/')) return true;
  if (isAnonMobilePath(path)) return true;
  if (isOauthPublicPath(path)) return true;
  return false;
}

// Reader routes that accept the manifest's short-lived, file-scoped `?token=`
// instead of a session, for WebViews that cannot attach headers to
// sub-requests. They verify the token themselves, so the proxy only lets a
// request through when it carries one.
const READER_TOKEN_PATH_RE = /^\/api\/reader\/(?:epub\/\d+\/resource|ebook\/\d+\/download)$/;

function isReaderTokenRequest(path: string, params: URLSearchParams): boolean {
  if (!READER_TOKEN_PATH_RE.test(path)) return false;
  const token = params.get('token');
  return token !== null && token !== '';
}

// A browser session whose user still has a temporary password may only finish
// signing in: choose a password, read who it is, or sign out. Everything else
// under /api/ answers 403 so the session cannot mint other credentials (a
// mobile pair code, a personal API key) or act on the library first. The
// pre-auth endpoints (login, TOTP, SSO) stay reachable so a different account
// can still sign in from the same browser.
const MUST_CHANGE_PASSWORD_BODY = { message: 'must_change_password' } as const;

function isAllowedWhileMustChangePassword(path: string): boolean {
  if (path === '/api/health') return true;
  if (path === CALENDAR_FEED_PATH) return true;
  if (path === '/api/auth/change-password') return true;
  if (path === '/api/auth/me') return true;
  if (path === '/api/auth/logout' || path === '/api/auth/logout/all') return true;
  if (path === '/api/auth/login' || path === '/api/auth/login/totp') return true;
  if (path === '/api/auth/register-first-admin') return true;
  // Only the pre-auth SSO endpoints the sign-in page uses. The OIDC and
  // forward-auth config/test routes are admin settings and stay blocked.
  if (
    path === '/api/auth/oidc/start' ||
    path === '/api/auth/oidc/callback' ||
    path === '/api/auth/oidc/info'
  ) {
    return true;
  }
  if (isAnonMobilePath(path)) return true;
  if (isOauthPublicPath(path)) return true;
  // The consent screen's routes refuse these users themselves, with the
  // `{ error: 'must_change_password' }` body the consent card understands.
  if (path.startsWith('/api/oauth/authorize/')) return true;
  return false;
}

/** True when the request's session cookie belongs to a live, enabled user who
 *  must still change their password. Used for the /api/auth/* routes, which
 *  the proxy otherwise lets through unauthenticated (they self-gate). */
async function cookieSessionMustChangePassword(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get('bookkeeprr_session')?.value;
  if (token === undefined || token.length === 0) return false;
  const session = await getSessionByToken(token);
  if (session === null || session.expiresAt <= new Date()) return false;
  const user = await getUser(session.userId);
  return user !== null && !user.disabled && user.mustChangePassword;
}

export async function proxy(req: NextRequest): Promise<NextResponse> {
  const path = req.nextUrl.pathname;

  // ---- First-run gate ----
  let usersExist = false;
  try {
    usersExist = (await countUsers()) > 0;
  } catch {
    // DB error (e.g. before migrations applied) — treat as no users.
  }

  if (!usersExist) {
    if (isPathExemptDuringFirstRun(path)) {
      return NextResponse.next();
    }
    const url = req.nextUrl.clone();
    url.pathname = '/first-run';
    return NextResponse.redirect(url);
  }

  // ---- Auth-required mode (users exist) ----
  const tokenRequest = isReaderTokenRequest(path, req.nextUrl.searchParams);
  if (isPathExemptWhenAuthEnabled(path) || tokenRequest) {
    // A token request may also carry a Bearer credential (the route accepts
    // either); that credential's user must not skip the temporary-password gate.
    if (
      tokenRequest &&
      (req.headers.get('authorization') ?? '') !== '' &&
      !isAllowedWhileMustChangePassword(path)
    ) {
      const bearer = await authenticateRequest(req);
      if (
        bearer.kind === 'authenticated' &&
        bearer.actor !== 'system' &&
        (await getUser(bearer.actor.userId))?.mustChangePassword === true
      ) {
        return NextResponse.json(MUST_CHANGE_PASSWORD_BODY, { status: 403 });
      }
    }
    if (
      path.startsWith('/api/') &&
      !isAllowedWhileMustChangePassword(path) &&
      (await cookieSessionMustChangePassword(req))
    ) {
      return NextResponse.json(MUST_CHANGE_PASSWORD_BODY, { status: 403 });
    }
    return NextResponse.next();
  }

  const auth = await authenticateRequest(req);

  const sessionCookieHeader =
    auth.kind === 'authenticated' && auth.sessionTokenToSet !== undefined
      ? buildSessionCookie(auth.sessionTokenToSet, req)
      : auth.kind === 'authenticated' && auth.renewedSessionToken !== undefined
        ? buildRenewedSessionCookie(auth.renewedSessionToken, req)
        : null;

  if (path.startsWith('/api/')) {
    if (auth.kind === 'unauthenticated') {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (
      auth.via !== undefined &&
      auth.actor !== 'system' &&
      !isAllowedWhileMustChangePassword(path) &&
      (await getUser(auth.actor.userId))?.mustChangePassword === true
    ) {
      const res = NextResponse.json(MUST_CHANGE_PASSWORD_BODY, { status: 403 });
      if (sessionCookieHeader !== null) {
        res.headers.append('set-cookie', sessionCookieHeader);
      }
      return res;
    }
    const res = NextResponse.next();
    if (sessionCookieHeader !== null) {
      res.headers.append('set-cookie', sessionCookieHeader);
    }
    return res;
  }

  // Non-API: /login is always reachable.
  if (path === '/login') {
    const res = NextResponse.next();
    if (sessionCookieHeader !== null) {
      res.headers.append('set-cookie', sessionCookieHeader);
    }
    return res;
  }

  if (auth.kind === 'unauthenticated') {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    // Drop the original query (it would otherwise leak onto /login) and carry
    // it inside `next` so deep links like /oauth/authorize?... survive login.
    url.search = '';
    if (path !== '/') url.searchParams.set('next', path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }

  // mustChangePassword redirect for non-system actors.
  if (auth.actor !== 'system' && path !== '/change-password') {
    const user = await getUser(auth.actor.userId);
    if (user?.mustChangePassword) {
      const url = req.nextUrl.clone();
      url.pathname = '/change-password';
      const res = NextResponse.redirect(url);
      if (sessionCookieHeader !== null) {
        res.headers.append('set-cookie', sessionCookieHeader);
      }
      return res;
    }
  }

  const res = NextResponse.next();
  if (sessionCookieHeader !== null) {
    res.headers.append('set-cookie', sessionCookieHeader);
  }
  return res;
}
