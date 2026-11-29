import { NextResponse } from 'next/server';
import { getUser } from '@/server/db/users';
import { resolveAccessToken } from '@/server/oauth/store';
import { resolvePublicOrigin } from '@/server/oauth/public-url';
import type { AgentContext } from '@/server/mcp/agent-context';

export type McpAuthResult =
  { kind: 'ok'; agent: AgentContext } | { kind: 'unauthorized'; response: Response };

const AGENT_TOKEN_PREFIX = 'bkm_';

function unauthorized(origin: string, tokenPresented: boolean): McpAuthResult {
  let challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`;
  if (tokenPresented) challenge += ', error="invalid_token"';
  return {
    kind: 'unauthorized',
    response: NextResponse.json(
      { error: 'invalid_token' },
      { status: 401, headers: { 'WWW-Authenticate': challenge, 'cache-control': 'no-store' } },
    ),
  };
}

/** The bearer token from `Authorization: Bearer <token>`, or null. */
function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization');
  if (header === null) return null;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return m?.[1] ?? null;
}

/**
 * Authenticate an MCP request. Only agent access tokens (`bkm_`) are
 * accepted; personal API keys, mobile tokens, session cookies and X-Api-Key
 * all get a 401 challenge pointing at the protected-resource metadata. The
 * user is re-read on every request so role changes and disabling take effect
 * immediately.
 */
export async function authenticateMcp(req: Request): Promise<McpAuthResult> {
  const origin = await resolvePublicOrigin(req);
  const token = bearerToken(req);
  if (token === null) return unauthorized(origin, req.headers.has('authorization'));
  if (!token.startsWith(AGENT_TOKEN_PREFIX)) return unauthorized(origin, true);

  const hit = await resolveAccessToken(token);
  if (hit === null) return unauthorized(origin, true);
  const user = await getUser(hit.grant.userId);
  if (user === null || user.disabled) return unauthorized(origin, true);

  return {
    kind: 'ok',
    agent: {
      userId: user.id,
      role: user.role,
      username: user.username,
      grantId: hit.grant.id,
      access: hit.grant.access as AgentContext['access'],
      clientName: hit.client.clientName,
      publicOrigin: origin,
    },
  };
}
