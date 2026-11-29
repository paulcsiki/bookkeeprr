import { failureKind } from '@bookkeeprr/logic';
import type { DownloadRow } from '@/server/db/schema';
import { claimFailedDownload } from '@/server/db/downloads';
import { clearGrabFailure, getRelease, markReleaseRejected } from '@/server/db/releases';
import { getSeries } from '@/server/db/series';
import { enqueueJob, hasPendingJobForSeries } from '@/server/db/jobs';
import { getDownloadClient } from '@/server/download-clients';
import { logger } from '@/server/logger';

/**
 * Queue a release search for a series unless one is already pending, so a
 * burst of retries for the same series does not pile up duplicate searches.
 */
export async function enqueueSeriesSearch(seriesId: number): Promise<void> {
  if (await hasPendingJobForSeries('series_release_search', seriesId)) return;
  await enqueueJob('series_release_search', { seriesId });
}

export type RetryOutcome = {
  /** The series to search, or null when there is none (orphaned or unmonitored release). */
  seriesId: number | null;
  rejected: boolean;
  /** True when the row was no longer `failed` (e.g. a concurrent retry claimed it); nothing was done. */
  skipped: boolean;
};

/**
 * Re-search a failed download. The row is first claimed atomically (failed ->
 * superseded), so concurrent retries of the same row act once; a row that is no
 * longer failed is skipped untouched.
 *
 * A health-rejected release is bad in itself: it is rejected (so the search
 * will not grab it again) and removed from the client with its files. A stall
 * is not proof of a bad release: the watcher rejects a torrent release on its
 * second stall, so retry leaves the rejection state alone. Every kind but
 * health-rejected is removed without touching files and (unless rejected) its
 * grab backoff is cleared so the search may grab it again right away. The
 * client removal is best-effort. A Suwayomi chapter or a torrent re-grabbed by
 * the search reuses the superseded row.
 *
 * Returns the series to search (null when the release has no series or the
 * series is unmonitored) and whether the release was rejected. With
 * `enqueue: false` the caller queues the search itself (bulk retry dedupes).
 */
export async function retryFailedDownload(
  row: DownloadRow,
  opts: { enqueue: boolean },
): Promise<RetryOutcome> {
  // A row detached from its client has nothing to retry against.
  if (row.detachedAt) return { seriesId: null, rejected: false, skipped: true };
  if (!(await claimFailedDownload(row.id))) {
    return { seriesId: null, rejected: false, skipped: true };
  }

  const log = logger().child({ component: 'downloads.retry' });
  const kind = failureKind(row.error);
  const release = await getRelease(row.releaseId);
  const destructive = kind === 'health_rejected';

  let rejected = false;
  if (release) {
    if (destructive) {
      // Keep an existing rejection (e.g. the importer's detailed health-check reason).
      if (release.rejectedAt === null) await markReleaseRejected(release.id, `retry: ${kind}`);
      rejected = true;
    } else if (release.rejectedAt !== null) {
      // Already rejected (e.g. a torrent's second stall): report it.
      rejected = true;
    } else {
      await clearGrabFailure(release.id);
    }
  }

  try {
    await getDownloadClient(row.client).remove(row.clientRef, { deleteFiles: destructive });
  } catch (err) {
    log.warn(
      { err: (err as Error).message, ref: row.clientRef, client: row.client },
      'client remove failed during retry; continuing',
    );
  }

  let seriesId = release?.seriesId ?? null;
  if (seriesId !== null && (await getSeries(seriesId))?.monitoring === 'none') seriesId = null;
  if (opts.enqueue && seriesId !== null) await enqueueSeriesSearch(seriesId);
  return { seriesId, rejected, skipped: false };
}
