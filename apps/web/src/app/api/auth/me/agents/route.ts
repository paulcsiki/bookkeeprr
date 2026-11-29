import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { listActiveGrantsForUser } from '@/server/oauth/store';

export const dynamic = 'force-dynamic';

/** GET /api/auth/me/agents - the caller's active AI agent connections. */
export async function GET(req: Request): Promise<NextResponse> {
  const result = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (result.kind !== 'authenticated' || result.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const grants = await listActiveGrantsForUser(result.actor.userId);
  return NextResponse.json({
    agents: grants.map((g) => ({
      id: g.id,
      name: g.label ?? g.clientName,
      isManual: g.isManual,
      access: g.access,
      createdAt: g.createdAt.toISOString(),
      expiresAt: g.expiresAt.toISOString(),
      lastUsedAt: g.lastUsedAt?.toISOString() ?? null,
    })),
  });
}
