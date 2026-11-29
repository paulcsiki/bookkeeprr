import { getUser } from '@/server/db/users';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';
import type { AuditActor, AuditRequestContext } from '@/server/audit/record';
import { getAgentContext } from '@/server/mcp/agent-context';
import { authenticateForGate } from '@/server/auth/require-admin';

/** Request IP/user-agent context for an audit event. */
export function auditContext(req: Request): AuditRequestContext {
  return {
    peerIp: extractPeerIp(req),
    clientIp: extractClientIp(req),
    userAgent: req.headers.get('user-agent'),
  };
}

/**
 * Resolves the audit actor for a request from the same credentials the proxy
 * accepts: the in-process MCP agent (acts as its user), session cookie,
 * forward-auth, mobile Bearer token or personal API key resolve to that user;
 * the instance X-Api-Key resolves to `system`; anything else is `anonymous`.
 * Use this for mutating routes that aren't admin-gated (admin routes already
 * have `ctx.user` from `requireAdmin` and can build the actor from that).
 */
export async function auditActor(req: Request): Promise<AuditActor> {
  const agent = getAgentContext();
  if (agent !== null) return { kind: 'user', userId: agent.userId, username: agent.username };
  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated') return { kind: 'anonymous' };
  if (auth.actor === 'system') return { kind: 'system' };
  const user = await getUser(auth.actor.userId);
  if (user === null) return { kind: 'anonymous' };
  return { kind: 'user', userId: user.id, username: user.username };
}
