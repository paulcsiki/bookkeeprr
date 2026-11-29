import type { ReleaseRow, SeriesRow } from '@/server/db/schema';
import { clearReleaseRejection } from '@/server/db/releases';
import { insertDownload, resetDownloadForRetry, type DownloadStatus } from '@/server/db/downloads';
import { getIndexer } from '@/server/db/indexers';
import { suwayomiSetting, isSuwayomiConfigured, toConnection } from '@/server/db/settings/suwayomi';
import { enqueueChapter, getChaptersByIds, getDownloadQueue } from '@/server/integrations/suwayomi';
import { notify } from '@/server/notifications';
import { recordActivity } from '@/server/db/activity-events';
import { logger } from '@/server/logger';
import { formatSuwayomiRef, suwayomiRefFromLink } from '@/server/download-clients/suwayomi';
import { isLinkedForGrab } from '@/server/db/suwayomi-links';
import {
  checkHashDuplicate,
  forcedRowId,
  reusableRowId,
  type GrabOptions,
  type GrabResult,
} from './index';

/** Chapter rows a re-grab may reuse: any terminal row. */
const TERMINAL: ReadonlySet<DownloadStatus> = new Set(['failed', 'superseded']);

/**
 * Grab one Suwayomi chapter release: enqueue it in Suwayomi (unless it is
 * already downloaded or queued there) and track it as a `suwayomi` download.
 */
export async function grabSuwayomiRelease(
  release: ReleaseRow,
  series: SeriesRow,
  opts: GrabOptions = {},
): Promise<GrabResult> {
  const force = opts.force === true;
  const log = logger().child({ component: 'grabber', client: 'suwayomi', releaseId: release.id });
  const cfg = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(cfg)) {
    return {
      ok: false,
      error: { code: 'not-configured', message: 'suwayomi not configured', client: 'suwayomi' },
    };
  }
  const parsed = suwayomiRefFromLink(release.link);
  if (!parsed) {
    return {
      ok: false,
      error: { code: 'malformed-link', message: 'malformed suwayomi release link' },
    };
  }
  // Only the manga the series is currently (and confirmedly) linked to: a
  // release left over from a previous link must never fill the library.
  if (!(await isLinkedForGrab(series, parsed.mangaId))) {
    return {
      ok: false,
      error: {
        code: 'suwayomi-not-linked',
        message: "release is not from the series' confirmed Suwayomi link",
      },
    };
  }
  const ref = formatSuwayomiRef(parsed);
  // A failed/superseded row for this chapter is retried on the same row (the
  // unique index allows only one row per ref, and with a single scanlator the
  // same ref is the only way to retry). Auto-grab's backoff has already decided
  // it is time. A permanently rejected release is never retried.
  let retryRowId = await reusableRowId('suwayomi', ref, release, TERMINAL);
  // "Grab anyway": the release's own terminal row is revived despite a rejection.
  if (retryRowId === null && force) retryRowId = await forcedRowId('suwayomi', ref, release);
  if (retryRowId === null) {
    const dup = await checkHashDuplicate(ref, release.id, 'suwayomi');
    if (dup) return dup;
  }

  const conn = toConnection(cfg);
  try {
    // Enqueue re-downloads an already-downloaded chapter, and enqueueing one that
    // is already queued blocks ~30 s and errors: check both first. A downloaded
    // chapter is tracked as queued and the next poll reports it completed. An
    // ERROR queue item is re-enqueued, which retries it.
    const [chapter] = await getChaptersByIds(conn, [parsed.chapterId]);
    if (!chapter?.isDownloaded) {
      const queued = (await getDownloadQueue(conn)).find((q) => q.chapterId === parsed.chapterId);
      if (!queued || queued.state === 'error') await enqueueChapter(conn, parsed.chapterId);
    }
  } catch (err) {
    const message = (err as Error).message;
    log.warn({ err: message }, 'suwayomi enqueue failed');
    return {
      ok: false,
      error: { code: 'suwayomi-add-failed', message: `suwayomi enqueue failed: ${message}` },
    };
  }

  let downloadId: number;
  if (retryRowId !== null) {
    await resetDownloadForRetry(retryRowId, release.id);
    downloadId = retryRowId;
    log.info({ downloadId, ref }, 'retrying failed suwayomi chapter on its existing row');
  } else {
    try {
      downloadId = await insertDownload({
        releaseId: release.id,
        client: 'suwayomi',
        clientRef: ref,
        status: 'queued',
      });
    } catch (err) {
      // A concurrent grab of the same chapter won the (client, client_ref) unique index.
      const raced = await checkHashDuplicate(ref, release.id, 'suwayomi');
      if (raced) return raced;
      throw err;
    }
  }
  if (force) await clearReleaseRejection(release.id);
  // A retry of a failed chapter is not news: notify only on the first grab.
  if (retryRowId === null) {
    await notifyGrabbed(series, release, log);
  }
  await recordActivity({
    userId: null,
    kind: 'grabbed',
    seriesId: series.id,
    meta: { releaseId: release.id, title: release.title },
  });
  return { ok: true, result: { downloadId, clientRef: ref, qbtHash: ref } };
}

async function notifyGrabbed(
  series: SeriesRow,
  release: ReleaseRow,
  log: ReturnType<typeof logger>,
): Promise<void> {
  try {
    const indexerRow = await getIndexer(release.indexerId);
    await notify({
      kind: 'grab-success',
      series,
      release,
      indexerName: indexerRow?.name ?? 'Suwayomi',
    });
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'grab-success notification failed');
  }
}
