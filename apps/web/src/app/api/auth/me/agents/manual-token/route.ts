import { NextResponse } from 'next/server';
import { ManualTokenBody } from '@/server/openapi/schemas/auth';
import { authenticateRequest, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { denyIfAgent } from '@/server/mcp/deny-agent';
import { getUser } from '@/server/db/users';
import {
  createGrant,
  deleteClientById,
  issueManualAccessToken,
  registerClient,
} from '@/server/oauth/store';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/me/agents/manual-token - mint a bkm_ token by hand. Only the
 * user's own sign-in (session, forward-auth, mobile Bearer); a personal API key
 * or an agent gets 403.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const denied = denyIfAgent();
  if (denied !== null) return denied;
  const result = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (result.kind !== 'authenticated' || result.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const refused = ownCredentialRefusal(
    result,
    'Agent tokens can only be created while signed in, not with an API key or agent.',
  );
  if (refused !== null) return refused;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = ManualTokenBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { message: 'Invalid body', issues: parsed.error.issues },
      { status: 422 },
    );
  }
  const { name, days, access } = parsed.data;

  const client = await registerClient({ clientName: name, redirectUris: [], isManual: true });
  let grant;
  let token;
  try {
    grant = await createGrant({
      userId: result.actor.userId,
      clientId: client.id,
      access,
      days,
    });
    token = await issueManualAccessToken(grant);
  } catch (err) {
    await deleteClientById(client.id); // no orphan manual client
    throw err;
  }
  const user = await getUser(result.actor.userId);

  await recordAuditEvent({
    actor: { kind: 'user', userId: result.actor.userId, username: user?.username ?? '' },
    action: 'oauth.manual_token',
    target: { kind: 'oauth_grant', id: String(grant.id) },
    metadata: { name, access, days },
    context: auditContext(req),
  });
  return NextResponse.json(
    { id: grant.id, token, expiresAt: grant.expiresAt.toISOString() },
    { status: 201 },
  );
}
