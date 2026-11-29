import { z } from 'zod';
export { MessageResponse } from './common';
import { ContentTypeEnum } from './series';

// ─────────────────────────────────────────────────────────────────────────────
// Downloads family - response schemas authored from the handlers' actual
// NextResponse.json payloads, plus the retry-failed request body.
// ─────────────────────────────────────────────────────────────────────────────

/** `downloads.status` column enum (src/server/db/schema.ts). */
export const DownloadStatusEnum = z.enum([
  'queued',
  'downloading',
  'completed',
  'importing',
  'imported',
  'failed',
  'superseded',
]);

/** Which download client owns a row. */
export const DownloadClientEnum = z.enum(['qbittorrent', 'rtorrent', 'suwayomi']);

/** Classified failure reason of a failed download (`failureKind` in @bookkeeprr/logic). */
export const FailureKindEnum = z.enum([
  'stalled',
  'health_rejected',
  'missing',
  'client_failed',
  'other',
]);

/** One row of GET /api/downloads — the downloads row plus live torrent-client
 *  transfer stats (null when the torrent is not active or the client is
 *  unconfigured/unreachable) and the joined release + series. */
export const DownloadRow = z.object({
  id: z.number().int(),
  client: DownloadClientEnum,
  clientRef: z
    .string()
    .describe('Client-side identifier: the torrent hash, or `mangaId:chapterId` for Suwayomi.'),
  qbtHash: z
    .string()
    .describe('Deprecated alias of `clientRef`, populated for every row.')
    .meta({ deprecated: true }),
  status: DownloadStatusEnum,
  addedAt: z.string(),
  completedAt: z.string().nullable(),
  importedAt: z.string().nullable(),
  error: z.string().nullable(),
  errorKind: FailureKindEnum.nullable().describe(
    'Classified failure reason; null unless `status` is `failed`.',
  ),
  // Fraction 0..1. Torrent rows: live stat from the active client, else the
  // progress the watcher last stored (null when none). Suwayomi: the persisted
  // progress.
  progress: z.number().nullable(),
  downloadSpeed: z.number().nullable(),
  eta: z.number().nullable(),
  seeds: z.number().int().nullable(),
  sizeBytes: z.number().int().nullable(),
  paused: z
    .boolean()
    .describe(
      'True when the torrent is paused/stopped in the torrent client (live state; false when ' +
        'not active, for Suwayomi rows, or when the client is unreachable). The row ' +
        'keeps status `downloading`; show it as Paused with a Resume action.',
    ),
  suwayomiSourceName: z
    .string()
    .nullable()
    .describe("Source name of the series' Suwayomi link; null for qBittorrent rows or no link."),
  // Null when the release row was deleted out from under the download.
  release: z
    .object({
      id: z.number().int(),
      title: z.string(),
      indexerGuid: z.string(),
      // Manual grabs / qbt-adopted torrents live under the singleton "Manual"
      // sentinel indexer (kind 'manual').
      indexerName: z.string().nullable(),
      indexerKind: z.string().nullable(),
    })
    .nullable(),
  // Null when the release is orphaned (its series was deleted).
  series: z
    .object({
      id: z.number().int(),
      title: z.string(),
      // External CDN covers are rewritten through the caching /api/img proxy.
      coverUrl: z.string().nullable(),
      // Content type is included so clients can pick a matching placeholder colour
      // when the cover is absent.
      contentType: ContentTypeEnum,
    })
    .nullable(),
});

/** Reachability of a download client as seen while building the list. */
export const DownloadClientStatus = z.object({
  client: z
    .string()
    .nullable()
    .describe('The active torrent client kind (e.g. `qbittorrent`), or null when none is set up.'),
  state: z
    .enum(['ok', 'unreachable', 'not-configured', 'idle'])
    .describe(
      '`ok` = asked for live stats and it answered; `unreachable` = the call failed; ' +
        '`not-configured` = no client set up; `idle` = no active rows, so it was not asked.',
    ),
  error: z.string().nullable().describe('The failure message when `unreachable`, else null.'),
});

/** GET /api/downloads 200 — capped at the 200 most-recent rows. */
export const DownloadsListResponse = z.object({
  downloads: z.array(DownloadRow),
  clients: z.object({ torrent: DownloadClientStatus }),
});

/** GET /api/downloads query. */
export const DownloadsListQuery = z.object({
  seriesId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Only this series' downloads. Filtered before the 200-row cap, so older rows of a busy library still show.",
    ),
});

/** DELETE /api/downloads/{hash} query. */
export const DownloadDeleteQuery = z.object({
  deleteFiles: z
    .enum(['true', 'false'])
    .default('true')
    .describe(
      '`false` stops tracking the download but leaves the torrent and its files in the client.',
    ),
});

/** GET /api/downloads/counts 200 - cheap counts for the Activity nav badge. */
export const DownloadsCountsResponse = z.object({
  active: z.number().int().describe('Rows queued, downloading or importing.'),
  failed: z.number().int().describe('Rows with status `failed`.'),
  failedRecent: z
    .number()
    .int()
    .describe('Failed rows whose completion (else added) time is within the last 24 hours.'),
});

/** Bare success acknowledgement for the qBittorrent control endpoints. */
export const OkResponse = z.object({ ok: z.literal(true) });

/** DELETE /api/downloads/history 200 — `deleted` = number of rows cleared. */
export const HistoryClearResponse = z.object({
  ok: z.literal(true),
  deleted: z.number().int(),
});

/** 409 body of pause/resume on a Suwayomi download (it cannot be paused). */
export const NotSupportedResponse = z.object({
  error: z.string(),
  code: z.literal('not-supported'),
});

/** POST /api/downloads/{hash}/retry 200. */
export const DownloadRetryResponse = z.object({
  queued: z
    .boolean()
    .describe(
      'A release search is queued for the series (false when the release has no series or the series is unmonitored).',
    ),
  rejected: z
    .boolean()
    .describe('The failed release was rejected so the search will not grab it again.'),
});

/** POST /api/downloads/retry-failed request body. */
export const DownloadsRetryFailedBody = z.object({
  kind: FailureKindEnum.optional().describe('Only retry failed rows of this kind; omit for all.'),
});

/** POST /api/downloads/retry-failed 200. */
export const DownloadsRetryFailedResponse = z.object({
  retried: z.number().int().describe('Failed rows that were retried (now `superseded`).'),
  searches: z.number().int().describe('Distinct monitored series a release search was queued for.'),
});
