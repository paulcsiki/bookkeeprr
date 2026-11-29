import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { getDb } from './client';
import { downloads, jobs, releases, type JobRow } from './schema';
import { withWriteLock } from './write-lock';

export type JobKind = string;

export type RecordErrorOpts = {
  maxAttempts: number;
};

export async function enqueueJob<P>(
  kind: JobKind,
  payload: P,
  scheduledFor: Date = new Date(),
): Promise<number> {
  return withWriteLock(async () => {
    const [row] = await getDb()
      .insert(jobs)
      .values({
        kind,
        payloadJson: JSON.stringify(payload),
        scheduledFor,
      })
      .returning({ id: jobs.id });
    if (!row) throw new Error('enqueueJob: insert returned no row');
    return row.id;
  });
}

export async function claimNextJob(kind: JobKind): Promise<JobRow | null> {
  const db = getDb();
  const sqlite = db.$client;
  const nowMs = Date.now();

  // Atomically find a pending job and mark it running using a synchronous
  // immediate transaction to prevent two concurrent callers claiming the same row.
  const claimedId = await withWriteLock(() =>
    sqlite
      .transaction((): number | null => {
        const candidate = sqlite
          .prepare(
            `SELECT id FROM jobs
           WHERE kind = ? AND status = 'pending' AND scheduled_for <= ?
           ORDER BY id LIMIT 1`,
          )
          .get(kind, nowMs) as { id: number } | undefined;
        if (!candidate) return null;
        sqlite
          .prepare(
            `UPDATE jobs SET status='running', started_at = ?, attempt = attempt + 1 WHERE id = ?`,
          )
          .run(nowMs, candidate.id);
        return candidate.id;
      })
      .immediate(),
  );

  if (claimedId === null) return null;

  // Fetch via Drizzle so we get camelCase-mapped fields.
  const [refreshed] = await db.select().from(jobs).where(eq(jobs.id, claimedId)).limit(1);
  return refreshed ?? null;
}

/** Claim one specific pending job of `kind` (atomic, like claimNextJob); null when not pending. */
export async function claimJobById(kind: JobKind, id: number): Promise<JobRow | null> {
  const db = getDb();
  const sqlite = db.$client;
  const nowMs = Date.now();
  const claimed = await withWriteLock(() =>
    sqlite
      .transaction((): boolean => {
        const r = sqlite
          .prepare(
            `UPDATE jobs SET status='running', started_at = ?, attempt = attempt + 1
             WHERE id = ? AND kind = ? AND status = 'pending'`,
          )
          .run(nowMs, id, kind);
        return r.changes > 0;
      })
      .immediate(),
  );
  if (!claimed) return null;
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  return row ?? null;
}

/**
 * Record a handler's result. Only a row that is not already `completed` or
 * `cancelled` is touched, and when `claimAttempt` is given (the attempt number
 * the claim got; every claim increments it) only if the row has not been
 * claimed again since: a stale claim's late result is discarded. A row handed
 * back to `pending` or already `failed` by that same claim still takes it.
 */
export async function recordJobResult<R>(
  id: number,
  result: R,
  claimAttempt?: number,
): Promise<void> {
  await withWriteLock(() =>
    getDb()
      .update(jobs)
      .set({
        status: 'completed',
        finishedAt: new Date(),
        resultJson: JSON.stringify(result),
        error: null,
      })
      .where(
        and(
          eq(jobs.id, id),
          notInArray(jobs.status, ['completed', 'cancelled']),
          claimAttempt === undefined ? undefined : eq(jobs.attempt, claimAttempt),
        ),
      ),
  );
}

export async function recordJobError(
  id: number,
  error: string,
  opts: RecordErrorOpts,
  claimAttempt?: number,
): Promise<void> {
  const db = getDb();
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  if (!row) throw new Error(`recordJobError: job ${id} not found`);
  // Same guard as recordJobResult: never touch a finished row or one claimed again.
  if (row.status === 'completed' || row.status === 'cancelled') return;
  if (claimAttempt !== undefined && row.attempt !== claimAttempt) return;
  const reachedLimit = row.attempt >= opts.maxAttempts;
  if (reachedLimit) {
    await withWriteLock(() =>
      db
        .update(jobs)
        .set({ status: 'failed', finishedAt: new Date(), error })
        .where(eq(jobs.id, id)),
    );
  } else {
    await withWriteLock(() =>
      db
        .update(jobs)
        .set({
          status: 'pending',
          startedAt: null,
          finishedAt: null,
          error,
          scheduledFor: new Date(
            Date.now() + Math.min(30_000 * Math.pow(2, row.attempt - 1), 3_600_000),
          ),
        })
        .where(eq(jobs.id, id)),
    );
  }
}

