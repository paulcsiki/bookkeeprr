import { z } from 'zod';
import { ContentTypeEnum } from './common';
import { SuwayomiCreateLinkResult, SuwayomiManualLinkBody } from './suwayomi';

// ─────────────────────────────────────────────────────────────────────────────
// Request schemas — single source of truth, used BOTH for runtime validation in
// the route handlers (app/api/series/**) and for the generated OpenAPI spec.
// ─────────────────────────────────────────────────────────────────────────────

export const StatusEnum = z.enum(['releasing', 'finished', 'hiatus', 'cancelled']);
export const MonitoringEnum = z.enum(['none', 'all', 'future', 'missing']);

/**
 * Monitoring accepted when adding a series: the concrete modes plus `auto`,
 * resolved by the server at create from the body's status and totalVolumes
 * (finished or cancelled, or a known total of one or less -> `all`; otherwise
 * `future`) and re-resolved once metadata arrives. Stored and returned
 * monitoring is always concrete.
 */
export const MonitoringCreateEnum = z.enum(['none', 'all', 'future', 'missing', 'auto']);
export const GranularityEnum = z.enum(['volume', 'chapter']);

// ContentTypeEnum lives in ./common (so ./suwayomi can use it without a cycle
// through this module); re-exported here for existing importers.
export { ContentTypeEnum };

/** Optional library-group assignment shared by every create arm. Unknown ids → 422. */
const GroupIdCreateField = z
  .number()
  .int()
  .positive()
  .optional()
  .describe('Library group to file the new series under. 422 when the group does not exist.');

// Manga branch — covers manga (and other non-comic types with the existing flat schema)
export const MangaBody = z.object({
  contentType: z.literal('manga').optional().default('manga'),
  anilistId: z.number().int().nullable().optional(),
  malId: z.number().int().positive().nullish(),
  mangadexId: z.string().nullish(),
  titleEnglish: z.string().nullish(),
  titleRomaji: z.string().nullish(),
  titleNative: z.string().nullish(),
  status: StatusEnum,
  coverUrl: z.string().nullish(),
  description: z.string().nullish(),
  totalVolumes: z.number().int().nullish(),
  totalChapters: z.number().int().nullish(),
  // Optional: web clients pick a root folder; mobile quick-add omits it and the
  // server derives a default (see deriveDefaultRoot).
  rootPath: z.string().min(1).optional(),
  monitoring: MonitoringCreateEnum.optional(),
  granularity: GranularityEnum.optional(),
  qualityProfileId: z.number().int().positive(),
  extraSearchTermsJson: z.string().optional(),
  groupId: GroupIdCreateField,
  suwayomiLink: SuwayomiManualLinkBody.optional().describe(
    'Admin only. Link the new series to this Suwayomi manga in the same request (replaces the automatic proposal). 403 for non-admins, nothing is created.',
  ),
});

// Comic branch — requires comicvineId + titleEnglish; status defaults to 'releasing'
export const ComicBody = z.object({
  contentType: z.literal('comic'),
  comicvineId: z.number().int(),
  publisher: z.string().optional(),
  startYear: z.number().int().optional(),
  titleEnglish: z.string(),
  qualityProfileId: z.number().int().positive(),
  status: StatusEnum.optional().default('releasing'),
  rootPath: z.string().min(1).optional(),
  description: z.string().nullish(),
  coverUrl: z.string().nullish(),
  monitoring: MonitoringCreateEnum.optional(),
  groupId: GroupIdCreateField,
  suwayomiLink: SuwayomiManualLinkBody.optional().describe(
    'Admin only. Link the new series to this Suwayomi manga in the same request (replaces the automatic proposal). 403 for non-admins, nothing is created.',
  ),
});

