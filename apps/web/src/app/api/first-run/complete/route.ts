import { NextResponse } from 'next/server';
import { requireSetupAccess } from '@/server/first-run/gate';
import { firstRunCompleteSetting } from '@/server/db/settings/first-run';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';

export async function POST(req: Request): Promise<Response> {
  const denied = await requireSetupAccess(req);
  if (denied !== null) {
    return NextResponse.json({ message: denied.message }, { status: denied.status });
  }
  await firstRunCompleteSetting.set(true);
  const actor = await auditActor(req);
  await recordAuditEvent({
    actor,
    action: 'first_run.complete',
    context: auditContext(req),
  });
  return NextResponse.json({ ok: true });
}
