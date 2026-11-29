import { NextResponse } from 'next/server';
import { requireSeriesManager } from '@/server/auth/require-series-manager';
import { getSeries } from '@/server/db/series';
import { enqueueJob } from '@/server/db/jobs';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';

export const dynamic = 'force-dynamic';

/**
 * Manually re-hydrate a series' metadata. Enqueues the hydrate jobs for the
 * series' content type and anchoring provider: AniList / MangaDex manga ->
 * `metadata_hydrate` (+ `mangadex_volume_hydrate` when a MangaDex id is set),
 * MAL-only manga -> `mal_hydrate`, light novels -> `metadata_hydrate` +
 * `googlebooks_hydrate` (+ NovelUpdates hydrate and chapter sync when linked),
 * comics -> `comicvine_hydrate`, ebooks / audiobooks -> their hydrate +
 * `book_series_detect`.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  // Admins, and the member who added the series.
  const ctx = await requireSeriesManager(req, /^\d+$/.test(id) ? Number(id) : 0);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }

  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  }
  const seriesId = Number(id);
  const series = await getSeries(seriesId);
  if (!series) {
    return NextResponse.json({ error: 'series-not-found' }, { status: 404 });
  }

  // Route by content type and anchoring identity, so every series re-runs the
  // hydrate jobs that can actually refresh it.
  switch (series.contentType) {
    case 'manga':
      if (series.anilistId == null && series.malId != null) {
        // MAL-only: mal_hydrate refreshes fields and chains the MangaDex jobs.
        await enqueueJob('mal_hydrate', { seriesId });
      } else {
        // AniList-anchored, or MangaDex-only / title-only (metadata_hydrate
        // hands those to the MangaDex chapter sync + volume hydrate).
        await enqueueJob('metadata_hydrate', { seriesId });
        if (series.mangadexId) await enqueueJob('mangadex_volume_hydrate', { seriesId });
      }
      break;
    case 'light_novel':
      await enqueueJob('metadata_hydrate', { seriesId });
      if (series.novelUpdatesSlug) {
        await enqueueJob('novel_updates_hydrate', { seriesId });
        if (series.novelUpdatesId != null) {
          await enqueueJob('novel_updates_chapter_sync', { seriesId });
        }
      }
      await enqueueJob('googlebooks_hydrate', { seriesId });
      break;
    case 'comic':
      await enqueueJob('comicvine_hydrate', { seriesId });
      break;
    case 'ebook':
      await enqueueJob('ebook_hydrate', { seriesId });
      await enqueueJob('book_series_detect', { seriesId });
      break;
    case 'audiobook':
      await enqueueJob('audiobook_hydrate', { seriesId });
      await enqueueJob('book_series_detect', { seriesId });
      break;
  }

  await recordAuditEvent({
    actor: await auditActor(req),
    action: 'series.refresh_metadata',
    target: { kind: 'series', id: String(seriesId) },
    context: auditContext(req),
  });

  return NextResponse.json({ status: 'queued' }, { status: 202 });
}
