import { NextRequest } from 'next/server';
import { getUser } from '@/server/db/users';
import type { UserRow } from '@/server/db/schema';
import { authenticateRequest, type AuthResult } from '@/server/auth/session-middleware';

export type AdminContext = {
  user: UserRow;
  /** How the request authenticated; lets a route refuse delegated credentials. */
  auth: Extract<AuthResult, { kind: 'authenticated' }>;
};

/**
 * Authenticate a route request the way the proxy does (MCP agent, system
 * X-Api-Key, forward-auth, personal API key, mobile Bearer, session cookie)
 * without minting a forward-auth session: the proxy already did that.
 * Authentication reads only the URL and headers, so a body-less copy leaves
 * the original request body readable by the route.
 */
export function authenticateForGate(req: Request): Promise<AuthResult> {
  const nreq =
    req instanceof NextRequest
      ? req
      : new NextRequest(req.url, { method: req.method, headers: req.headers });
  return authenticateRequest(nreq, { createForwardAuthSession: false });
}

/**
 * Gate an admin-only route. Accepts every user credential the proxy accepts
 * (session cookie, mobile Bearer, personal API key, forward-auth, MCP agent)
 * and checks the user's current role. 401 = not a logged-in user; 403 =
 * authenticated but not an admin (the mobile client must NOT sign out on a
 * 403).
 *
 * The system X-Api-Key is refused with 401: it is the Readarr-compat key and
 * is not a user, while admin routes act as (and audit) a specific admin.
 */
export async function requireAdmin(
  req: Request,
): Promise<AdminContext | { status: number; message: string }> {
  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return { status: 401, message: 'Unauthorized' };
  }
  // Re-read the user so a demotion or disable takes effect immediately, even
  // mid-session for an MCP agent.
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) return { status: 401, message: 'Unauthorized' };
  if (user.role !== 'admin') return { status: 403, message: 'Forbidden' };
  return { user, auth };
}
