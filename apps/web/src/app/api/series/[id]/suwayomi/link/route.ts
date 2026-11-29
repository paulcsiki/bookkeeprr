import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { getSeries } from '@/server/db/series';
import { deleteLink, getLink, needsGranularityChoice } from '@/server/db/suwayomi-links';
import { SuwayomiManualLinkBody } from '@/server/openapi/schemas/suwayomi';
import { logger } from '@/server/logger';
import { adoptSuwayomiCover } from '@/server/suwayomi/create-link';
import {
  auditConfirm,
  auditLinkChange,
  confirmResponse,
  confirmSeriesLink,
  manualLinkInput,
  parseId,
} from '@/server/suwayomi/link-api';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** The series' Suwayomi link (null when not linked). */
export async function GET(_req: Request, ctx: Ctx): Promise<Response> {
  const seriesId = parseId((await ctx.params).id);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  const series = await getSeries(seriesId);
  if (!series) return NextResponse.json({ error: 'series not found' }, { status: 404 });
  return NextResponse.json({
    link: await getLink(seriesId),
    needsGranularityChoice: await needsGranularityChoice(series),
  });
}

/** Link the series to a manga picked by hand; confirmed at once. */
export async function PUT(req: Request, ctx: Ctx): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const seriesId = parseId((await ctx.params).id);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  const parsed = SuwayomiManualLinkBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid payload', detail: parsed.error.message },
      { status: 400 },
    );
  }

  const series = await getSeries(seriesId);
  if (!series) return NextResponse.json({ error: 'series not found' }, { status: 404 });
  if (series.contentType !== 'manga' && series.contentType !== 'comic') {
    return NextResponse.json(
      { error: 'only manga and comic series can be linked to Suwayomi' },
      { status: 400 },
    );
  }

  const mapped = manualLinkInput(parsed.data);
  if ('error' in mapped) {
    return NextResponse.json({ error: 'invalid payload', detail: mapped.error }, { status: 400 });
  }
  const { input } = mapped;
  const outcome = await confirmSeriesLink(seriesId, input);
  if (outcome.kind === 'ok') {
    // Same cover rule as a link made on create: an empty or admin-only proxy
    // cover moves to the series' Suwayomi cover route. Best-effort.
    try {
      await adoptSuwayomiCover(seriesId);
    } catch (err) {
      logger()
        .child({ component: 'suwayomi-link', seriesId })
        .error({ err: (err as Error).message }, 'cover update after manual link failed');
    }
    await auditConfirm(req, admin, 'suwayomi.link_set', seriesId, outcome, input);
  }
  return confirmResponse(outcome);
}

/** Unlink the series from Suwayomi. */
export async function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const seriesId = parseId((await ctx.params).id);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  const deleted = await deleteLink(seriesId);
  if (deleted) await auditLinkChange(req, admin, 'suwayomi.link_delete', seriesId);
  return NextResponse.json({ ok: true, deleted });
}
