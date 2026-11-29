import { NextResponse, type NextRequest } from 'next/server';
import { validateApiKey } from '@/server/readarr/auth';
import {
  getSessionByToken,
  refreshSession,
  createSession,
  revokeSession,
} from '@/server/db/sessions';
import { getUser } from '@/server/db/users';
import { tryForwardAuth } from '@/server/auth/forward-auth/middleware';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';
import { logForwardAuthLoginFailure } from '@/server/auth/events';
import { authenticateBearer, hasBearerHeader } from '@/server/mobile/bearer-middleware';
import { findUserByBearer, markApiKeyUsed } from '@/server/db/api-keys';
import { getAgentContext } from '@/server/mcp/agent-context';

const PERSONAL_KEY_PREFIX = 'Bearer bkr_';

export type AuthActor = 'system' | { userId: number; role: 'admin' | 'user' };

/**
 * Set only when the credential is a browser cookie session (a plain session
 * cookie, or the session forward-auth keeps alongside its headers). The proxy
 * uses it to confine temporary-password browser sessions to the password
 * change; bearer, API-key and agent credentials leave it unset.
 */
export type AuthVia = 'session' | 'forward-auth';

/**
 * Which kind of credential authenticated the request. Routes that change the
 * user's own sign-in factors use it to refuse delegated credentials (personal
 * API keys, AI agents): see ownCredentialRefusal and isDelegatedCredential.
 * Always set on an authenticated result, so those checks cannot fail open.
 */
export type AuthCredential = 'agent' | 'system' | 'forward-auth' | 'api-key' | 'mobile' | 'session';

export type AuthResult =
  | {
      kind: 'authenticated';
      actor: AuthActor;
      sessionTokenToSet?: string;
      /**
       * Set when activity rolled a remembered cookie session's expiry
       * forward: the proxy re-issues the cookie with a fresh Max-Age.
       */
      renewedSessionToken?: string;
      via?: AuthVia;
      credential: AuthCredential;
    }
  | { kind: 'unauthenticated' };

export type AuthenticateOptions = {
  /**
   * When false, a cookie-less forward-auth request is authenticated without
   * minting a browser session. Route-level gates use this: the proxy already
   * authenticated the request (and set any cookie), so a second session per
   * call would only pile up orphan rows.
   */
  createForwardAuthSession?: boolean;
};

export async function authenticateRequest(
  req: NextRequest,
  opts: AuthenticateOptions = {},
): Promise<AuthResult> {
  // 0. In-process MCP agent call: the agent acts as its user. Only settable
  // via runAsAgent (AsyncLocalStorage), never from request input.
  const agent = getAgentContext();
  if (agent !== null) {
    return {
      kind: 'authenticated',
      actor: { userId: agent.userId, role: agent.role },
      credential: 'agent',
    };
  }

  // 1. X-Api-Key (M18) → 'system'.
  const apiKeyResult = await validateApiKey(req);
  if (apiKeyResult === 'ok-key-set') {
    return { kind: 'authenticated', actor: 'system', credential: 'system' };
  }

  // 2. Forward-auth (M22).
  const fwd = await tryForwardAuth(req);
  if (fwd.kind === 'authenticated') {
    const sessionTokenToSet =
      opts.createForwardAuthSession === false
        ? undefined
        : await ensureForwardAuthSession(req, fwd.userId);
    return {
      kind: 'authenticated',
      actor: { userId: fwd.userId, role: fwd.role },
      sessionTokenToSet,
      via: 'forward-auth',
      credential: 'forward-auth',
    };
  }
  if (fwd.kind === 'failure') {
    logForwardAuthLoginFailure({
      reason: fwd.reason,
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
    });
    return { kind: 'unauthenticated' };
  }
  // fwd.kind === 'not_applicable' → fall through.

  // 3b. Personal API key bearer token (DS11b-2). Checked before mobile
  // tokens because personal API keys carry a distinct `bkr_` prefix.
  const authHeader = req.headers.get('authorization') ?? '';
  if (
    authHeader.toLowerCase().startsWith(PERSONAL_KEY_PREFIX.toLowerCase()) &&
    (req.cookies.get('bookkeeprr_session')?.value ?? '') === ''
  ) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    const found = await findUserByBearer(bearer);
    if (found !== null) {
      const user = await getUser(found.userId);
      if (user !== null && !user.disabled) {
        void markApiKeyUsed(found.keyId);
        return {
          kind: 'authenticated',
          actor: { userId: user.id, role: user.role },
          credential: 'api-key',
        };
      }
    }
    // Unknown / invalid personal API key — fall through to other auth.
  }

  // 3. Mobile bearer token (M34). Only attempted when the request carries
  // an `Authorization: Bearer …` header AND no api-key / forward-auth /
  // session-cookie auth was provided — keeps cookie-bearing browser
  // requests on the cookie path even if a stale Authorization header is
  // present.
  if (hasBearerHeader(req) && (req.cookies.get('bookkeeprr_session')?.value ?? '') === '') {
    const bearer = await authenticateBearer(req);
    if (bearer.kind === 'authenticated') {
      return {
        kind: 'authenticated',
        actor: { userId: bearer.user.id, role: bearer.user.role },
        credential: 'mobile',
      };
    }
    // invalid_token → fall through to session-cookie (which will fail) and
    // ultimately return 'unauthenticated'. This keeps the failure mode
    // identical to today's "bad cookie" behaviour.
  }

  // 4. Session cookie (M20/M21).
  const token = req.cookies.get('bookkeeprr_session')?.value;
  if (token !== undefined && token.length > 0) {
    const session = await getSessionByToken(token);
    if (session !== null && session.expiresAt > new Date()) {
      const user = await getUser(session.userId);
      if (user !== null && !user.disabled) {
        const extended = await refreshSession(token);
        return {
          kind: 'authenticated',
          actor: { userId: user.id, role: user.role },
          ...(extended && session.remember ? { renewedSessionToken: token } : {}),
          via: 'session',
          credential: 'session',
        };
      }
    }
  }

  return { kind: 'unauthenticated' };
}

