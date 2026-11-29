import { authenticateForGate } from '@/server/auth/require-admin';
import { readarrError } from '@/server/readarr/auth';

/**
 * Gate a Readarr-compatible route that any signed-in caller may use: adding
 * an author or a book, like native POST /api/series. Accepts the system
 * X-Api-Key and every user credential; the proxy already enforces this, the
 * check here keeps the Readarr 401 envelope when a route is called directly.
 */
export async function requireReadarrCaller(req: Request): Promise<Response | null> {
  const auth = await authenticateForGate(req);
  return auth.kind === 'authenticated' ? null : readarrError(401, 'Unauthorized');
}

/**
 * Gate a MUTATING Readarr-compatible route that changes existing data
 * (update/delete authors and books, run commands).
 *
 * - The system actor (the instance `X-Api-Key`, how Readarr-compatible tools
 *   authenticate) is always allowed.
 * - User actors (session cookie, forward-auth, mobile Bearer, personal API key,
 *   MCP agent) must be admins, matching the native series routes: changing or
 *   deleting a series is admin-only (deleting with files removes them on disk).
 *
 * Returns `null` when allowed, otherwise a Readarr-shaped error response:
 * 401 when not authenticated, 403 for a member (clients must not sign out).
 */
export async function requireReadarrWriter(req: Request): Promise<Response | null> {
  // No forward-auth session is minted here: the proxy already authenticated
  // the request, so one per call would only leave orphan sessions.
  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated') return readarrError(401, 'Unauthorized');
  if (auth.actor === 'system') return null;
  if (auth.actor.role !== 'admin') return readarrError(403, 'Forbidden');
  return null;
}
