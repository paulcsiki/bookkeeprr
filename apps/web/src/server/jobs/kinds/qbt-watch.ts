import { z } from 'zod';
import {
  listPendingDownloads,
  updateDownload,
  type DownloadClientKind,
  type DownloadStatus,
} from '@/server/db/downloads';
import type { DownloadRow } from '@/server/db/schema';
import { enqueueJob, hasPendingImportFor } from '@/server/db/jobs';
import { logger } from '@/server/logger';
import { getDownloadClient, type ClientStatus } from '@/server/download-clients';
import { runUntilIdle } from '@/server/jobs/runner';
import { importDescriptor } from './import';
import type { JobKindDescriptor } from '../types';
import { DEFAULT_RETRY_POLICY, DEFAULT_TIMEOUT_MS } from '../types';
import { runOutsideAgent } from '@/server/mcp/agent-context';
import { autoGrabSetting } from '@/server/db/settings/auto-grab';
import { recordReleaseStall } from '@/server/db/releases';
import { isTorrentKind } from '@/server/db/settings/torrent-client';

/**
 * Kick the just-enqueued import job(s) immediately instead of waiting for the
 * per-minute worker tick, so a completed download imports within ~1s.
 * Fire-and-forget (not awaited). Safe alongside the worker: `claimNextJob` is
 * an atomic immediate transaction and the import handler is idempotent, so
 * neither can double-process. Skipped under Vitest to keep the job's enqueue
 * assertions deterministic; the worker tick remains the fallback.
 */
function kickImport(): void {
  if (process.env.VITEST) return;
  void runOutsideAgent(() => runUntilIdle(importDescriptor).catch(() => {}));
}

const Payload = z.object({}).passthrough();

type Result = {
  skipped?: 'not-configured' | 'no-active-downloads';
  /** Pending downloads the clients reported as present (not 'missing'). */
  torrentsSeen: number;
  statusesChanged: number;
  importsEnqueued: number;
  errors: { client: DownloadClientKind; message: string }[];
};

/** Per-client watch tuning. */
export type WatchPolicy = {
  /** A downloading item with no progress for this long is failed + removed. */
  stallMs: number;
  /** Error recorded when the client no longer knows the item (after grace). */
  missingError?: string;
};

// Grace before a pending download the client no longer reports is marked
// failed - covers the window where the client hasn't yet registered a fresh add.
const MISSING_GRACE_MS = 10 * 60 * 1000;

const DEFAULT_STALL_MS = 5 * 60 * 1000;

const POLICIES: Partial<Record<DownloadClientKind, WatchPolicy>> = {
  suwayomi: { stallMs: 15 * 60 * 1000, missingError: 'chapter missing from suwayomi queue' },
};

/** Torrent clients use the admin's "Stalled download timeout" setting. */
async function policyFor(kind: DownloadClientKind): Promise<WatchPolicy> {
  if (isTorrentKind(kind)) {
    const { stallTimeoutMinutes } = await autoGrabSetting.get();
    return {
      stallMs: stallTimeoutMinutes * 60 * 1000,
      missingError: `torrent missing from ${kind}`,
    };
  }
  return POLICIES[kind] ?? { stallMs: DEFAULT_STALL_MS };
}

/**
 * Apply one client-reported status to its download row. Shared by every
 * download client so transitions, stall detection, missing-grace and import
 * enqueueing behave identically regardless of where the bytes come from.
 */