// Light novel branch — requires titleEnglish + at least one of anilistId /
// novelUpdatesSlug; granularity forced to 'volume'. AniList-anchored novels carry
// an anilistId; NovelUpdates-only novels carry just the slug (Solo Leveling etc.
// that AniList does not catalog as a novel).
export const LightNovelBody = z
  .object({
    contentType: z.literal('light_novel'),
    anilistId: z.number().int().nullable().optional(),
    author: z.string().optional(),
    // Required + non-empty: an NU-only create can't fall back to AniList for the
    // title, so a blank here would persist an untitled series.
    titleEnglish: z.string().min(1),
    titleRomaji: z.string().optional(),
    titleNative: z.string().optional(),
    qualityProfileId: z.number().int().positive(),
    status: StatusEnum.optional().default('releasing'),
    rootPath: z.string().min(1).optional(),
    coverUrl: z.string().optional(),
    description: z.string().optional(),
    totalVolumes: z.number().int().nullable().optional(),
    totalChapters: z.number().int().nullable().optional(),
    monitoring: MonitoringCreateEnum.optional(),
    novelUpdatesSlug: z
      .string()
      .regex(/^[a-z0-9-]+$/, 'novelUpdatesSlug must be a URL slug (lowercase + hyphens)')
      .max(128)
      .optional(),
    groupId: GroupIdCreateField,
  })
  .refine((b) => b.anilistId != null || b.novelUpdatesSlug != null, {
    message: 'light_novel requires anilistId or novelUpdatesSlug',
  });

/** Ebook and audiobook bodies only: join the new title to this collection
 *  (a manual member, like POST /api/book-series/{id}/members). Admin only. */
const BookSeriesIdCreateField = z
  .number()
  .int()
  .positive()
  .optional()
  .describe(
    'Ebook and audiobook only: after creating, the title joins this collection as a manual member (admin only; it leaves any other collection). 404 `book-series-not-found` for an unknown id, 422 `book-series-content-type-mismatch` for a collection of another content type, 400 on other content types.',
  );

// Ebook single book — totalVolumes forced to 1
export const EbookSingleBody = z.object({
  contentType: z.literal('ebook'),
  flow: z.literal('single'),
  olid: z.string(),
  isbn: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  title: z.string(),
  year: z.number().int().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  qualityProfileId: z.number().int().positive(),
  monitoring: MonitoringCreateEnum.optional(),
  groupId: GroupIdCreateField,
  bookSeriesId: BookSeriesIdCreateField,
});

// Ebook book series — user-supplied totalVolumes
export const EbookSeriesBody = z.object({
  contentType: z.literal('ebook'),
  flow: z.literal('series'),
  olid: z.string(),
  isbn: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  title: z.string(),
  year: z.number().int().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  totalVolumes: z.number().int().min(1).max(200),
  qualityProfileId: z.number().int().positive(),
  monitoring: MonitoringCreateEnum.optional(),
  groupId: GroupIdCreateField,
  bookSeriesId: BookSeriesIdCreateField,
});

// Audiobook — single-book flow, totalVolumes forced to 1
export const AudiobookBody = z.object({
  contentType: z.literal('audiobook'),
  // Optional: iTunes/NYT/LibriVox audiobooks with no Audible match are added
  // title-keyed (still grabbed via indexers).
  asin: z.string().optional(),
  title: z.string(),
  author: z.string().nullable().optional(),
  narrator: z.string().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  year: z.number().int().nullable().optional(),
  runtimeMinutes: z.number().int().nullable().optional(),
  qualityProfileId: z.number().int().positive(),
  monitoring: MonitoringCreateEnum.optional(),
  groupId: GroupIdCreateField,
  bookSeriesId: BookSeriesIdCreateField,
});

export const EbookBody = z.discriminatedUnion('flow', [EbookSingleBody, EbookSeriesBody]);

/** POST /api/series request body — per-content-type branches. */
export const SeriesCreateBody = z.union([
  MangaBody,
  ComicBody,
  LightNovelBody,
  EbookBody,
  AudiobookBody,
]);

