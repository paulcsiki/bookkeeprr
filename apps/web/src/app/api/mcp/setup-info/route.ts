import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { resolvePublicOrigin, mcpResourceUrl } from '@/server/oauth/public-url';
import { buildSetupSnippets } from '@/server/mcp/setup-snippets';

export const dynamic = 'force-dynamic';

/** GET /api/mcp/setup-info - the MCP URL and per-client setup snippets. */
export async function GET(req: Request): Promise<NextResponse> {
  const result = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (result.kind !== 'authenticated' || result.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const mcpUrl = mcpResourceUrl(await resolvePublicOrigin(req));
  return NextResponse.json({ mcpUrl, clients: buildSetupSnippets(mcpUrl) });
}
