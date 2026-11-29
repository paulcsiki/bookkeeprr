import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { getUser } from '@/server/db/users';
import { deleteUnredeemedCode } from '@/server/mobile/exchange-codes';
import { PairRevokeBody } from '@/server/openapi/schemas/auth';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { denyIfAgent } from '@/server/mcp/deny-agent';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/pair-code/revoke
 *
 * Revokes a pairing code the caller minted, when it is still unredeemed, so a
 * code that was on screen stops working as soon as the user closes the dialog
 * or leaves the screen. Always answers 200 `{ ok: true }` whatever happened
 * (unknown, expired, already redeemed or someone else's code), so the route
 * leaks nothing. Same auth as the status route; revoking can only reduce
 * access, so it is not limited to the user's own sign-in. A POST body rather
 * than a path parameter keeps the code out of access logs and lets the web
 * send it with `keepalive` while the page is hiding.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const denied = denyIfAgent();
  if (denied !== null) return denied;
  const auth = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = PairRevokeBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'code required' }, { status: 400 });
  }

  const deleted = await deleteUnredeemedCode(user.id, parsed.data.code);
  if (deleted) {
    // Never log the code itself.
    await recordAuditEvent({
      actor: { kind: 'user', userId: user.id, username: user.username },
      action: 'mobile.pair_code_revoke',
      target: { kind: 'user', id: String(user.id) },
      context: auditContext(req),
    });
  }
  return NextResponse.json({ ok: true });
}