/** GET /api/series query string. */
export const SeriesListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(['added_at:desc', 'added_at:asc', 'title:asc']).default('added_at:desc'),
  q: z.string().trim().min(1).max(200).optional(),
});

/** DELETE /api/series/{id} query. `deleteFiles=true` also removes the series'
 *  files on disk (folder mode with library-root guards) and its qBittorrent
 *  torrents (with data, best-effort). Default keeps today's DB-only delete. */
export const SeriesDeleteQuery = z.object({
  deleteFiles: z.enum(['true', 'false']).default('false'),
});

/** PATCH /api/series/{id} request body — strict (unknown fields rejected). */
export const SeriesPatchBody = z
  .object({
    titleEnglish: z.string().nullish(),
    titleRomaji: z.string().nullish(),
    titleNative: z.string().nullish(),
    mangadexId: z.string().nullish(),
    status: StatusEnum.optional(),
    coverUrl: z.string().nullish(),
    description: z.string().nullish(),
    totalVolumes: z.number().int().nullish(),
    totalChapters: z.number().int().nullish(),
    rootPath: z.string().min(1).optional(),
    monitoring: MonitoringEnum.optional(),
    granularity: GranularityEnum.optional(),
    ownedThroughChapter: z
      .number()
      .min(0)
      .nullable()
      .optional()
      .describe(
        'Chapter-granularity series: every known chapter numbered at or below this counts as owned (covered by volume files). null clears it.',
      ),
    qualityProfileId: z.number().int().positive().optional(),
    extraSearchTermsJson: z.string().optional(),
    groupId: z
      .number()
      .int()
      .positive()
      .nullable()
      .optional()
      .describe(
        'Move the series into a library group (`null` to ungroup). 422 when the group does not exist.',
      ),
  })
  .strict();

/** GET /api/series/search query string. */
export const SeriesSearchQuery = z.object({
  q: z.string().min(1),
  contentType: ContentTypeEnum.optional().default('manga'),
});

/** POST /api/series/search request body (legacy manga-only search). */
export const SeriesSearchBody = z.object({
  query: z.string().trim().min(1),
});

/** POST /api/series/{id}/manual-grab JSON body. (The endpoint alternatively
 *  accepts a multipart form upload with a `torrent` file field.) */
export const ManualGrabBody = z.object({ magnet: z.string().min(1) });

// ─────────────────────────────────────────────────────────────────────────────
// Response schemas — authored from the handlers' actual NextResponse.json
// payloads. Plain z.object (unknown keys stripped) so additive fields are
// tolerated by the test assertions.
// ─────────────────────────────────────────────────────────────────────────────

/** A `series` table row as serialized to JSON (timestamps become ISO strings).
 *  Transcribed from the `series` table in src/server/db/schema.ts. */