/**
 * Requeue jobs left in `running` by a process that is gone (container restart,
 * crash, OOM kill). Only rows claimed before `claimedBefore` (the worker's boot
 * time) are touched, so a job the web process claimed after boot is left alone.
 * A row that already used all its attempts becomes `interrupted` instead, so a
 * job that keeps killing the process cannot loop forever.
 */
export async function recoverInterruptedJobs(
  claimedBefore: Date,
  maxAttemptsFor: (kind: JobKind) => number,
): Promise<{ requeued: number; interrupted: number }> {
  const db = getDb();
  const stale = await db
    .select({ id: jobs.id, kind: jobs.kind, attempt: jobs.attempt })
    .from(jobs)
    .where(and(eq(jobs.status, 'running'), sql`${jobs.startedAt} < ${claimedBefore.getTime()}`));
  let requeued = 0;
  let interrupted = 0;
  for (const row of stale) {
    if (row.attempt >= maxAttemptsFor(row.kind)) {
      await withWriteLock(() =>
        db
          .update(jobs)
          .set({ status: 'interrupted', finishedAt: new Date(), error: 'interrupted by a restart' })
          .where(and(eq(jobs.id, row.id), eq(jobs.status, 'running'))),
      );
      interrupted++;
    } else {
      await withWriteLock(() =>
        db
          .update(jobs)
          .set({ status: 'pending', startedAt: null, finishedAt: null, scheduledFor: new Date() })
          .where(and(eq(jobs.id, row.id), eq(jobs.status, 'running'))),
      );
      requeued++;
    }
  }
  return { requeued, interrupted };
}

export async function countJobsByStatus(kind: JobKind): Promise<{
  pending: number;
  running: number;
  completed: number;
  failed: number;
  interrupted: number;
  cancelled: number;
}> {
  const rows = (await getDb()
    .select({ status: jobs.status, count: sql<number>`count(*)`.as('count') })
    .from(jobs)
    .where(eq(jobs.kind, kind))
    .groupBy(jobs.status)) as { status: JobRow['status']; count: number }[];

  const out = {
    pending: 0,
    running: 0,
    completed: 0,
    failed: 0,
    interrupted: 0,
    cancelled: 0,
  };
  for (const r of rows) out[r.status] = r.count;
  return out;
}

export async function listJobsByKind(kind: string): Promise<JobRow[]> {
  return getDb().select().from(jobs).where(eq(jobs.kind, kind));
}

/** Job kinds that hydrate a series' metadata from an external source. */
const HYDRATE_KINDS = ['metadata_hydrate', 'comicvine_hydrate', 'novel_updates_hydrate'] as const;

/**
 * Job kinds that do background work referencing a series by `seriesId` in their
 * payload. Drives the series-page activity indicator + empty-state copy.
 *
 * `import` payloads key on `downloadId`, not `seriesId`;
 * {@link activeJobKindsForSeries} resolves them through the download's release.
 */
export const SERIES_ACTIVITY_KINDS = [
  'metadata_hydrate',
  'comicvine_hydrate',
  'novel_updates_hydrate',
  'novel_updates_chapter_sync',
  'mangadex_chapter_sync',
  'mangadex_volume_hydrate',
  'series_release_search',
  'import',
] as const;

/**
 * Distinct kinds of pending/running jobs whose payload references `seriesId`,
 * across the series-activity kinds (metadata/comicvine/novel_updates hydrate,
 * chapter syncs, volume hydrate, import).
 *
 * Drives the series-page activity indicator + empty-state copy. We fetch the
 * small set of active (pending/running) jobs in those kinds via the indexed
 * kind+status query and match the parsed payload's `seriesId` in JS — robust
 * against JSON whitespace/key-order that a `payload_json LIKE` would miss, and
 * cheap because the active set is tiny. Returns distinct kinds (deduped),
 * order unspecified.
 */
