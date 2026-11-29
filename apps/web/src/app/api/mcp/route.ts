import { createMcpHandler } from '@modelcontextprotocol/server';
import { authenticateMcp } from '@/server/mcp/auth';
import { buildMcpServer } from '@/server/mcp/build-server';
import type { AgentContext } from '@/server/mcp/agent-context';
import { mcpCorsPreflight, withMcpCors } from '@/server/oauth/cors';
import { logger } from '@/server/logger';

export const dynamic = 'force-dynamic';

/**
 * Stateless MCP handler: every HTTP request gets a fresh server built for the
 * authenticated agent. Modern exchanges answer with plain JSON; 2025-era
 * clients go through the SDK's stateless fallback.
 */
const handler = createMcpHandler(
  ({ authInfo }) => {
    const agent = authInfo?.extra?.agent as AgentContext | undefined;
    if (agent === undefined) throw new Error('mcp: request reached the handler unauthenticated');
    return buildMcpServer(agent);
  },
  {
    responseMode: 'json',
    onerror: (err) => logger().warn({ err }, 'mcp request error'),
  },
);

async function serveInner(req: Request): Promise<Response> {
  const auth = await authenticateMcp(req);
  if (auth.kind === 'unauthorized') return auth.response;
  const bearer = req.headers.get('authorization') ?? '';
  return handler.fetch(req, {
    authInfo: {
      token: bearer.replace(/^Bearer\s+/i, '').trim(),
      clientId: auth.agent.clientName,
      scopes: auth.agent.access === 'read' ? ['read'] : ['read', 'write'],
      extra: { agent: auth.agent },
    },
  });
}

async function serve(req: Request): Promise<Response> {
  return withMcpCors(await serveInner(req));
}

/** OPTIONS /api/mcp - CORS preflight for browser-based MCP clients. */
export function OPTIONS(): Response {
  return mcpCorsPreflight();
}

/** POST /api/mcp - MCP Streamable HTTP endpoint (JSON-RPC). Agent bearer token only. */
export function POST(req: Request): Promise<Response> {
  return serve(req);
}

/** GET /api/mcp - MCP stream operations (stateless: answered by the SDK). */
export function GET(req: Request): Promise<Response> {
  return serve(req);
}

/** DELETE /api/mcp - MCP session teardown (stateless: answered by the SDK). */
export function DELETE(req: Request): Promise<Response> {
  return serve(req);
}
