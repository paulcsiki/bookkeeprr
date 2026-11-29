import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import {
  getQualityProfile,
  insertQualityProfile,
  listQualityProfiles,
  toApiQualityProfile,
} from '@/server/db/quality-profiles';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { QualityProfileCreateBody } from '@/server/openapi/schemas/quality-profiles';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const rows = await listQualityProfiles();
  return NextResponse.json(rows.map(toApiQualityProfile));
}

export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  const body = QualityProfileCreateBody.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json(
      { message: body.error.issues[0]?.message ?? 'Invalid body' },
      { status: 400 },
    );
  }
  const b = body.data;
  const id = await insertQualityProfile({
    name: b.name,
    preferredGroupsJson: JSON.stringify(b.preferredGroups ?? []),
    preferredLanguagesJson: JSON.stringify(b.preferredLanguages ?? ['en']),
    minSizeMb: b.minSizeMb ?? null,
    maxSizeMb: b.maxSizeMb ?? null,
    preferCompleteBatches: b.preferCompleteBatches ?? false,
  });
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'quality_profile.create',
    target: { kind: 'quality_profile', id: String(id) },
    metadata: { name: b.name },
    context: auditContext(req),
  });
  const row = await getQualityProfile(id);
  return NextResponse.json(toApiQualityProfile(row!), { status: 201 });
}
