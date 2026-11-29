import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import {
  countSeriesUsingQualityProfile,
  listSeriesIdsUsingQualityProfile,
  deleteQualityProfile,
  getDefaultQualityProfile,
  getQualityProfile,
  toApiQualityProfile,
  updateQualityProfile,
  type QualityProfilePatch,
} from '@/server/db/quality-profiles';
import { enqueueJob, hasPendingJobForSeries } from '@/server/db/jobs';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { QualityProfilePatchBody } from '@/server/openapi/schemas/quality-profiles';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

async function parseId(params: Params['params']): Promise<number | null> {
  const { id } = await params;
  return /^\d+$/.test(id) ? Number(id) : null;
}

export async function PATCH(req: Request, { params }: Params): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const id = await parseId(params);
  if (id === null) return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  const existing = await getQualityProfile(id);
  if (!existing) return NextResponse.json({ message: 'Not found' }, { status: 404 });

  const body = QualityProfilePatchBody.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json(
      { message: body.error.issues[0]?.message ?? 'Invalid body' },
      { status: 400 },
    );
  }
  const b = body.data;
  const min = b.minSizeMb !== undefined ? b.minSizeMb : existing.minSizeMb;
  const max = b.maxSizeMb !== undefined ? b.maxSizeMb : existing.maxSizeMb;
  if (min != null && max != null && min > max) {
    return NextResponse.json({ message: 'minSizeMb must not exceed maxSizeMb' }, { status: 400 });
  }
  const patch: QualityProfilePatch = {
    ...(b.name !== undefined ? { name: b.name } : {}),
    ...(b.preferredGroups !== undefined
      ? { preferredGroupsJson: JSON.stringify(b.preferredGroups) }
      : {}),
    ...(b.preferredLanguages !== undefined
      ? { preferredLanguagesJson: JSON.stringify(b.preferredLanguages) }
      : {}),
    ...(b.minSizeMb !== undefined ? { minSizeMb: b.minSizeMb } : {}),
    ...(b.maxSizeMb !== undefined ? { maxSizeMb: b.maxSizeMb } : {}),
    ...(b.preferCompleteBatches !== undefined
      ? { preferCompleteBatches: b.preferCompleteBatches }
      : {}),
  };
  await updateQualityProfile(id, patch);
  // Size and language limits change what matches: refresh the releases of the
  // monitored series on this profile instead of waiting for the next poll. Only
  // when a value actually changed (the form re-sends every field on each save).
  if (
    (patch.minSizeMb !== undefined && patch.minSizeMb !== existing.minSizeMb) ||
    (patch.maxSizeMb !== undefined && patch.maxSizeMb !== existing.maxSizeMb) ||
    (patch.preferredLanguagesJson !== undefined &&
      patch.preferredLanguagesJson !== existing.preferredLanguagesJson)
  ) {
    for (const seriesId of await listSeriesIdsUsingQualityProfile(id, { monitoredOnly: true })) {
      if (!(await hasPendingJobForSeries('series_release_search', seriesId))) {
        await enqueueJob('series_release_search', { seriesId });
      }
    }
  }
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'quality_profile.update',
    target: { kind: 'quality_profile', id: String(id) },
    metadata: { changedFields: Object.keys(b) },
    context: auditContext(req),
  });
  const row = await getQualityProfile(id);
  return NextResponse.json(toApiQualityProfile(row!));
}

export async function DELETE(req: Request, { params }: Params): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const id = await parseId(params);
  if (id === null) return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  const existing = await getQualityProfile(id);
  if (!existing) return NextResponse.json({ message: 'Not found' }, { status: 404 });

  const seriesCount = await countSeriesUsingQualityProfile(id);
  // The default may be implicit (lowest id when none is flagged).
  if ((await getDefaultQualityProfile())?.id === id) {
    return NextResponse.json(
      {
        message: 'The default profile cannot be deleted; make another one the default first',
        seriesCount,
      },
      { status: 409 },
    );
  }
  if (seriesCount > 0) {
    return NextResponse.json(
      {
        message: `Used by ${seriesCount} series; move them to another profile first`,
        seriesCount,
      },
      { status: 409 },
    );
  }
  await deleteQualityProfile(id);
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'quality_profile.delete',
    target: { kind: 'quality_profile', id: String(id) },
    metadata: { name: existing.name },
    context: auditContext(req),
  });
  return NextResponse.json({ ok: true });
}
