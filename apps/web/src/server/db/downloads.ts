import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { getDb } from './client';
import { downloads, indexers, releases, series, type DownloadRow, type ReleaseRow } from './schema';
import { withWriteLock } from './write-lock';
import { clearGrabFailure, recordGrabFailure } from './releases';
import type { QueueJoinRow } from '@/server/readarr/queue-mapper';
import type { FailedJoinRow, GrabbedJoinRow } from '@/server/readarr/history-mapper';

export type DownloadStatus =
  'queued' | 'downloading' | 'completed' | 'importing' | 'imported' | 'failed' | 'superseded';

export type DownloadClientKind = 'qbittorrent' | 'suwayomi' | 'rtorrent';

export type DownloadCreate = {
  releaseId: number;
  /** Defaults to 'qbittorrent'. */
  client?: DownloadClientKind;
  clientRef: string;
  status?: DownloadStatus;
};

export type DownloadUpdate = Partial<{
  status: DownloadStatus;
  completedAt: Date | null;
  importedAt: Date | null;
  error: string | null;
  bytesDownloaded: number;
  lastProgressAt: Date | null;
  progress: number | null;
}>;

export async function insertDownload(input: DownloadCreate): Promise<number> {
  return withWriteLock(async () => {
    const now = new Date();
    const [row] = await getDb()
      .insert(downloads)
      .values({
        releaseId: input.releaseId,
        client: input.client ?? 'qbittorrent',
        clientRef: input.clientRef,
        status: input.status ?? 'queued',
        // Initialize lastProgressAt to now so the 5-minute stall window starts
        // at grab time rather than the epoch.
        lastProgressAt: now,
        bytesDownloaded: 0,
      })
      .returning({ id: downloads.id });
    if (!row) throw new Error('insertDownload: insert returned no row');
    return row.id;
  });
}

