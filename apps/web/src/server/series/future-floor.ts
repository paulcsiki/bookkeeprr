import { and, eq, inArray, isNull, max } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { chapters, jobs, libraryFiles, series, volumes } from '@/server/db/schema';
import { ownedChapterNumbers } from '@/server/db/chapter-ownership';
import { withWriteLock } from '@/server/db/write-lock';
import { logger } from '@/server/logger';

type SeriesRow = typeof series.$inferSelect;

/**
 * Job kinds that write a series' units (insert volume / chapter rows, or raise
 * `totalVolumes` / `totalChapters`). The `future` floor never freezes while one
 * of them is pending or running for the series, so it can't land below units
 * that are still being written. Each of these handlers calls
 * {@link settleFutureFloor} after its writes. Every payload is `{ seriesId }`
 * (`mangadex_volume_hydrate` adds `pass`).
 */
export const FLOOR_WRITER_KINDS = [
  'metadata_hydrate',
  'mal_hydrate',
  'googlebooks_hydrate',
  'ebook_hydrate',
  'audiobook_hydrate',
  'mangadex_volume_hydrate',
  'mangadex_chapter_sync',
  'comicvine_hydrate',
  'novel_updates_hydrate',
  'novel_updates_chapter_sync',
] as const;

/**
 * True when a unit-writing job (see {@link FLOOR_WRITER_KINDS}) for the series
 * is pending or running. `excludeJobId` leaves out the calling job itself.
 */
export async function hasActiveUnitWriter(
  seriesId: number,
  opts: { excludeJobId?: number } = {},
): Promise<boolean> {
  const rows = await getDb()
    .select({ id: jobs.id, payloadJson: jobs.payloadJson })
    .from(jobs)
    .where(
      and(
        inArray(jobs.kind, FLOOR_WRITER_KINDS as unknown as string[]),
        inArray(jobs.status, ['pending', 'running']),
      ),
    );
  for (const r of rows) {
    if (r.id === opts.excludeJobId) continue;
    try {
      const payload = JSON.parse(r.payloadJson) as { seriesId?: unknown };
      if (payload?.seriesId === seriesId) return true;
    } catch {
      // Malformed payload: can't match; skip it.
    }
  }
  return false;
}

/**
 * The `future` monitoring floor for a series right now: the highest known unit
 * number, or the newest owned unit when that is higher. `null` when nothing is
 * known. Pure read, no write.
 *
 * - Volume series: the higher of the highest volume row and `totalVolumes`
 *   (volumes are numbered 1..total, so a raised total is never undercut by rows
 *   still being inserted).
 * - Chapter series: the highest chapter row, else `totalChapters`. The total is
 *   a count, not a number (a comic with a #0 issue has more issues than its
 *   highest number), so it only stands in when no chapter is known.
 */
export async function computeFutureFloor(seriesId: number): Promise<number | null> {
  const db = getDb();
  const [s] = await db.select().from(series).where(eq(series.id, seriesId)).limit(1);
  if (!s) return null;
  const candidates: number[] = [];
  if (s.granularity === 'chapter') {
    const [known] = await db
      .select({ n: max(chapters.numberSort) })
      .from(chapters)
      .where(eq(chapters.seriesId, seriesId));
    if (known?.n != null) candidates.push(known.n);
    else if (s.totalChapters != null) candidates.push(s.totalChapters);
    for (const n of await ownedChapterNumbers(s)) candidates.push(n);
  } else {
    const [known] = await db
      .select({ n: max(volumes.number) })
      .from(volumes)
      .where(eq(volumes.seriesId, seriesId));
    if (known?.n != null) candidates.push(known.n);
    if (s.totalVolumes != null) candidates.push(s.totalVolumes);
    const [owned] = await db
      .select({ n: max(volumes.number) })
      .from(libraryFiles)
      .innerJoin(volumes, eq(libraryFiles.volumeId, volumes.id))
      .where(eq(libraryFiles.seriesId, seriesId));
    if (owned?.n != null) candidates.push(owned.n);
  }
  return candidates.length ? Math.max(...candidates) : null;
}

/**
 * Lazily freezes the floor for a `future` series that has none yet (quick add
 * before metadata hydration). Skips while a unit-writing job is active, so a
 * floor is never frozen below units that are still being written.
 * `excludeJobId` lets a writer settle the floor at the end of its own run.
 */
export async function ensureFutureFloor(
  row: SeriesRow,
  opts: { excludeJobId?: number } = {},
): Promise<SeriesRow> {
  if (row.monitoring !== 'future' || row.futureFloor !== null) return row;
  if (await hasActiveUnitWriter(row.id, opts)) return row;
  const floor = await computeFutureFloor(row.id);
  if (floor === null) return row;
  // Conditional write: a concurrent PATCH away from `future` (or a racing freeze)
  // must never be overwritten with a floor computed from stale state.
  await withWriteLock(() =>
    getDb()
      .update(series)
      .set({ futureFloor: floor })
      .where(
        and(eq(series.id, row.id), eq(series.monitoring, 'future'), isNull(series.futureFloor)),
      ),
  );
  const [fresh] = await getDb().select().from(series).where(eq(series.id, row.id)).limit(1);
  return fresh ?? row;
}

/**
 * Called by each unit-writing job handler after its writes: freezes a pending
 * `future` floor as soon as the last writer for the series finishes, instead of
 * waiting for the next auto-grab or series page view. Never throws (the
 * handler's own work is already done).
 */
export async function settleFutureFloor(seriesId: number, jobId: number): Promise<void> {
  try {
    const [row] = await getDb().select().from(series).where(eq(series.id, seriesId)).limit(1);
    if (row) await ensureFutureFloor(row, { excludeJobId: jobId });
  } catch (err) {
    logger()
      .child({ component: 'future-floor' })
      .warn({ seriesId, err: (err as Error).message }, 'future floor settle failed');
  }
}