/** A browser loading a page (not an API call or a non-browser client). */
function isPageNavigation(req: NextRequest): boolean {
  if (req.nextUrl.pathname.startsWith('/api/')) return false;
  const mode = req.headers.get('sec-fetch-mode');
  if (mode !== null) return mode === 'navigate';
  return (req.headers.get('accept') ?? '').includes('text/html');
}

async function ensureForwardAuthSession(
  req: NextRequest,
  userId: number,
): Promise<string | undefined> {
  const cookieToken = req.cookies.get('bookkeeprr_session')?.value;
  if (cookieToken !== undefined && cookieToken.length > 0) {
    const session = await getSessionByToken(cookieToken);
    if (session !== null && session.userId === userId && session.expiresAt > new Date()) {
      // Re-send the cookie when its expiry rolled forward.
      return (await refreshSession(cookieToken)) ? cookieToken : undefined;
    }
    if (session !== null) {
      await revokeSession(cookieToken);
    }
  }
  // Only a browser page load gets a session. Scripts and feed readers behind
  // the proxy rarely keep cookies; they authenticate from the headers on
  // every request and leave no session rows behind.
  if (!isPageNavigation(req)) return undefined;
  const newSession = await createSession({
    userId,
    userAgent: req.headers.get('user-agent'),
    ipAddress: extractClientIp(req),
  });
  return newSession.token;
}

/**
 * Routes that change the user's own sign-in factors (two-factor setup,
 * enable, disable, recovery codes) accept only the user's own sign-in:
 * a browser session (cookie or forward-auth) or the mobile app's Bearer
 * token. A personal API key or an AI agent acting as the user is refused
 * with 403, not 401: the caller is authenticated, so a 401 would sign a
 * client out for no reason.
 */
/**
 * True for a credential that acts on the user's behalf rather than being their
 * own sign-in: a personal API key or an AI agent. Such a caller must never be
 * able to create persistent admin access or change who can sign in.
 */
export function isDelegatedCredential(
  auth: Extract<AuthResult, { kind: 'authenticated' }>,
): boolean {
  return auth.credential === 'api-key' || auth.credential === 'agent';
}

export function ownCredentialRefusal(
  auth: Extract<AuthResult, { kind: 'authenticated' }>,
  message = 'Two-factor settings can only be changed while signed in, not with an API key or agent.',
): NextResponse | null {
  const c = auth.credential;
  if (c === 'session' || c === 'forward-auth' || c === 'mobile') return null;
  return NextResponse.json({ message }, { status: 403 });
}
