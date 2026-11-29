import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/auth/require-admin';
import { getSeries } from '@/server/db/series';
import { enqueueJob } from '@/server/db/jobs';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { runJobById } from '@/server/jobs/runner';
import { suwayomiLinkProposeDescriptor } from '@/server/jobs/kinds/suwayomi-link-propose';
import { parseId } from '@/server/suwayomi/link-api';
import { runOutsideAgent } from '@/server/mcp/agent-context';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ seriesId: string }> };

/**
 * Re-run the link proposal for one series (background job). Confirmed and
 * rejected links are left alone by the job.
 */
export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  const admin = await requireAdmin(req);
  if ('status' in admin) {
    return NextResponse.json({ message: admin.message }, { status: admin.status });
  }
  const seriesId = parseId((await ctx.params).seriesId);
  if (seriesId === null) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

  const series = await getSeries(seriesId);
  if (!series) return NextResponse.json({ error: 'series not found' }, { status: 404 });
  if (series.contentType !== 'manga' && series.contentType !== 'comic') {
    return NextResponse.json(
      { error: 'only manga and comic series can be linked to Suwayomi' },
      { status: 400 },
    );
  }
  if (!isSuwayomiConfigured(await suwayomiSetting.get())) {
    return NextResponse.json({ error: 'Suwayomi is not configured' }, { status: 409 });
  }

  const jobId = await enqueueJob('suwayomi_link_propose', { seriesId });
  // Run just this job now rather than on the next worker tick (never other
  // pending proposals, e.g. a long "all" pass, inside the web process).
  // Skipped under Vitest so enqueue assertions stay deterministic; the worker
  // is the fallback.
  if (!process.env.VITEST) {
    void runOutsideAgent(() => runJobById(suwayomiLinkProposeDescriptor, jobId).catch(() => {}));
  }
  return NextResponse.json({ enqueued: true, jobId }, { status: 202 });
}