export const SeriesRow = z.object({
  id: z.number().int(),
  contentType: ContentTypeEnum,
  anilistId: z.number().int().nullable(),
  malId: z.number().int().nullable(),
  comicvineId: z.number().int().nullable(),
  publisher: z.string().nullable(),
  startYear: z.number().int().nullable(),
  pageCount: z.number().int().nullable(),
  runtimeMinutes: z.number().int().nullable(),
  author: z.string().nullable(),
  openlibraryId: z.string().nullable(),
  isbn: z.string().nullable(),
  asin: z.string().nullable(),
  narrator: z.string().nullable(),
  mangadexId: z.string().nullable(),
  novelUpdatesSlug: z.string().nullable(),
  novelUpdatesId: z.number().int().nullable(),
  googleBooksVolumeId: z.string().nullable(),
  googleBooksQuery: z.string().nullable(),
  titleEnglish: z.string().nullable(),
  titleRomaji: z.string().nullable(),
  titleNative: z.string().nullable(),
  status: StatusEnum,
  coverUrl: z.string().nullable(),
  description: z.string().nullable(),
  totalVolumes: z.number().int().nullable(),
  totalChapters: z.number().int().nullable(),
  rootPath: z.string(),
  monitoring: MonitoringEnum,
  granularity: GranularityEnum,
  ownedThroughChapter: z
    .number()
    .nullable()
    .describe('Chapters numbered at or below this count as owned (volume files); null when unset.'),
  futureFloor: z
    .number()
    .nullable()
    .describe(
      'Under monitoring "future": units numbered above this are grab targets. Frozen when future takes effect; null until known (no automatic targets) and cleared when leaving future.',
    ),
  addedByUserId: z
    .number()
    .int()
    .nullable()
    .describe(
      'The user who added the series. That user may change, refresh and delete it like an admin; null (older series, or added by a system / API-key caller) means admin only.',
    ),
  monitoringAuto: z
    .boolean()
    .optional()
    .describe(
      'True while the series keeps the `auto` monitoring it was added with: metadata that shows it finished or a single book re-resolves it to `all`. Cleared by any monitoring change.',
    ),
  monitoringAutoDisabledAt: z
    .string()
    .nullable()
    .describe(
      'When "future" monitoring was switched automatically (to "none", or to "all" for a series added with `auto`) because the series finished, was cancelled or turned out to be a single book; null otherwise. Cleared when monitoring is changed by hand.',
    ),
  qualityProfileId: z.number().int(),
  extraSearchTermsJson: z.string(),
  groupId: z.number().int().nullable(),
  addedAt: z.string(),
  updatedAt: z.string(),
});

/** A series row plus its library-group display path — what POST (most arms),
 *  PATCH, and (extended further) the list/detail endpoints emit. */
export const SeriesRowWithGroupPath = SeriesRow.extend({
  groupPath: z.string().describe("Display path ('Engineering / Architecture'), '' when ungrouped."),
});

/** Per-user reading state for a series/volume (src/server/db/reading-progress.ts). */
export const ReadStateEnum = z.enum(['unread', 'reading', 'finished']);

/** Download health for a series (src/server/db/series.ts → SeriesHealth). */
export const SeriesHealthEnum = z.enum(['complete', 'missing', 'downloading', 'error']);

/** One row of GET /api/series — the series table columns plus enrichment. */
export const SeriesListRow = SeriesRowWithGroupPath.extend({
  title: z.string(),
  monitored: z.boolean(),
  volumes: z.number().int(),
  downloaded: z.number().int(),
  downloadedChapters: z
    .number()
    .int()
    .nonnegative()
    .describe(
      'Distinct chapters with a library file of their own (chapter files). `downloaded` counts volumes only.',
    ),
  readState: ReadStateEnum,
  health: SeriesHealthEnum,
  /** Uppercase extension most common among the series' files (ties by bytes); null when no files. */
  primaryFormat: z.string().nullable(),
  /** Total bytes of the series' library files; null when no files. */
  sizeBytes: z.number().int().nonnegative().nullable(),
  newestReleaseAt: z
    .string()
    .datetime()
    .nullable()
    .describe(
      'When the newest grabbed release landed on disk, if within the last 7 days (server time); null otherwise.',
    ),
  newestLabel: z
    .string()
    .nullable()
    .describe(
      "What landed, e.g. 'Vol 14', 'Issue 57', 'Ch 120'; null when nothing is new or the file has no volume/chapter.",
    ),
  lastFileAt: z
    .string()
    .datetime()
    .nullable()
    .describe(
      'When a file for this series last landed on disk (any source); null when it has no files.',
    ),
});

export const SeriesListResponse = z.object({
  rows: z.array(SeriesListRow),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
});

/** POST /api/series 201 body. Manga and comic creates sent with `suwayomiLink`
 *  also carry the link outcome under `suwayomiLink`. Comic/ebook/audiobook/manga branches return the
 *  full series row; the light_novel branch returns just `{ id }` (see
 *  docs/api.md → Quirks). */
