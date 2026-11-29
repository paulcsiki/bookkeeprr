import { readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { auditEvents, libraryFiles, series } from '@/server/db/schema';
import { deleteLibraryFile } from '@/server/db/library-files';
import { markReleaseRejected } from '@/server/db/releases';
import { enqueueJob } from '@/server/db/jobs';
import { resolveLibraryFilePath } from '@/server/reader/path-safety';
import { checkFile } from '@/server/importer/health-check';
import { recordAuditEvent } from '@/server/audit/record';
import type { ContentType } from '@/server/content-type';
import { getAllLibraryRoots, getMediaRoot } from '@/server/content-type/paths';
import { logger } from '@/server/logger';
import type { JobKindDescriptor } from '../types';
import { DEFAULT_RETRY_POLICY, DEFAULT_TIMEOUT_MS } from '../types';

const Payload = z.object({}).passthrough();

export type LibraryHealthScanResult = {
  scanned: number;
  bad: number;
  deleted: number;
  /** Bad files the admin adopted in place: left on disk and in the library for the admin to decide. */
  flagged: number;
  /** Paths of the flagged files, so the admin can see which ones need a decision. */
  flaggedPaths: string[];
  inconclusive: number;
  /** Rows whose file was gone from an available library root (row removed, release untouched). */
  missing: number;
  seriesRequeued: number;
  errors: string[];
};

type ScanRow = {
  id: number;
  path: string;
  seriesId: number;
  volumeId: number | null;
  sourceReleaseId: number | null;
  contentType: ContentType;
};

/**
 * Library health-scan.
 *
 * Opens every `library_files` row with the reader probers and remediates
 * corrupt / wrong-format content. SAFETY-CRITICAL: it acts destructively ONLY
 * on `checkFile` → `status:'bad'`. A `status:'inconclusive'` result (a checker
 * that couldn't run — e.g. `7z` missing for a `.cbr`, or an IO error) is counted
 * and logged but NEVER touched: deleting on inconclusive could wipe the whole
 * library when the host environment is merely broken. `status:'ok'` is left
 * alone too.
 *
 * For each bad file: warn-log + `library.bad_content` audit event; when it came
 * from a download, delete the
 * on-disk file (best-effort, tolerating ENOENT), delete the DB row, blacklist
 * the source release, and remember the series. After the sweep, every affected
 * series gets a `series_release_search` job so auto-grab can fetch a replacement
 * (the volume is now unowned and the bad release is rejected).
 *
 * A MISSING file is not corruption and never blacklists its release. Its row is
 * removed only when the library root that holds it is available (exists and is
 * not empty, so an unmounted share never counts) and the missing files are a
 * small share of the library (circuit breaker); otherwise the rows are left
 * alone and counted as inconclusive.
 */

/** Missing files above this count AND this share of the library abort cleanup. */
const MISSING_BREAKER_MIN = 5;
const MISSING_BREAKER_SHARE = 0.2;

/** A root is available when it exists, is readable, and is not empty. */
async function isRootAvailable(dir: string): Promise<boolean> {
  try {
    const entries = await readdir(dir);
    return entries.length > 0;
  } catch {
    return false;
  }
}

function isUnder(p: string, root: string): boolean {
  const r = path.resolve(root);
  const f = path.resolve(p);
  return f === r || f.startsWith(r + path.sep);
}
async function hasBadContentEvent(libraryFileId: number): Promise<boolean> {
  const rows = await getDb()
    .select({ id: auditEvents.id })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.action, 'library.bad_content'),
        eq(auditEvents.targetKind, 'library_file'),
        eq(auditEvents.targetId, String(libraryFileId)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export const libraryHealthScanDescriptor: JobKindDescriptor<
  Record<string, unknown>,
  LibraryHealthScanResult
> = {
  kind: 'library_health_scan',
  retryPolicy: DEFAULT_RETRY_POLICY,
  timeoutMs: DEFAULT_TIMEOUT_MS * 10,
  handler: async (raw, jobId) => {
    const log = logger().child({ component: 'library_health_scan', jobId });
    Payload.parse(raw);

    const rows: ScanRow[] = await getDb()
      .select({
        id: libraryFiles.id,
        path: libraryFiles.path,
        seriesId: libraryFiles.seriesId,
        volumeId: libraryFiles.volumeId,
        sourceReleaseId: libraryFiles.sourceReleaseId,
        contentType: series.contentType,
      })
      .from(libraryFiles)
      .innerJoin(series, eq(libraryFiles.seriesId, series.id));

    let scanned = 0;
    let bad = 0;
    let deleted = 0;
    let flagged = 0;
    const flaggedPaths: string[] = [];
    let inconclusive = 0;
    let missing = 0;
    const errors: string[] = [];
    const affectedSeries = new Set<number>();
    const missingRows: ScanRow[] = [];

    // Known roots (most specific first) and their availability.
    const roots = [...(await getAllLibraryRoots()), await getMediaRoot()].sort(
      (a, b) => b.length - a.length,
    );
    const rootAvailable = new Map<string, boolean>();
    for (const root of roots) {
      if (!rootAvailable.has(root)) rootAvailable.set(root, await isRootAvailable(root));
    }

    for (const row of rows) {
      scanned++;

      // Resolve the safe on-disk path (symlink-escape guarded). If the resolver
      // can't produce a path (forbidden / not on disk), fall back to the stored
      // path so checkFile can still classify it (a missing file → bad/missing,
      // which cleanly removes the orphaned row).
      let probePath = row.path;
      try {
        const resolved = await resolveLibraryFilePath(row.id);
        if (resolved.ok) probePath = resolved.path;
      } catch (err) {
        log.warn(
          { libraryFileId: row.id, path: row.path, err: (err as Error).message },
          'library scan: path resolve failed, using stored path',
        );
      }

      let result;
      try {
        result = await checkFile(probePath, row.contentType);
      } catch (err) {
        // A checker should never throw, but if it does treat it as inconclusive
        // — NEVER delete on an unexpected failure.
        const reason = err instanceof Error ? err.message : String(err);
        log.warn(
          { libraryFileId: row.id, path: probePath, reason },
          'library scan: inconclusive (skipped)',
        );
        inconclusive++;
        continue;
      }

      if (result.status === 'ok') continue;

      if (result.status === 'bad' && result.reason === 'missing') {
        // Not corruption: decided after the sweep (root check + breaker).
        missingRows.push(row);
        continue;
      }

      if (result.status === 'inconclusive') {
        // SAFETY: never delete on inconclusive — only count + log.
        log.warn(
          { libraryFileId: row.id, path: probePath, reason: result.reason },
          'library scan: inconclusive (skipped)',
        );
        inconclusive++;
        continue;
      }

      // status === 'bad' → remediate.
      bad++;
      log.warn(
        {
          libraryFileId: row.id,
          seriesId: row.seriesId,
          volumeId: row.volumeId,
          path: probePath,
          reason: result.reason,
        },
        'bad content found',
      );
      // A kept (flagged) file is reported by every scan but audited once.
      const alreadyAudited = row.sourceReleaseId === null && (await hasBadContentEvent(row.id));
      if (!alreadyAudited) {
        await recordAuditEvent({
          actor: { kind: 'system' },
          action: 'library.bad_content',
          target: { kind: 'library_file', id: String(row.id) },
          metadata: {
            libraryFileId: row.id,
            seriesId: row.seriesId,
            volumeId: row.volumeId,
            sourceReleaseId: row.sourceReleaseId,
            path: probePath,
            reason: result.reason,
          },
        });
      }

      // A file the admin brought in themselves has no source release to
      // re-grab: nothing would replace it, so keep it and let them decide.
      if (row.sourceReleaseId === null) {
        flagged++;
        flaggedPaths.push(probePath);
        continue;
      }

      // Delete the on-disk file (best-effort; tolerate a missing file).
      try {
        await unlink(probePath);
      } catch (err) {
        const code = (err as { code?: unknown } | null)?.code;
        if (code !== 'ENOENT') {
          const msg = err instanceof Error ? err.message : String(err);
          log.warn({ libraryFileId: row.id, path: probePath, err: msg }, 'unlink failed');
          errors.push(`unlink ${row.id}: ${msg}`);
        }
      }

      await deleteLibraryFile(row.id);
      deleted++;

      if (row.sourceReleaseId) {
        await markReleaseRejected(row.sourceReleaseId, result.reason);
      }

      affectedSeries.add(row.seriesId);
    }

    // Missing files: only rows under an available root are candidates, and
    // only when they are a small share of the library.
    const removable: ScanRow[] = [];
    for (const row of missingRows) {
      const root = roots.find((r) => isUnder(row.path, r));
      if (root === undefined || rootAvailable.get(root) !== true) {
        log.warn(
          { libraryFileId: row.id, path: row.path, root: root ?? null },
          'library scan: file missing but its library root is unavailable (skipped)',
        );
        inconclusive++;
        continue;
      }
      removable.push(row);
    }
    if (
      removable.length > MISSING_BREAKER_MIN &&
      removable.length > rows.length * MISSING_BREAKER_SHARE
    ) {
      log.warn(
        { missing: removable.length, scanned: rows.length },
        'library scan: too many missing files, skipping cleanup',
      );
      errors.push(
        `${removable.length} of ${rows.length} files are missing; cleanup skipped (check that the library folders are mounted)`,
      );
      inconclusive += removable.length;
    } else {
      for (const row of removable) {
        log.warn(
          { libraryFileId: row.id, seriesId: row.seriesId, path: row.path },
          'library scan: file missing, removing orphaned row',
        );
        await recordAuditEvent({
          actor: { kind: 'system' },
          action: 'library.bad_content',
          target: { kind: 'library_file', id: String(row.id) },
          metadata: {
            libraryFileId: row.id,
            seriesId: row.seriesId,
            volumeId: row.volumeId,
            sourceReleaseId: row.sourceReleaseId,
            path: row.path,
            reason: 'missing',
          },
        });
        await deleteLibraryFile(row.id);
        missing++;
        affectedSeries.add(row.seriesId);
      }
    }

    let seriesRequeued = 0;
    for (const seriesId of affectedSeries) {
      try {
        await enqueueJob('series_release_search', { seriesId });
        seriesRequeued++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        log.warn({ seriesId, err: msg }, 'failed to enqueue series_release_search');
        errors.push(`requeue ${seriesId}: ${msg}`);
      }
    }

    log.info(
      {
        scanned,
        bad,
        deleted,
        flagged,
        inconclusive,
        missing,
        seriesRequeued,
        errors: errors.length,
      },
      'library health scan complete',
    );
    return {
      scanned,
      bad,
      deleted,
      flagged,
      flaggedPaths,
      inconclusive,
      missing,
      seriesRequeued,
      errors,
    };
  },
};
