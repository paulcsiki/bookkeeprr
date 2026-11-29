import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { getSeries } from '@/server/db/series';
import { listLinks, needsGranularityChoice } from '@/server/db/suwayomi-links';
import { proxiedCoverUrl } from '@/server/images/allowlist';
import { SuwayomiLinksQuery } from '@/server/openapi/schemas/suwayomi';
import { seriesTitle } from '@/server/suwayomi/link-api';
import { linkMatchReason } from '@/server/suwayomi/link-reason';

export const dynamic = 'force-dynamic';

/** Suwayomi links (the pending list uses `?status=proposed` and `?status=broken`). */
export async function GET(req: Request): Promise<Response> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const parsed = SuwayomiLinksQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.message },
      { status: 400 },
    );
  }

  const out = [];
  for (const link of await listLinks(parsed.data.status)) {
    const s = await getSeries(link.seriesId);
    if (!s) continue;
    out.push({
      ...link,
      series: {
        id: s.id,
        title: seriesTitle(s),
        contentType: s.contentType,
        granularity: s.granularity,
        coverUrl: proxiedCoverUrl(s.coverUrl),
      },
      needsGranularityChoice: await needsGranularityChoice(s),
      matchReason: linkMatchReason(link, s),
    });
  }
  return NextResponse.json({ links: out });
}
