import { z } from 'zod';

// The app uses short content-type names internally, but the API returns the
// web's vocabulary (light_novel / audiobook). Map inbound at parse time so the
// rest of the app keeps using the short forms.
export const ContentType = z.preprocess(
  (v) => (v === 'light_novel' ? 'novel' : v === 'audiobook' ? 'audio' : v),
  z.enum(['manga', 'comic', 'novel', 'ebook', 'audio']),
);
export type ContentType = z.infer<typeof ContentType>;

// Per-series reading progress, surfaced on each list row. Optional/nullable so
// older servers (and fixtures predating these fields) still parse.
export const ReadState = z.enum(['unread', 'reading', 'finished']);
export type ReadState = z.infer<typeof ReadState>;

// Per-series fulfilment health, surfaced on each list row.
export const SeriesHealth = z.enum(['complete', 'missing', 'downloading', 'error']);
export type SeriesHealth = z.infer<typeof SeriesHealth>;

export const SeriesSummary = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  contentType: ContentType,
  coverUrl: z.string().url().nullable(),
  monitored: z.boolean(),
  volumes: z.number().int().nonnegative(),
  downloaded: z.number().int().nonnegative(),
  // Distinct chapters with a file of their own (manga / comics grabbed chapter
  // by chapter); `downloaded` counts volumes only. Optional for older servers.
  downloadedChapters: z.number().int().nonnegative().nullable().optional(),
  readState: ReadState.nullable().optional(),
  health: SeriesHealth.nullable().optional(),
  primaryFormat: z.string().nullable().optional(),
  // Publication metadata for the card meta line and status dot. All optional
  // so older servers still parse; `status` stays a free string so a new server
  // value can never fail the row.
  status: z.string().nullable().optional(),
  granularity: z.enum(['volume', 'chapter']).nullable().optional().catch(null),
  totalVolumes: z.number().nonnegative().nullable().optional(),
  totalChapters: z.number().nonnegative().nullable().optional(),
  ownedThroughChapter: z.number().nonnegative().nullable().optional(),
  sizeBytes: z.number().int().nonnegative().nullable().optional(),
  // "New this week" marker: set only when a grabbed release landed on disk in
  // the last 7 days (server time). Label like "Vol 14"; null for single files.
  // Optional + catch so older servers and odd values never fail the row.
  newestReleaseAt: z.string().nullable().optional().catch(null),
  newestLabel: z.string().nullable().optional().catch(null),
  // When a file last landed on disk (any source), for "Recently updated".
  lastFileAt: z.string().nullable().optional().catch(null),
  groupId: z.number().int().positive().nullable().catch(null),
  groupPath: z.string().catch(''),
});
export type SeriesSummary = z.infer<typeof SeriesSummary>;

export const Volume = z.object({
  id: z.number().int().positive(),
  number: z.union([z.number(), z.string()]),
  title: z.string().nullable(),
  status: z.enum(['unaired', 'wanted', 'downloading', 'downloaded', 'imported', 'failed']),
  publishedAt: z.string().nullable(),
  // Per-volume cover. May be a root-relative /api/img proxy path (resolve
  // against the server URL before loading). Optional for backward compat with
  // servers that predate per-volume covers.
  coverUrl: z.string().nullable().optional(),
  // First library file backing this volume, when owned. Lets the client open a
  // "Read now" reader for the volume (paged readers key off the file id).
  libraryFileId: z.number().int().positive().nullable().optional(),
  // Every volume-level file (not chapter files), oldest first, so a unit with
  // several files (multi-track audiobook parts, EPUB plus PDF) can be moved
  // whole. Optional for servers that predate it (read as `?? []`).
  libraryFiles: z
    .array(
      z.object({
        id: z.number().int().positive(),
        format: z.string().nullable(),
        sizeBytes: z.number().nonnegative(),
      }),
    )
    .optional(),
  // Per-user read state for this volume. Optional + defaulted for backward compat
  // with servers that predate per-volume read tracking.
  read: z.enum(['unread', 'reading', 'finished']).optional().default('unread'),
  // 0..100 while `status` is downloading and progress is known. Optional for
  // servers that predate it.
  downloadPct: z.number().nullable().optional(),
});
export type Volume = z.infer<typeof Volume>;

export const SeriesDetail = SeriesSummary.extend({
  description: z.string().nullable(),
  author: z.string().nullable(),
  startYear: z.number().int().nullable(),
  volumesList: z.array(Volume),
  // Optional for back-compat with servers predating this field. True while any
  // background job (metadata/volume hydrate, chapter sync, import) is still
  // running for this series — clients poll until false.
  hydrating: z.boolean().optional().default(false),
  // Raw series columns the detail screen reads. All optional so older servers
  // and lean fixtures still parse.
  titleNative: z.string().nullable().optional(),
  rootPath: z.string().optional(),
  monitoring: z.enum(['none', 'all', 'future', 'missing']).optional().catch(undefined),
  qualityProfileId: z.number().int().optional(),
  extraSearchTermsJson: z.string().optional(),
  narrator: z.string().nullable().optional(),
  runtimeMinutes: z.number().nullable().optional(),
  pageCount: z.number().nullable().optional(),
  isbn: z.string().nullable().optional(),
  asin: z.string().nullable().optional(),
  anilistId: z.number().nullable().optional(),
  comicvineId: z.number().nullable().optional(),
  mangadexId: z.string().nullable().optional(),
  novelUpdatesSlug: z.string().nullable().optional(),
  publisher: z.string().nullable().optional(),
  addedAt: z.union([z.string(), z.number()]).nullable().optional(),
  files: z
    .object({
      count: z.number().int().nonnegative(),
      sizeBytes: z.number().nonnegative(),
      format: z.string().nullable(),
    })
    .optional(),
  currentDir: z.string().optional(),
  suwayomiConfigured: z.boolean().optional(),
  // Collection membership (ebook/audiobook only; absent for other types and on
  // older servers, where the client falls back to useBookSeriesMemberMap).
  bookSeries: z
    .object({
      id: z.number().int().positive(),
      name: z.string(),
      position: z.number().nullable(),
      linkSource: z.string(),
    })
    .nullable()
    .optional(),
});
export type SeriesDetail = z.infer<typeof SeriesDetail>;

