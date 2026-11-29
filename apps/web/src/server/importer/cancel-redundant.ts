import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { ownedChapterNumbers } from '@/server/db/chapter-ownership';
import { chapters, libraryFiles, volumes } from '@/server/db/schema';
import type { ReleaseRow, SeriesRow } from '@/server/db/schema';
import { getSeries } from '@/server/db/series';
import { listActiveDownloadsForSeries, updateDownload } from '@/server/db/downloads';
import { rangeCovers } from '@/server/auto-grab/decide';
import { getDownloadClient } from '@/server/download-clients';
import type { DownloadClientKind } from '@/server/db/downloads';
import { recordAuditEvent } from '@/server/audit/record';
import { logger } from '@/server/logger';

// Statuses for siblings we may still cancel. `importing` is excluded — it's
// mid-import and must never be yanked; `imported`/`failed`/`superseded` are
// terminal.
const CANCELABLE: ('queued' | 'downloading' | 'completed')[] = [
  'queued',
  'downloading',
  'completed',
];

/**
 * Returns the integer targets a release would cover, or `null` when the range
 * is indeterminate. Conservative: a null/unknown bound yields `null` so the
 * caller spares the download rather than guessing.
 */
function releaseTargets(release: ReleaseRow): number[] | null {
  if (release.targetLow === null || release.targetHigh === null) return null;
  const low = Math.ceil(release.targetLow);
  const high = Math.floor(release.targetHigh);
  if (high < low) return null;
  const out: number[] = [];
  for (let n = low; n <= high; n++) out.push(n);
  return out;
}

/**
 * Cancel + delete still-active sibling downloads for `seriesId` whose release
 * covers only already-owned targets (the owned set includes whatever the
 * just-imported download added). Batches still covering an unowned target are
 * spared. Best-effort: never throws; on any per-download error we log and move
 * on. Returns the count actually superseded.
 *
 * Redundancy rule (CONSERVATIVE): a sibling is redundant iff every target its
 * release would cover is already owned — i.e. its *unowned-cover set is empty*.
 * When the targets are null/unknown or the range is indeterminate we treat the
 * release as NOT redundant and spare it. We never cancel on doubt.
 */
export async function cancelRedundantSiblingDownloads(
  importedDownloadId: number,
  seriesId: number,
): Promise<{ superseded: number }> {
  const log = logger().child({ component: 'cancel-redundant', seriesId });
  let superseded = 0;
  try {
    const series = await getSeries(seriesId);
    if (!series) return { superseded: 0 };

    const owned = await loadOwnedSets(series);

    const rows = await listActiveDownloadsForSeries(seriesId, CANCELABLE);
    // Per-client "is it configured" cache so each client is checked once.
    const ready = new Map<DownloadClientKind, boolean>();

    for (const { download, release } of rows) {
      if (download.id === importedDownloadId) continue;

      const targets = releaseTargets(release);
      // Indeterminate range → spare (never cancel on doubt).
      if (targets === null || targets.length === 0) continue;

      // The targets this release covers that are NOT yet owned. A `rangeCovers`
      // re-check guards against any off-by-one between the enumerated integers
      // and the stored low/high.
      // In a volume series a chapter release's numbers are chapter numbers:
      // compare them with owned chapters, never with owned volume numbers.
      const ownedSet =
        series.granularity === 'volume' && release.targetKind === 'chapter'
          ? owned.chapters
          : owned.targets;
      const unownedCover = targets.filter((t) => !ownedSet.has(t) && rangeCovers(release, t));
      if (unownedCover.length > 0) continue; // still useful → spare

      // Redundant: covers only already-owned targets.
      // Remove from the owning client (best-effort); an unconfigured or
      // unavailable client leaves the row superseded without a remote remove.
      try {
        const client = getDownloadClient(download.client);
        let isReady = ready.get(download.client);
        if (isReady === undefined) {
          isReady = await client.isConfigured();
          ready.set(download.client, isReady);
        }
        if (isReady) await client.remove(download.clientRef, { deleteFiles: true });
      } catch (err) {
        log.warn(
          {
            err: (err as Error).message,
            downloadId: download.id,
            client: download.client,
            clientRef: download.clientRef,
          },
          'redundant download remove failed; continuing',
        );
      }

      await updateDownload(download.id, { status: 'superseded' });
      superseded += 1;
      log.info(
        {
          supersededDownloadId: download.id,
          byDownloadId: importedDownloadId,
          releaseId: release.id,
          client: download.client,
          clientRef: download.clientRef,
        },
        'cancelled redundant download',
      );
      await recordAuditEvent({
        actor: { kind: 'system' },
        action: 'download.superseded',
        target: { kind: 'download', id: String(download.id) },
        metadata: { seriesId, byDownloadId: importedDownloadId, releaseId: release.id },
      });
    }
  } catch (err) {
    log.warn({ err: (err as Error).message, importedDownloadId }, 'cancel-redundant sweep failed');
  }
  return { superseded };
}

/**
 * Owned sets reflecting current library_files (including the just-imported
 * targets). `targets` is per series granularity: volume numbers (volume
 * series) or chapter numberSorts (chapter series). `chapters` is only used
 * for chapter releases in a volume series: chapters with a chapter file plus
 * every chapter mapped to a volume that has a volume file.
 */
async function loadOwnedSets(
  series: SeriesRow,
): Promise<{ targets: Set<number>; chapters: Set<number> }> {
  if (series.granularity !== 'volume') {
    return { targets: await ownedChapterNumbers(series), chapters: new Set() };
  }
  const db = getDb();
  const volRows = await db
    .select({ id: volumes.id, number: volumes.number })
    .from(libraryFiles)
    .innerJoin(volumes, eq(libraryFiles.volumeId, volumes.id))
    .where(eq(libraryFiles.seriesId, series.id));
  const targets = new Set(volRows.map((r) => r.number));
  const chaptersOwned = await ownedChapterNumbers({ id: series.id, ownedThroughChapter: null });
  const ownedVolumeIds = [...new Set(volRows.map((r) => r.id))];
  if (ownedVolumeIds.length > 0) {
    const mapped = await db
      .select({ numberSort: chapters.numberSort })
      .from(chapters)
      .where(and(eq(chapters.seriesId, series.id), inArray(chapters.volumeId, ownedVolumeIds)));
    for (const c of mapped) chaptersOwned.add(c.numberSort);
  }
  return { targets, chapters: chaptersOwned };
}
