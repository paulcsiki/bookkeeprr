import { z } from 'zod';
import { redactSecrets } from '@/server/util/redact-secrets';
import { importDownload, ImportNotReadyError, type ImportResult } from '@/server/importer';
import { getDownload, markDownloadsDetached, updateDownload } from '@/server/db/downloads';
import { getRelease } from '@/server/db/releases';
import { getSeries } from '@/server/db/series';
import { cancelRedundantSiblingDownloads } from '@/server/importer/cancel-redundant';
import { logger } from '@/server/logger';
import { safeNotifyImportSummary, safeNotifyFailure } from '@/server/notifications';
import { safeTriggerRefresh } from '@/server/library-sync';
import { getDownloadClient } from '@/server/download-clients';
import { torrentCleanupSetting } from '@/server/db/settings/library';
import type { JobKindDescriptor } from '../types';
import { safeEnqueueVolumeBundle } from './volume-bundle';
import { DEFAULT_TIMEOUT_MS } from '../types';

/**
 * after_import torrent cleanup: when the policy is `after_import` and the row's
 * torrent client is the active one, remove the torrent (optionally its files)
 * once the download is imported, and mark the row detached. A delete failure must never fail or revert the import — the file is
 * already a separate hardlink/copy in the library — so we only log a warning.
 */
async function maybeCleanupAfterImport(downloadId: number): Promise<void> {
  const log = logger().child({ component: 'import' });
  try {
    const policy = await torrentCleanupSetting.get();
    if (policy.mode !== 'after_import') return;
    const download = await getDownload(downloadId);
    if (!download) return;
    // The torrent-cleanup policy only applies to torrent downloads.
    if (download.client !== 'qbittorrent' && download.client !== 'rtorrent') return;
    const client = getDownloadClient(download.client);
    if (!(await client.isConfigured())) return;
    await client.remove(download.clientRef, { deleteFiles: policy.deleteFiles });
    // The torrent no longer lives in the client (so it is no switch leftover).
    await markDownloadsDetached([downloadId]);
    log.info(
      { downloadId, hash: download.clientRef, deleteFiles: policy.deleteFiles },
      'removed torrent after import',
    );
  } catch (err) {
    log.warn(
      { err: (err as Error).message, downloadId },
      'after_import torrent cleanup failed; continuing',
    );
  }
}

/**
 * After a successful import, cancel + delete (qBit) still-active sibling
 * downloads for the same series whose release now covers only already-owned
 * targets. Best-effort: a failure here must never fail or revert the import (the
 * files already landed in the library), so we only log a warning. The series is
 * resolved download→release→series — `ImportResult` doesn't carry it.
 */
async function maybeCancelRedundant(downloadId: number): Promise<void> {
  const log = logger().child({ component: 'import' });
  try {
    const download = await getDownload(downloadId);
    if (!download) return;
    const release = await getRelease(download.releaseId);
    if (!release || release.seriesId === null) return;
    await cancelRedundantSiblingDownloads(downloadId, release.seriesId);
  } catch (err) {
    log.warn(
      { err: (err as Error).message, downloadId },
      'cancel-redundant sweep failed; continuing',
    );
  }
}

/**
 * After a successful import into a volume-granularity series, enqueue a
 * volume_bundle run (chapter files may now complete a volume, or be redundant
 * next to a newly imported volume file). Best-effort, like the steps above.
 */
async function maybeEnqueueVolumeBundle(downloadId: number): Promise<void> {
  try {
    const download = await getDownload(downloadId);
    if (!download) return;
    const release = await getRelease(download.releaseId);
    if (!release || release.seriesId === null) return;
    const series = await getSeries(release.seriesId);
    if (series) await safeEnqueueVolumeBundle(series);
  } catch (err) {
    logger()
      .child({ component: 'import' })
      .warn(
        { err: (err as Error).message, downloadId },
        'volume_bundle enqueue failed; continuing',
      );
  }
}

/**
 * How long after completion an import may keep waiting for the torrent client
 * to finish moving the files before it is failed for real.
 */
export const IMPORT_NOT_READY_WINDOW_MS = 30 * 60 * 1000;

const Payload = z.object({ downloadId: z.number().int().positive() });

// Downloads being imported in this process. The runner's timeout does not
// cancel a handler, so a retry can start while the first attempt is still
// running; it must not import (and stage, and clean up) the same download
// concurrently.
const importing = new Set<number>();

export const importDescriptor: JobKindDescriptor<{ downloadId: number }, ImportResult> = {
  kind: 'import',
  retryPolicy: { maxAttempts: 3 },
  timeoutMs: DEFAULT_TIMEOUT_MS * 5,
  handler: async (rawPayload) => {
    const log = logger().child({ component: 'import' });
    const { downloadId } = Payload.parse(rawPayload);
    if (importing.has(downloadId)) {
      log.info({ downloadId }, 'import already running for this download; skipping');
      return { imported: [], skipped: [], conflicts: [], failed: [] };
    }
    importing.add(downloadId);
    try {
      return await runImport(downloadId, log);
    } finally {
      importing.delete(downloadId);
    }
  },
};

async function runImport(
  downloadId: number,
  log: ReturnType<typeof logger>,
): Promise<ImportResult> {
  // A re-run for a download that already imported (worker restart, manual
  // retry, duplicate job) is a no-op: never clobber its status.
  const current = await getDownload(downloadId);
  if (current?.status === 'imported') {
    log.info({ downloadId }, 'download already imported; no-op');
    return { imported: [], skipped: [], conflicts: [], failed: [] };
  }
  await updateDownload(downloadId, { status: 'importing', error: null });
  try {
    const result = await importDownload(downloadId);
    if (result.imported.length > 0) {
      // ONE summary notification per import run — not one per file. Large
      // "complete" packs (dozens of volumes) otherwise emit a notification
      // storm. A duplicate job that found the torrent already gone returns an
      // empty result here, so it neither re-notifies nor cleans up again.
      await safeNotifyImportSummary(downloadId, result.imported.length);
      await safeTriggerRefresh(downloadId);
      // Only clean up the torrent when files actually landed in the library.
      // A "successful" import can still import zero files (everything routed
      // to skips); deleting the torrent (esp. with deleteFiles) then would be
      // data loss with nothing to show for it.
      await maybeCleanupAfterImport(downloadId);
      // Cancel still-active sibling downloads now made redundant by this
      // import (e.g. a duplicate single covering a volume we just got).
      await maybeCancelRedundant(downloadId);
      await maybeEnqueueVolumeBundle(downloadId);
    }
    return result;
  } catch (err) {
    // Stored on the download row, which every member sees: never echo credentials.
    const message = redactSecrets((err as Error).message);
    if (err instanceof ImportNotReadyError) {
      const download = await getDownload(downloadId);
      // Rows adopted already-completed have no completedAt; fall back to addedAt
      // so the window is always bounded.
      const completedAt = (download?.completedAt ?? download?.addedAt)?.getTime() ?? Date.now();
      if (Date.now() - completedAt < IMPORT_NOT_READY_WINDOW_MS) {
        // Leave it `completed` with a marker; the watcher re-enqueues the
        // import each tick until the files show up or the window closes.
        log.info({ downloadId, reason: message }, 'import waiting for client files');
        await updateDownload(downloadId, { status: 'completed', error: `not-ready: ${message}` });
        return { imported: [], skipped: [], conflicts: [], failed: [] };
      }
    }
    log.warn({ err: message, downloadId }, 'import job failed');
    await updateDownload(downloadId, { status: 'failed', error: message });
    await safeNotifyFailure('import', downloadId, message);
    throw err;
  }
}
