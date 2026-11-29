import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { getUser } from '@/server/db/users';
import { unredeemedCodeState } from '@/server/mobile/exchange-codes';
import { getPairRedemption } from '@/server/mobile/pair-status';
import { PairStatusBody } from '@/server/openapi/schemas/auth';
import { denyIfAgent } from '@/server/mcp/deny-agent';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/pair-code/status
 *
 * Lets the web "Mobile app" dialog follow a pairing code it minted:
 * `pending` until a phone redeems it, `scanned` while the token is being
 * issued, `done` once the phone is signed in (with a device label when one is
 * known), `failed` (with a `reason`) when the code was redeemed but no token
 * was issued, `expired` otherwise. A POST body rather than a query string keeps the
 * code out of access logs. Only the code's owner learns anything: a code that
 * is unknown or belongs to someone else always reads `expired`.
 *
 * Additive: the pairing protocol (QR link + POST /api/mobile/exchange) is
 * unchanged, so the shipped mobile app needs nothing new.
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
  const parsed = PairStatusBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'code required' }, { status: 400 });
  }

  const redemption = getPairRedemption(parsed.data.code, user.id);
  if (redemption !== null) {
    return NextResponse.json({
      status: redemption.state,
      device: redemption.device,
      ...(redemption.state === 'failed' ? { reason: redemption.reason ?? 'error' } : {}),
    });
  }
  const state = await unredeemedCodeState(user.id, parsed.data.code);
  return NextResponse.json({ status: state, device: null });
}