export const SeriesCreateResponse = z.union([
  SeriesRowWithGroupPath.extend({
    suwayomiLink: SuwayomiCreateLinkResult.optional(),
    bookSeries: z
      .object({
        id: z.number().int(),
        name: z.string(),
        position: z.number().nullable(),
        linkSource: z.enum(['manual', 'auto']),
        moved: z.array(z.object({ fromBookSeriesId: z.number().int() })),
      })
      .optional()
      .describe(
        'Present when the request sent `bookSeriesId`: the collection the title joined and the collections it left.',
      ),
  }),
  z.object({ id: z.number().int() }),
]);

/** 404/422 body of POST /api/series for a `bookSeriesId` that cannot be joined. */
export const SeriesCreateBookSeriesError = z.object({
  error: z.string(),
  code: z.enum(['book-series-not-found', 'book-series-content-type-mismatch']),
});

/** 409 body of POST /api/series: the error envelope plus, when it can be
 *  identified, the id of the library series the add collided with. */
export const SeriesConflictResponse = z.object({
  error: z.string(),
  detail: z.string().optional(),
  id: z.number().int().optional(),
});

/** One entry of GET /api/series/{id} `volumesList`. */
export const SeriesVolumeListItem = z.object({
  id: z.number().int(),
  number: z.number().int(),
  title: z.string().nullable(),
  status: z
    .enum(['imported', 'downloading', 'unaired', 'wanted'])
    .describe(
      'imported = has a file; downloading = an active grab covers it; unaired = release date in the future; wanted = missing.',
    ),
  downloadPct: z
    .number()
    .int()
    .nullable()
    .describe('0..100 while `status` is downloading and the client reports progress; else null.'),
  publishedAt: z.string().nullable(),
  coverUrl: z.string().nullable(),
  libraryFileId: z.number().int().nullable(),
  libraryFiles: z
    .array(
      z.object({
        id: z.number().int(),
        format: z.string().nullable().describe('Upper-case file extension, e.g. EPUB, CBZ, M4B.'),
        sizeBytes: z.number().int(),
      }),
    )
    .optional()
    .describe(
      'Every file the volume owns (not chapter files), oldest first. `libraryFileId` is the first. A unit with several files (multi-track audiobook parts, EPUB plus PDF) must move them one by one through the re-route route.',
    ),
  read: ReadStateEnum,
});

/** GET /api/series/{id} — series row + summary enrichment + per-volume list. */
// readState omitted — per-volume read state lives in volumesList[n].read
// health omitted — not enriched on the detail endpoint
export const SeriesDetailResponse = SeriesRowWithGroupPath.extend({
  title: z.string(),
  monitored: z.boolean(),
  volumes: z.number().int(),
  downloaded: z.number().int(),
  volumesList: z.array(SeriesVolumeListItem),
  /** True while any background job (metadata/volume hydrate, chapter sync, import) is still running for this series. Clients can poll until false. */
  hydrating: z.boolean(),
  files: z
    .object({
      count: z.number().int(),
      sizeBytes: z.number().int(),
      format: z.string().nullable().describe("Up to two file extensions, e.g. 'CBZ / PDF'."),
    })
    .describe("Summary of the series' library files."),
  currentDir: z
    .string()
    .describe('Where the series files actually live (falls back to rootPath with no files).'),
  suwayomiConfigured: z.boolean().describe('True when a Suwayomi server is configured.'),
  bookSeries: z
    .object({
      id: z.number().int(),
      name: z.string(),
      position: z.number().nullable(),
      linkSource: z.enum(['manual', 'auto']),
    })
    .nullable()
    .optional()
    .describe(
      'The collection this title belongs to (ebook and audiobook only; null when it is in none, absent for other content types).',
    ),
});

