import { NextResponse } from 'next/server';
import { authenticateForGate } from '@/server/auth/require-admin';
import { getUser } from '@/server/db/users';
import { revokeMobileDevice } from '@/server/mobile/tokens';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/auth/devices/{id} - sign one paired phone out (deletes its
 * token and refresh token) without touching other devices. Same credentials
 * as revoking a session: a personal API key gets 403. 404 when the id is not
 * one of the caller's devices.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  if (auth.credential === 'api-key') {
    return NextResponse.json(
      { message: 'Devices can only be signed out while signed in, not with an API key.' },
      { status: 403 },
    );
  }
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;
  if (!/^\d+$/.test(id)) return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  if (!(await revokeMobileDevice(user.id, Number(id)))) {
    return NextResponse.json({ message: 'Device not found' }, { status: 404 });
  }
  await recordAuditEvent({
    actor: { kind: 'user', userId: user.id, username: user.username },
    action: 'mobile_device.revoke',
    target: { kind: 'mobile_device', id },
    context: auditContext(req),
  });
  return NextResponse.json({ ok: true });
}
