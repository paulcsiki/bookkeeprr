import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { getUser } from '@/server/db/users';
import { revokeGrant } from '@/server/oauth/store';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

/** DELETE /api/auth/me/agents/{id} - revoke one of the caller's agent grants. */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const result = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (result.kind !== 'authenticated' || result.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const { id: idStr } = await params;
  const id = /^\d+$/.test(idStr) ? parseInt(idStr, 10) : NaN;
  if (isNaN(id)) return NextResponse.json({ message: 'Invalid id' }, { status: 400 });

  if (!(await revokeGrant(id, result.actor.userId))) {
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  }
  const user = await getUser(result.actor.userId);
  await recordAuditEvent({
    actor: { kind: 'user', userId: result.actor.userId, username: user?.username ?? '' },
    action: 'oauth.revoke',
    target: { kind: 'oauth_grant', id: String(id) },
    context: auditContext(req),
  });
  return new NextResponse(null, { status: 204 });
}