export async function getDownload(id: number): Promise<DownloadRow | null> {
  const rows = await getDb().select().from(downloads).where(eq(downloads.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getDownloadByClientRef(
  client: DownloadClientKind,
  ref: string,
): Promise<DownloadRow | null> {
  const rows = await getDb()
    .select()
    .from(downloads)
    .where(and(eq(downloads.client, client), eq(downloads.clientRef, ref)))
    .limit(1);
  return rows[0] ?? null;
}

/** Look a download up by `client_ref` across every client. Refs are unique per
 *  client; a torrent hash and a Suwayomi `mangaId:chapterId` cannot collide in
 *  practice, so the first match wins. */
export async function getDownloadByAnyClientRef(ref: string): Promise<DownloadRow | null> {
  const rows = await getDb().select().from(downloads).where(eq(downloads.clientRef, ref)).limit(1);
  return rows[0] ?? null;
}

export async function listDownloads(): Promise<DownloadRow[]> {
  return getDb().select().from(downloads);
}

export async function listDownloadsByStatus(status: DownloadStatus): Promise<DownloadRow[]> {
  return getDb().select().from(downloads).where(eq(downloads.status, status));
}

export async function updateDownload(id: number, patch: DownloadUpdate): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  const transition = patch.status === 'failed' || patch.status === 'imported';
  const before = transition ? await getDownload(id) : null;
  // A failure stamps completedAt (unless the row already has one, e.g. it
  // completed and then failed to import) so "failed in the last day" measures
  // from the failure, not from when the grab was added.
  const set =
    patch.status === 'failed' && patch.completedAt == null
      ? { ...patch, completedAt: sql`coalesce(${downloads.completedAt}, ${Date.now()})` }
      : patch;
  await withWriteLock(() => getDb().update(downloads).set(set).where(eq(downloads.id, id)));
  if (before && before.client === 'suwayomi') await syncSuwayomiBackoff(before, patch.status!);
}

/**
 * Atomically retire a failed download for a retry: flips it to `superseded`
 * only while it is still `failed`. Returns false when another caller got there
 * first (or the row is no longer failed), so concurrent retries act once.
 */
export async function claimFailedDownload(id: number): Promise<boolean> {
  const claimed = await withWriteLock(() =>
    getDb()
      .update(downloads)
      .set({ status: 'superseded' })
      .where(and(eq(downloads.id, id), eq(downloads.status, 'failed')))
      .returning({ id: downloads.id }),
  );
  return claimed.length > 0;
}

/**
 * Suwayomi downloads are retried on the same row, so the grab backoff has to
 * follow the download itself, not the enqueue: a download that fails (client
 * error, missing, stalled, import failure) records a grab failure on its
 * release, and only an import clears it. A successful enqueue leaves the count
 * alone, so a chapter that keeps failing backs off longer each time. Torrent
 * rows are unchanged (their backoff is about the grab call).
 */
async function syncSuwayomiBackoff(before: DownloadRow, status: DownloadStatus): Promise<void> {
  if (status === 'failed' && before.status !== 'failed') {
    await recordGrabFailure(before.releaseId);
  } else if (status === 'imported' && before.status !== 'imported') {
    await clearGrabFailure(before.releaseId);
  }
}

/**
 * Put a terminal (failed/superseded) download back to a fresh `queued` state so
 * the same client item can be fetched again on the same row (the
 * `(client, client_ref)` unique index forbids a second row for it).
 */
export async function resetDownloadForRetry(id: number, releaseId: number): Promise<void> {
  const now = new Date();
  await withWriteLock(() =>
    getDb()
      .update(downloads)
      .set({
        releaseId,
        status: 'queued',
        error: null,
        completedAt: null,
        importedAt: null,
        progress: null,
        bytesDownloaded: 0,
        addedAt: now,
        lastProgressAt: now,
      })
      .where(eq(downloads.id, id)),
  );
}

/** Every download of a release from this indexer. */
export async function listDownloadsForIndexer(indexerId: number): Promise<DownloadRow[]> {
  const rows = await getDb()
    .select({ download: downloads })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .where(eq(releases.indexerId, indexerId));
  return rows.map((r) => r.download);
}

export async function deleteDownload(id: number): Promise<void> {
  await withWriteLock(() => getDb().delete(downloads).where(eq(downloads.id, id)));
}

const PENDING_STATUSES: DownloadStatus[] = ['queued', 'downloading', 'completed', 'importing'];

export async function listPendingDownloads(): Promise<DownloadRow[]> {
  return getDb().select().from(downloads).where(inArray(downloads.status, PENDING_STATUSES));
}

/** Active (queued/downloading/completed/importing) downloads on one client. */
export async function countActiveDownloadsByClient(client: DownloadClientKind): Promise<number> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)` })
    .from(downloads)
    .where(and(eq(downloads.client, client), inArray(downloads.status, PENDING_STATUSES)));
  return row?.n ?? 0;
}

/** Imported, still-attached downloads on one client (left in the client after import). */
export async function listLeftoverDownloadsByClient(
  client: DownloadClientKind,
): Promise<DownloadRow[]> {
  return getDb()
    .select()
    .from(downloads)
    .where(
      and(
        eq(downloads.client, client),
        eq(downloads.status, 'imported'),
        isNull(downloads.detachedAt),
      ),
    );
}

/** Stamps `detachedAt` on the given downloads (they no longer live in a client). */
export async function markDownloadsDetached(ids: number[], at: Date = new Date()): Promise<void> {
  if (ids.length === 0) return;
  await withWriteLock(() =>
    getDb().update(downloads).set({ detachedAt: at }).where(inArray(downloads.id, ids)),
  );
}

export async function listImportedDownloads(): Promise<DownloadRow[]> {
  return getDb()
    .select()
    .from(downloads)
    .where(and(eq(downloads.status, 'imported'), isNull(downloads.detachedAt)));
}

export async function listDownloadsByRelease(releaseId: number): Promise<DownloadRow[]> {
  return getDb().select().from(downloads).where(eq(downloads.releaseId, releaseId));
}

export async function listDownloadsForReleaseIds(releaseIds: number[]): Promise<DownloadRow[]> {
  if (releaseIds.length === 0) return [];
  return getDb().select().from(downloads).where(inArray(downloads.releaseId, releaseIds));
}

/**
 * Returns true when any active (non-failed, non-superseded) download exists for
 * a release that covers `target` in the given series. Used by the auto-grab loop
 * to enforce the one-active-grab-per-target rule: we never open a second grab
 * for a target that already has one in flight (queued/downloading/completed/
 * importing/imported).
 *
 * NOTE: `failed` and `superseded` are explicitly excluded — a stalled download
 * that was marked `failed` is no longer active, so the next cycle may grab the
 * next-best candidate.
 */
export async function hasActiveDownloadForSeriesTarget(
  seriesId: number,
  target: number,
  /**
   * The unit `target` is in. For 'volume' (a volume-granularity series) only
   * volume/batch releases can cover it: a chapter release's numbers are
   * chapter numbers, so chapter 3 must never block volume 3.
   */
  unit: 'volume' | 'chapter' = 'chapter',
): Promise<boolean> {
  const ACTIVE_NON_FAILED: DownloadStatus[] = [
    'queued',
    'downloading',
    'completed',
    'importing',
    'imported',
  ];
  const rows = await getDb()
    .select({ downloadId: downloads.id })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .where(
      and(
        eq(releases.seriesId, seriesId),
        inArray(downloads.status, ACTIVE_NON_FAILED),
        unit === 'volume' ? ne(releases.targetKind, 'chapter') : undefined,
        // An imported Suwayomi chapter is ownership (or was bundled away), not
        // an in-flight grab: only in-flight Suwayomi rows block a target.
        sql`NOT (${downloads.client} = 'suwayomi' AND ${downloads.status} = 'imported')`,
        // An imported multi-unit release (a batch / range) delivered what it
        // had; ownership now comes from the library. A unit its pack lacked
        // must stay fillable, so it never blocks. An imported single-unit
        // release still blocks its unit, so a misplaced import cannot make
        // auto-grab fetch every other release for that unit in turn.
        sql`NOT (${downloads.status} = 'imported' AND ${releases.targetLow} <> ${releases.targetHigh})`,
        // targetLow and targetHigh cover the target (target >= targetLow AND target <= targetHigh)
        sql`${releases.targetLow} IS NOT NULL AND ${releases.targetHigh} IS NOT NULL AND ${releases.targetLow} <= ${target} AND ${releases.targetHigh} >= ${target}`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * Downloads for a series in the given statuses, paired with their release.
 * Joins downloads→releases and filters by `releases.seriesId`. Used by the
 * post-import redundancy sweep to find still-active sibling downloads.
 */
export async function listActiveDownloadsForSeries(
  seriesId: number,
  statuses: DownloadStatus[],
): Promise<{ download: DownloadRow; release: ReleaseRow }[]> {
  if (statuses.length === 0) return [];
  const rows = await getDb()
    .select({ download: downloads, release: releases })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .where(and(eq(releases.seriesId, seriesId), inArray(downloads.status, statuses)));
  return rows;
}

export async function listActiveDownloadsForQueue(
  limit: number,
  offset: number,
): Promise<{ rows: QueueJoinRow[]; total: number }> {
  const db = getDb();
  const rows = await db
    .select({
      downloadId: downloads.id,
      downloadStatus: downloads.status,
      downloadAddedAt: downloads.addedAt,
      downloadError: downloads.error,
      clientRef: downloads.clientRef,
      client: downloads.client,
      releaseTitle: releases.title,
      releaseSizeBytes: releases.sizeBytes,
      seriesId: releases.seriesId,
      indexerName: indexers.name,
    })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .innerJoin(indexers, eq(releases.indexerId, indexers.id))
    .innerJoin(series, eq(releases.seriesId, series.id))
    .where(and(ne(downloads.status, 'imported'), ne(downloads.status, 'superseded')))
    .orderBy(desc(downloads.addedAt))
    .limit(limit)
    .offset(offset);

  const [countRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .innerJoin(series, eq(releases.seriesId, series.id))
    .where(and(ne(downloads.status, 'imported'), ne(downloads.status, 'superseded')));

  const mapped: QueueJoinRow[] = rows.map((r) => ({
    downloadId: r.downloadId,
    downloadStatus: r.downloadStatus,
    downloadAddedAt: r.downloadAddedAt,
    downloadError: r.downloadError,
    clientRef: r.clientRef,
    client: r.client,
    releaseTitle: r.releaseTitle,
    releaseSizeBytes: r.releaseSizeBytes,
    seriesId: r.seriesId as number,
    indexerName: r.indexerName,
    volumeId: null,
  }));

  return { rows: mapped, total: Number(countRow?.count ?? 0) };
}

export async function listGrabbedForHistory(limit: number): Promise<GrabbedJoinRow[]> {
  const rows = await getDb()
    .select({
      downloadId: downloads.id,
      clientRef: downloads.clientRef,
      addedAt: downloads.addedAt,
      releaseTitle: releases.title,
      seriesId: releases.seriesId,
    })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .orderBy(desc(downloads.addedAt))
    .limit(limit);
  return rows
    .filter((r): r is typeof r & { seriesId: number } => r.seriesId !== null)
    .map((r) => ({
      downloadId: r.downloadId,
      clientRef: r.clientRef,
      addedAt: r.addedAt,
      releaseTitle: r.releaseTitle,
      seriesId: r.seriesId,
      volumeId: null,
    }));
}

export async function listFailedForHistory(limit: number): Promise<FailedJoinRow[]> {
  const rows = await getDb()
    .select({
      downloadId: downloads.id,
      clientRef: downloads.clientRef,
      addedAt: downloads.addedAt,
      releaseTitle: releases.title,
      seriesId: releases.seriesId,
      error: downloads.error,
    })
    .from(downloads)
    .innerJoin(releases, eq(downloads.releaseId, releases.id))
    .where(and(eq(downloads.status, 'failed'), sql`${downloads.error} IS NOT NULL`))
    .orderBy(desc(downloads.addedAt))
    .limit(limit);
  return rows
    .filter(
      (r): r is typeof r & { seriesId: number; error: string } =>
        r.seriesId !== null && r.error !== null,
    )
    .map((r) => ({
      downloadId: r.downloadId,
      clientRef: r.clientRef,
      addedAt: r.addedAt,
      releaseTitle: r.releaseTitle,
      seriesId: r.seriesId,
      volumeId: null,
      error: r.error,
    }));
}

export type DownloadBadgeCounts = { active: number; failed: number; failedRecent: number };

const BADGE_ACTIVE_STATUSES = ['queued', 'downloading', 'importing'] as const;
const RECENT_FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Counts for the Activity nav badge, polled every few seconds, so it is one
 * grouped query. `failedRecent` = failed rows whose completedAt (else addedAt)
 * falls in the 24h before `now`.
 */
export async function countDownloadsForBadge(now: Date): Promise<DownloadBadgeCounts> {
  const cutoff = now.getTime() - RECENT_FAILURE_WINDOW_MS;
  const rows = await getDb()
    .select({
      status: downloads.status,
      n: sql<number>`count(*)`,
      recent: sql<number>`sum(coalesce(${downloads.completedAt}, ${downloads.addedAt}) >= ${cutoff})`,
    })
    .from(downloads)
    .where(inArray(downloads.status, [...BADGE_ACTIVE_STATUSES, 'failed']))
    .groupBy(downloads.status);
  const out: DownloadBadgeCounts = { active: 0, failed: 0, failedRecent: 0 };
  for (const r of rows) {
    if (r.status === 'failed') {
      out.failed = r.n;
      out.failedRecent = r.recent ?? 0;
    } else {
      out.active += r.n;
    }
  }
  return out;
}