export async function activeJobKindsForSeries(seriesId: number): Promise<string[]> {
  const rows = await getDb()
    .select({ kind: jobs.kind, payloadJson: jobs.payloadJson })
    .from(jobs)
    .where(
      and(
        inArray(jobs.kind, SERIES_ACTIVITY_KINDS as unknown as string[]),
        inArray(jobs.status, ['pending', 'running']),
      ),
    );
  const kinds = new Set<string>();
  const importDownloadIds: number[] = [];
  for (const r of rows) {
    try {
      const payload = JSON.parse(r.payloadJson) as { seriesId?: unknown; downloadId?: unknown };
      if (payload?.seriesId === seriesId) kinds.add(r.kind);
      else if (r.kind === 'import' && typeof payload?.downloadId === 'number') {
        importDownloadIds.push(payload.downloadId);
      }
    } catch {
      // Malformed payload — can't match; skip it.
    }
  }
  // Import jobs key on `downloadId`: resolve them to their series through the
  // download's release.
  if (!kinds.has('import') && importDownloadIds.length > 0) {
    const [hit] = await getDb()
      .select({ id: downloads.id })
      .from(downloads)
      .innerJoin(releases, eq(downloads.releaseId, releases.id))
      .where(and(inArray(downloads.id, importDownloadIds), eq(releases.seriesId, seriesId)))
      .limit(1);
    if (hit) kinds.add('import');
  }
  return [...kinds];
}

/**
 * True when a metadata-hydrate job for `seriesId` is still pending or running.
 *
 * Drives the "Fetching details…" indicator on the series page. Reimplemented on
 * top of {@link activeJobKindsForSeries}, narrowed to the hydrate kinds.
 */
export async function hasActiveHydrateJob(seriesId: number): Promise<boolean> {
  const kinds = await activeJobKindsForSeries(seriesId);
  return kinds.some((k) => (HYDRATE_KINDS as readonly string[]).includes(k));
}

/**
 * True when a `kind` job whose payload's `seriesId` equals `seriesId` is still
 * pending. Used to dedupe event-driven per-series jobs (e.g. volume_bundle).
 */
export async function hasPendingJobForSeries(kind: JobKind, seriesId: number): Promise<boolean> {
  const rows = await getDb()
    .select({ payloadJson: jobs.payloadJson })
    .from(jobs)
    .where(and(eq(jobs.kind, kind), eq(jobs.status, 'pending')));
  for (const r of rows) {
    try {
      const payload = JSON.parse(r.payloadJson) as { seriesId?: unknown };
      if (payload?.seriesId === seriesId) return true;
    } catch {
      // Malformed payload - can't match; skip it.
    }
  }
  return false;
}

/**
 * True when an `import` job for `downloadId` is still pending or running.
 *
 * Drives the qbt_watch enqueue dedup: a torrent whose qBit state flaps
 * across restarts can re-trigger the completed-transition repeatedly, which
 * would otherwise enqueue a duplicate import each time. We fetch the small set
 * of active (pending/running) import jobs via the indexed kind+status query and
 * match the parsed payload's `downloadId` in JS — robust against JSON
 * whitespace/key-order that a `payload_json LIKE` would miss, and cheap because
 * the active set is tiny. Mirrors `hasActiveHydrateJob`.
 */
export async function hasPendingImportFor(downloadId: number): Promise<boolean> {
  const rows = await getDb()
    .select({ payloadJson: jobs.payloadJson })
    .from(jobs)
    .where(and(eq(jobs.kind, 'import'), inArray(jobs.status, ['pending', 'running'])));
  for (const r of rows) {
    try {
      const payload = JSON.parse(r.payloadJson) as { downloadId?: unknown };
      if (payload?.downloadId === downloadId) return true;
    } catch {
      // Malformed payload — can't match; skip it.
    }
  }
  return false;
}

export async function getJob(id: number): Promise<JobRow | null> {
  const rows = await getDb().select().from(jobs).where(eq(jobs.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function listRecentJobs(limit: number): Promise<JobRow[]> {
  return getDb()
    .select()
    .from(jobs)
    .orderBy(sql`${jobs.scheduledFor} DESC`)
    .limit(limit);
}

/**
 * Scheduler housekeeping kinds that run on a timer for every install and say
 * nothing to a person looking at "Tasks" (they would bury everything else).
 */
export const BACKGROUND_JOB_KINDS: readonly string[] = [
  'qbt_watch',
  'indexer_poll',
  'indexer_poll_fanout',
  'novel_updates_chapter_sync_fanout',
  'updates_check',
  'cloud_key_rotation',
  'system',
];

/** The most recent user-facing jobs (background kinds excluded), newest first. */
export async function listRecentTaskJobs(limit: number): Promise<JobRow[]> {
  return getDb()
    .select()
    .from(jobs)
    .where(notInArray(jobs.kind, [...BACKGROUND_JOB_KINDS]))
    .orderBy(desc(jobs.id))
    .limit(limit);
}