/** One entry of GET /api/series/{id}/chapters. */
export const SeriesChapterItem = z.object({
  id: z.number().int(),
  number: z.string().describe("Chapter number as text ('12', '12.5')."),
  numberSort: z.number(),
  title: z.string(),
  released: z.string().nullable().describe('Release day (YYYY-MM-DD, UTC) or null.'),
  volumeNumber: z.number().nullable(),
  present: z
    .boolean()
    .describe(
      'On disk: its own file, a volume file that holds it (an ordinary volume file, or a bundle that lists it), or covered by ownedThroughChapter.',
    ),
  downloading: z.boolean(),
  loose: z.boolean().describe('A chapter file that is not inside a volume file yet.'),
  read: z.boolean().describe('Read flag for the current user.'),
  fileId: z
    .number()
    .int()
    .nullable()
    .describe("Library file to open: the chapter's own file, else the volume file that holds it."),
  libraryFiles: z
    .array(
      z.object({
        id: z.number().int(),
        format: z.string().nullable().describe('Upper-case file extension, e.g. CBZ, PDF.'),
        sizeBytes: z.number().int(),
      }),
    )
    .describe(
      "Every file the chapter owns itself (not the volume file that holds it), oldest first; empty when it has none. Like a volume row's `libraryFiles`, so a chapter file can be re-routed.",
    ),
});

export const SeriesChaptersResponse = z.object({ chapters: z.array(SeriesChapterItem) });

/** One volume or chapter of GET /api/series/{id}/acquisition. */
export const AcquisitionUnit = z.object({
  unitId: z.number().int().describe('Volume or chapter row id, per `kind`.'),
  kind: z.enum(['volume', 'chapter']),
  number: z.number(),
  state: z.enum([
    'owned',
    'importing',
    'downloading',
    'queued',
    'searching',
    'missing',
    'upcoming',
    'unmonitored',
  ]),
  progress: z.number().nullable().describe('Download progress 0-1 when known.'),
  speedBps: z.number().nullable(),
  etaSeconds: z.number().nullable(),
  releaseTitle: z.string().nullable(),
  client: z.enum(['qbittorrent', 'suwayomi', 'rtorrent']).nullable(),
  downloadId: z.number().int().nullable(),
  updatedAt: z.string().nullable().describe('ISO timestamp of the latest download change.'),
});

/** GET /api/series/{id}/acquisition. */
export const SeriesAcquisitionResponse = z.object({
  seriesId: z.number().int(),
  unitTargeting: z
    .enum(['exact', 'series'])
    .describe('`exact` when a grab targets specific units; `series` when it covers the series.'),
  seriesDownloads: z
    .number()
    .int()
    .describe(
      'Live downloads that name no unit (series-wide grabs); 0 when `unitTargeting` is `exact`.',
    ),
  monitoring: z.string().describe('The series monitoring mode (`all`, `future`, `none`, ...).'),
  futureFloor: z
    .number()
    .nullable()
    .describe(
      'Under `future` monitoring, units numbered at or below this are not monitored; null in other modes or until the floor is frozen.',
    ),
  jobs: z.object({ searching: z.boolean(), importing: z.boolean(), hydrating: z.boolean() }),
  units: z.array(AcquisitionUnit),
  counts: z.object({
    owned: z.number().int(),
    total: z.number().int(),
    inFlight: z.number().int(),
  }),
});

/** One release of GET /api/series/{id}/releases — the releases table row
 *  (JSON-serialized) plus ownership + indexer labels. */