export async function applyClientStatus(
  d: DownloadRow,
  s: ClientStatus,
  policy: WatchPolicy,
): Promise<'changed' | 'unchanged' | 'import-enqueued'> {
  const log = logger().child({ component: 'qbt_watch', client: d.client });

  if (s.status === 'missing') {
    // Too new: give the client time to register a fresh add.
    if (d.addedAt.getTime() > Date.now() - MISSING_GRACE_MS) return 'unchanged';
    await updateDownload(d.id, {
      status: 'failed',
      error: policy.missingError ?? `download missing from ${d.client}`,
    });
    return 'changed';
  }

  const newStatus: DownloadStatus = s.status;

  // Stall detection: only applies to downloads we track as `downloading` that
  // the client also reports as downloading (not completed/failed). Progress is
  // measured in bytes when the client reports them, else fractional progress.
  if (d.status === 'downloading' && newStatus === 'downloading') {
    // Paused by the user, or held by the client (queued behind its active
    // limit, rechecking, moving): zero speed and no progress are expected,
    // never a stall. Keep restarting the stall clock so the transfer gets a
    // full window instead of being failed (and its files deleted).
    if (s.paused || s.waiting) {
      await updateDownload(d.id, { lastProgressAt: new Date() });
      return 'unchanged';
    }
    const useBytes = s.bytesDownloaded !== undefined;
    const current = useBytes ? (s.bytesDownloaded ?? 0) : (s.progress ?? 0);
    const stored = useBytes ? (d.bytesDownloaded ?? 0) : (d.progress ?? 0);
    if (current > stored) {
      await updateDownload(
        d.id,
        useBytes
          ? {
              bytesDownloaded: current,
              // Torrent progress covers only the selected files, so it reaches
              // 1 when some are deselected; bytes / release size never would.
              ...(s.progress !== undefined ? { progress: s.progress } : {}),
              lastProgressAt: new Date(),
            }
          : { progress: current, lastProgressAt: new Date() },
      );
      return 'unchanged';
    }
    const speed = s.speed ?? 0;
    const lastProgressAt = d.lastProgressAt ?? d.addedAt;
    const stalledMs = Date.now() - lastProgressAt.getTime();
    if (speed === 0 && stalledMs >= policy.stallMs) {
      const minutes = Math.round(policy.stallMs / 60_000);
      log.warn(
        { downloadId: d.id, clientRef: d.clientRef, stalledMs },
        'download stalled - marking failed and removing from client',
      );
      await updateDownload(d.id, { status: 'failed', error: `stalled-${minutes}m` });
      // A torrent's second stall rejects its release (never grabbed again).
      const stalls = isTorrentKind(d.client) ? await recordReleaseStall(d.releaseId) : 0;
      try {
        // The first stall keeps the data: a stall is often a seeder being away,
        // and a re-add of the same release can resume it. The stall that
        // rejects the release removes it, since nothing will pick it up again.
        await getDownloadClient(d.client).remove(d.clientRef, { deleteFiles: stalls >= 2 });
      } catch (err) {
        log.warn(
          { err: (err as Error).message, downloadId: d.id, clientRef: d.clientRef },
          'stalled download remove failed; download still marked failed',
        );
      }
      return 'changed';
    }
    return 'unchanged';
  }

  if (newStatus === d.status) {
    // A completed download whose import found the client's files not ready yet
    // (marked `not-ready:` by the import job): retry the import each tick.
    if (newStatus === 'completed' && d.error?.startsWith('not-ready:')) {
      if (await hasPendingImportFor(d.id)) return 'unchanged';
      await enqueueJob('import', { downloadId: d.id });
      return 'import-enqueued';
    }
    return 'unchanged';
  }

  // Fractional-progress clients (no byte counts): entering `downloading` records
  // the progress and restarts the stall clock, so time spent waiting in the
  // client's queue never counts as a stall. Byte-tracked clients keep their
  // stall clock (unless the client reports the item paused or held in its
  // queue) but still record the progress they report, for display.
  const fractional =
    (s.bytesDownloaded === undefined || s.paused || s.waiting) && newStatus === 'downloading'
      ? { progress: s.progress ?? 0, lastProgressAt: new Date() }
      : newStatus === 'downloading' && s.progress !== undefined
        ? { progress: s.progress }
        : {};
  await updateDownload(d.id, {
    status: newStatus,
    ...fractional,
    completedAt: newStatus === 'completed' ? new Date() : d.completedAt,
    ...(newStatus === 'failed' ? { error: s.error ?? `${d.client}-failed` } : {}),
  });
  if (newStatus === 'completed' && d.status !== 'completed' && d.status !== 'imported') {
    // Dedup: a download whose client state flaps across restarts can hit the
    // completed-transition repeatedly. Skip enqueueing a second import if one
    // is already pending/running for this download - otherwise the duplicate
    // jobs spam notifications and run against an already-cleaned payload
    // (404). The status-transition guard above is the first line of defence;
    // this covers the case where the row hasn't yet flipped to 'imported' but
    // an import is already in flight.
    if (await hasPendingImportFor(d.id)) {
      log.info({ downloadId: d.id }, 'import already pending/running; skip enqueue');
    } else {
      await enqueueJob('import', { downloadId: d.id });
      return 'import-enqueued';
    }
  }
  return 'changed';
}

/**
 * Watch every pending download, grouped by download client. The job kind keeps
 * its historical `qbt_watch` name (scheduler, jobs API and OpenAPI enum).
 */
export const qbtWatchDescriptor: JobKindDescriptor<Record<string, unknown>, Result> = {
  kind: 'qbt_watch',
  retryPolicy: DEFAULT_RETRY_POLICY,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  handler: async (rawPayload) => {
    const log = logger().child({ component: 'qbt_watch' });
    Payload.parse(rawPayload);
    const errors: Result['errors'] = [];
    let torrentsSeen = 0;
    let statusesChanged = 0;
    let importsEnqueued = 0;

    const pending = await listPendingDownloads();
    if (pending.length === 0) {
      return {
        skipped: 'no-active-downloads',
        torrentsSeen: 0,
        statusesChanged: 0,
        importsEnqueued: 0,
        errors: [],
      };
    }

    const byClient = new Map<DownloadClientKind, DownloadRow[]>();
    for (const d of pending) {
      const arr = byClient.get(d.client) ?? [];
      arr.push(d);
      byClient.set(d.client, arr);
    }

    let anyConfigured = false;
    for (const [kind, rows] of byClient) {
      // One client failing (unreachable, auth expired, not registered) must
      // not stop the others; its rows keep their current status this tick.
      let statuses: ClientStatus[];
      try {
        const client = getDownloadClient(kind);
        if (!(await client.isConfigured())) continue;
        anyConfigured = true;
        statuses = await client.poll(rows);
      } catch (err) {
        const message = (err as Error).message;
        log.warn({ err: message, client: kind }, 'download client poll failed');
        errors.push({ client: kind, message });
        continue;
      }

      const policy = await policyFor(kind);
      const byRef = new Map(statuses.map((s) => [s.ref, s]));
      for (const d of rows) {
        const s = byRef.get(d.clientRef);
        if (!s) continue;
        if (s.status !== 'missing') torrentsSeen++;
        const outcome = await applyClientStatus(d, s, policy);
        if (outcome !== 'unchanged') statusesChanged++;
        if (outcome === 'import-enqueued') importsEnqueued++;
      }
    }

    if (!anyConfigured && errors.length === 0) {
      return {
        skipped: 'not-configured',
        torrentsSeen: 0,
        statusesChanged: 0,
        importsEnqueued: 0,
        errors: [],
      };
    }

    // Run any newly-enqueued imports right away (fire-and-forget); the
    // per-minute worker tick remains the fallback.
    if (importsEnqueued > 0) kickImport();

    return { torrentsSeen, statusesChanged, importsEnqueued, errors };
  },
};