export const SeriesListResponse = z.object({
  rows: z.array(SeriesSummary),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
});
export type SeriesListResponse = z.infer<typeof SeriesListResponse>;

// GET /api/series/:id/chapters
export const SeriesChapter = z.object({
  id: z.number().int().positive(),
  number: z.string(),
  numberSort: z.number(),
  title: z.string(),
  released: z.string().nullable(),
  volumeNumber: z.number().nullable(),
  present: z.boolean(),
  downloading: z.boolean(),
  loose: z.boolean(),
  read: z.boolean(),
  fileId: z.number().int().positive().nullable(),
  // Every file the chapter owns itself (not the volume file holding it),
  // oldest first; empty when it has none. Absent on older servers, where the
  // client falls back to `fileId`.
  libraryFiles: z
    .array(
      z.object({
        id: z.number().int().positive(),
        format: z.string().nullable(),
        sizeBytes: z.number().nonnegative(),
      }),
    )
    .optional(),
});
export type SeriesChapter = z.infer<typeof SeriesChapter>;
export const SeriesChaptersResponse = z.object({ chapters: z.array(SeriesChapter) });

// GET /api/series/:id/releases - the stored releases (automatic searches + any
// earlier interactive search), annotated with ownership.
export const StoredRelease = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  targetKind: z.enum(['volume', 'chapter', 'batch']),
  targetLow: z.number().nullable(),
  targetHigh: z.number().nullable(),
  sizeBytes: z.number().nonnegative(),
  seeders: z.number(),
  publishedAt: z.string(),
  score: z.number().nullable(),
  rejectedAt: z.string().nullable().optional(),
  rejectionReason: z.string().nullable(),
  ownership: z.enum(['none', 'in-library', 'downloading']),
  indexerName: z.string().nullable(),
  indexerKind: z.string().nullable().optional(),
  suwayomiStale: z.boolean().optional().default(false),
});
export type StoredRelease = z.infer<typeof StoredRelease>;
export const StoredReleasesResponse = z.object({ releases: z.array(StoredRelease) });

// GET /api/series/:id/rename
export const RenamePlan = z.object({
  seriesId: z.number(),
  folder: z.object({ current: z.string(), proposed: z.string(), changed: z.boolean() }),
  files: z.array(
    z.object({
      libraryFileId: z.number(),
      currentPath: z.string(),
      proposedPath: z.string(),
    }),
  ),
});
export type RenamePlan = z.infer<typeof RenamePlan>;
export const RenameResult = z.object({
  renamed: z.number(),
  errors: z.array(z.object({ libraryFileId: z.number(), message: z.string() })),
});

// GET /api/series/:id/toc
export const SeriesToc = z.object({
  fileId: z.number().nullable(),
  entries: z.array(z.object({ title: z.string(), loc: z.string() })),
});
export type SeriesToc = z.infer<typeof SeriesToc>;

// GET /api/series/:id/suwayomi/link
export const SuwayomiLink = z.object({
  sourceName: z.string(),
  mangaTitle: z.string(),
  chapterCount: z.number().nullable(),
  status: z.enum(['proposed', 'confirmed', 'rejected', 'broken']),
  brokenReason: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
});
export type SuwayomiLink = z.infer<typeof SuwayomiLink>;
export const SeriesSuwayomiLinkResponse = z.object({
  link: SuwayomiLink.nullable(),
  needsGranularityChoice: z.boolean(),
});
export type SeriesSuwayomiLinkResponse = z.infer<typeof SeriesSuwayomiLinkResponse>;

// POST /api/search/interactive - a live indexer search. Each result is the
// indexer item, how it parsed, whether it matches the quality profile and the
// stored release id when it was already seen.
export const LiveSearchResult = z.object({
  item: z.object({
    guid: z.string(),
    title: z.string(),
    link: z.string(),
    seeders: z.number(),
    leechers: z.number(),
    sizeBytes: z.number(),
    publishedAt: z.string(),
    indexerId: z.number(),
    indexerName: z.string(),
    indexerKind: z.string().optional(),
  }),
  parsed: z
    .object({
      targetKind: z.enum(['volume', 'chapter', 'batch']),
      targetLow: z.number().nullable(),
      targetHigh: z.number().nullable(),
    })
    .passthrough(),
  matchResult: z.union([
    z.object({ matches: z.literal(true), score: z.number() }),
    z.object({ matches: z.literal(false), reason: z.string() }),
  ]),
  ownership: z.enum(['none', 'in-library', 'downloading']),
  releaseId: z.number().nullable().optional(),
});
export type LiveSearchResult = z.infer<typeof LiveSearchResult>;
export const LiveSearchResponse = z.object({ results: z.array(LiveSearchResult) });