export const SeriesReleaseRow = z.object({
  id: z.number().int(),
  seriesId: z.number().int().nullable(),
  indexerId: z.number().int(),
  indexerGuid: z.string(),
  title: z.string(),
  link: z.string(),
  targetKind: z.enum(['volume', 'chapter', 'batch']),
  targetLow: z.number().nullable(),
  targetHigh: z.number().nullable(),
  groupName: z.string().nullable(),
  language: z.string().nullable(),
  sizeBytes: z.number().int(),
  seeders: z.number().int(),
  leechers: z.number().int(),
  publishedAt: z.string(),
  discoveredAt: z.string().nullable(),
  score: z.number().nullable(),
  trusted: z.boolean().nullable(),
  remake: z.boolean().nullable(),
  grabFailedAt: z.string().nullable(),
  grabAttempts: z.number().int(),
  rejectedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  ownership: z.enum(['none', 'in-library', 'downloading']),
  indexerName: z.string().nullable(),
  indexerKind: z.string().nullable(),
  suwayomiStale: z
    .boolean()
    .describe(
      "True for a Suwayomi release that cannot be grabbed: not from the series' current confirmed link, or the series is volume-based with no chapters mapped to volumes; always false for other releases.",
    ),
});

export const SeriesReleasesResponse = z.object({
  releases: z.array(SeriesReleaseRow),
});

/** POST /api/series/{id}/manual-grab 201 body. */
export const ManualGrabResponse = z.object({
  releaseId: z.number().int(),
  downloadId: z.number().int(),
  qbtHash: z.string(),
  status: z.literal('queued'),
});

// Search hit shapes — mirror each provider's mapped hit row.

/** AniList-mapped hit (manga + light_novel; src/server/integrations/anilist/schemas.ts). */
export const MangaSearchHit = z.object({
  anilistId: z.number().int(),
  titleEnglish: z.string().nullable(),
  titleRomaji: z.string().nullable(),
  titleNative: z.string().nullable(),
  coverUrl: z.string().nullable(),
  status: StatusEnum,
  format: z.string().nullable(),
  startYear: z.number().int().nullable(),
  author: z.string().nullable().optional(),
});

/** ComicVine volume hit (src/server/integrations/comicvine/schemas.ts). */
export const ComicSearchHit = z.object({
  comicvineId: z.number().int(),
  name: z.string(),
  publisher: z.string().nullable(),
  startYear: z.number().int().nullable(),
  issueCount: z.number().int().nullable(),
  coverUrl: z.string().nullable(),
  description: z.string().nullable(),
});

/** OpenLibrary hit (src/server/integrations/openlibrary/client.ts). */
export const EbookSearchHit = z.object({
  olid: z.string(),
  title: z.string(),
  author: z.string().nullable(),
  firstPublishYear: z.number().int().nullable(),
  isbn: z.string().nullable(),
  coverUrl: z.string().nullable(),
});

/** iTunes audiobook hit (src/server/integrations/itunes/client.ts), mapped to
 *  the search shape. `asin` is null — iTunes carries no Amazon ASIN (the create
 *  flow's asin is optional and audiobook_hydrate re-searches iTunes by title);
 *  narrator/runtimeMinutes are null for the same reason. */
export const AudiobookSearchHit = z.object({
  asin: z.string().nullable(),
  title: z.string(),
  author: z.string().nullable(),
  narrator: z.string().nullable(),
  releaseYear: z.number().int().nullable(),
  coverUrl: z.string().nullable(),
  runtimeMinutes: z.number().int().nullable(),
});

/** GET /api/series/search 200 — shape branches on contentType. Manga uses
 *  `hits`; the other four use `results` (docs/api.md → Quirks). */
export const SeriesSearchResponse = z.union([
  z.object({ contentType: z.literal('manga'), hits: z.array(MangaSearchHit) }),
  z.object({ contentType: z.literal('comic'), results: z.array(ComicSearchHit) }),
  z.object({ contentType: z.literal('light_novel'), results: z.array(MangaSearchHit) }),
  z.object({ contentType: z.literal('ebook'), results: z.array(EbookSearchHit) }),
  z.object({ contentType: z.literal('audiobook'), results: z.array(AudiobookSearchHit) }),
]);

/** POST /api/series/search 200 — manga hits only, no contentType discriminator. */
export const SeriesSearchPostResponse = z.object({
  hits: z.array(MangaSearchHit),
});
