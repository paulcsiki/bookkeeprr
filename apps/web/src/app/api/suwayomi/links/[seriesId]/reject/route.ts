import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { getSeries } from '@/server/db/series';
import { needsGranularityChoice, rejectLink } from '@/server/db/suwayomi-links';
import { auditLinkChange, parseId } from '@/server/suwayomi/link-api';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ seriesId: string }> };

/** Reject the series' link: no more proposals until the user links it by hand. */
export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const seriesId = parseId((await ctx.params).seriesId);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  const series = await getSeries(seriesId);
  if (!series) return NextResponse.json({ error: 'series not found' }, { status: 404 });
  const link = await rejectLink(seriesId);
  if (!link) {
    return NextResponse.json({ error: 'no Suwayomi link for this series' }, { status: 404 });
  }
  await auditLinkChange(req, admin, 'suwayomi.link_reject', seriesId, { mangaId: link.mangaId });
  return NextResponse.json({ link, needsGranularityChoice: await needsGranularityChoice(series) });
}
