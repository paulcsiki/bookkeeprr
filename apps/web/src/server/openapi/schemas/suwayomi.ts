import { z } from 'zod';
import { ContentTypeEnum, ErrorResponse } from './common';

// ─── Suwayomi series links ───────────────────────────────────────────────────

export const SuwayomiLinkStatusEnum = z.enum(['proposed', 'confirmed', 'rejected', 'broken']);

/** One series -> Suwayomi manga link. Timestamps are ISO strings. */
export const SuwayomiLink = z.object({
  id: z.number().int(),
  seriesId: z.number().int(),
  sourceId: z.string().describe('Suwayomi source id (a long integer as a string).'),
  sourceName: z.string(),
  mangaId: z.number().int().describe('Suwayomi manga id.'),
  mangaTitle: z.string(),
  mangaUrl: z.string().describe('The manga path on its source, as Suwayomi reports it.'),
  thumbnailUrl: z
    .string()
    .nullable()
    .describe('As Suwayomi reports it (usually a path on the Suwayomi server).'),
  chapterCount: z.number().int().nullable().describe('Distinct numbered chapters on the source.'),
  status: SuwayomiLinkStatusEnum,
  score: z
    .number()
    .nullable()
    .describe('Proposal confidence 0..1 (chapter-count closeness); null for a manual pick.'),
  brokenReason: z.string().nullable().describe('Why the link is `broken`; null otherwise.'),
  createdAt: z.string(),
  confirmedAt: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
});

/** GET /api/suwayomi/links query. */
export const SuwayomiLinksQuery = z.object({
  status: SuwayomiLinkStatusEnum.optional().describe('Omit for every link.'),
});

/** One row of GET /api/suwayomi/links. */
export const SuwayomiLinkListItem = SuwayomiLink.extend({
  series: z.object({
    id: z.number().int(),
    title: z.string(),
    contentType: ContentTypeEnum,
    granularity: z.enum(['volume', 'chapter']),
    coverUrl: z.string().nullable(),
  }),
  needsGranularityChoice: z
    .boolean()
    .describe(
      'Volume series with no chapter mapped to a volume: confirming must send `switchToChapters`.',
    ),
  matchReason: z
    .string()
    .nullable()
    .describe(
      'Short reason shown next to the score: title equality and chapter-count closeness for a ' +
        'proposed link, the broken reason for a broken one, null otherwise.',
    ),
});

/** GET /api/suwayomi/links 200. */
export const SuwayomiLinksResponse = z.object({ links: z.array(SuwayomiLinkListItem) });

const SwitchToChapters = z
  .boolean()
  .optional()
  .describe(
    'Required when the series is volume-granularity with no chapter mapped to a volume ' +
      '(409 `needs-granularity-choice` otherwise). `true` switches the series to chapters; ' +
      '`false` confirms but the series gets no Suwayomi grabs.',
  );

const OwnedThroughChapter = z
  .number()
  .min(0)
  .optional()
  .describe(
    'Only with `switchToChapters: true` (400 otherwise): the volume files cover chapters up to ' +
      'this number, so every known chapter numbered at or below it counts as owned. Omit for no floor.',
  );

/** POST /api/suwayomi/links/{seriesId}/confirm body (may be empty). */
export const SuwayomiConfirmBody = z.object({
  switchToChapters: SwitchToChapters,
  ownedThroughChapter: OwnedThroughChapter,
  mangaId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'The proposed manga the client is confirming; 409 `proposal-changed` when the stored proposal differs.',
    ),
});

/** PUT /api/series/{id}/suwayomi/link body: a manual pick, confirmed at once. */
export const SuwayomiManualLinkBody = z.object({
  sourceId: z
    .string()
    .min(1)
    .refine((v) => v !== '0', 'the Local source cannot be linked'),
  sourceName: z.string(),
  mangaId: z.number().int().positive(),
  mangaTitle: z.string().min(1),
  mangaUrl: z.string(),
  thumbnailUrl: z.string().nullable().optional(),
  chapterCount: z.number().int().min(0).nullable().optional(),
  switchToChapters: SwitchToChapters,
  ownedThroughChapter: OwnedThroughChapter,
});

/**
 * Outcome of the `suwayomiLink` a POST /api/series create carried. The series
 * is created either way; `ok: false` means the link was not made.
 */
export const SuwayomiCreateLinkResult = z.union([
  z.object({
    ok: z.literal(true),
    pollJobId: z.number().int().nullable(),
    needsGranularityChoice: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.string().describe("e.g. 'needs-granularity-choice'"),
    ownedVolumeFiles: z
      .number()
      .int()
      .optional()
      .describe("Only with 'needs-granularity-choice': volume files the series already owns."),
  }),
]);

/** Link mutation 200 (confirm, reject, manual link). */
export const SuwayomiLinkResponse = z.object({
  link: SuwayomiLink,
  needsGranularityChoice: z.boolean(),
  pollJobId: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe(
      'Confirm and the manual link only: the queued Suwayomi indexer poll (poll GET /api/jobs/{id}); null when Suwayomi is not configured. Absent on reject.',
    ),
});

/** GET /api/series/{id}/suwayomi/link 200. */
export const SeriesSuwayomiLinkResponse = z.object({
  link: SuwayomiLink.nullable().describe('null when the series is not linked.'),
  needsGranularityChoice: z.boolean(),
});

/** 409 when a confirm needs an explicit `switchToChapters`. */
export const NeedsGranularityChoiceResponse = z.object({
  error: z.literal('needs-granularity-choice'),
  ownedVolumeFiles: z
    .number()
    .int()
    .describe(
      'Volume files the series owns. When > 0, ask how far they go and send `ownedThroughChapter`.',
    ),
});

/** Confirm / manual-link 409: the granularity choice, or (confirm only)
 *  `proposal-changed` / `link-not-confirmable` in the shared error envelope. */
export const SuwayomiConfirmConflictResponse = z.union([
  NeedsGranularityChoiceResponse,
  ErrorResponse,
]);

/** POST /api/suwayomi/links/{seriesId}/propose 202. */
export const SuwayomiProposeResponse = z.object({
  enqueued: z.literal(true),
  jobId: z.number().int(),
});

/** DELETE /api/series/{id}/suwayomi/link 200. */
export const SuwayomiUnlinkResponse = z.object({
  ok: z.literal(true),
  deleted: z.boolean().describe('false when the series had no link.'),
});

/** One series of GET /api/suwayomi/unlinked. */
export const SuwayomiUnlinkedSeries = z.object({
  id: z.number().int(),
  title: z.string(),
  contentType: ContentTypeEnum,
  granularity: z.enum(['volume', 'chapter']),
  coverUrl: z.string().nullable(),
  rejected: z.boolean().describe('true when a proposal was rejected (no new proposals follow).'),
});

/** GET /api/suwayomi/unlinked 200. */
export const SuwayomiUnlinkedResponse = z.object({ series: z.array(SuwayomiUnlinkedSeries) });

/** GET /api/series/{id}/suwayomi/search query. */
export const SuwayomiSearchQuery = z.object({
  sourceId: z.string().min(1).describe('Source to search. The Local source ("0") is refused.'),
  q: z.string().optional().describe('Search text; defaults to the series title.'),
});

/** GET /api/series/{id}/suwayomi/search 200. */
export const SuwayomiSearchResponse = z.object({
  results: z.array(
    z.object({
      mangaId: z.number().int(),
      title: z.string(),
      url: z.string(),
      thumbnailUrl: z.string().nullable(),
    }),
  ),
});

// ─── Thumbnail proxy ─────────────────────────────────────────────────────────

/** GET /api/suwayomi/thumbnail query. */
export const SuwayomiThumbnailQuery = z.object({
  u: z
    .string()
    .describe(
      'A Suwayomi manga thumbnail: `/api/v1/manga/<id>/thumbnail`, or that path as an absolute URL on the configured Suwayomi origin (query string ignored).',
    ),
});

/** 200 body of GET /api/suwayomi/thumbnail: the raw image bytes. */
export const SuwayomiThumbnailResponse = z
  .string()
  .meta({ format: 'binary' })
  .describe('Image bytes; `Content-Type` is the upstream `image/*` type.');

// ─── Manga detail and metadata match ─────────────────────────────────────────

/** GET /api/suwayomi/manga/{mangaId} 200: one manga with its source and chapter count. */
export const SuwayomiMangaDetailResponse = z.object({
  mangaId: z.number().int().describe('Suwayomi manga id.'),
  title: z.string(),
  url: z.string().describe('The manga path on its source, as Suwayomi reports it.'),
  realUrl: z.string().nullable(),
  thumbnailUrl: z
    .string()
    .nullable()
    .describe('As Suwayomi reports it; load through GET /api/suwayomi/thumbnail.'),
  author: z.string().nullable(),
  artist: z.string().nullable(),
  description: z.string().nullable(),
  genres: z.array(z.string()),
  status: z.string().nullable().describe('Suwayomi status enum, e.g. `ONGOING`.'),
  sourceId: z
    .string()
    .describe('Suwayomi source id; an empty string when Suwayomi reports no source.'),
  sourceName: z.string(),
  chapterCount: z.number().int().describe('Chapters Suwayomi lists for the manga.'),
});

/** GET /api/suwayomi/match query. */
export const SuwayomiMatchQuery = z.object({
  contentType: z.enum(['manga', 'comic']),
  q: z.string().min(1).describe('Title to search the metadata providers for.'),
  sourceId: z.string().min(1).optional().describe('With `mangaId`: look up the existing link.'),
  mangaId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .describe('With `sourceId`: the Suwayomi manga being matched.'),
});

/** A library series a metadata candidate already is. */
export const SuwayomiLibraryMatch = z.object({
  seriesId: z.number().int(),
  title: z.string(),
  kind: z.enum(['id', 'title']).describe('`id`: a shared provider id; `title`: same title.'),
});

/** GET /api/suwayomi/match 200. */
export const SuwayomiMatchResponse = z.object({
  candidates: z.array(
    z.object({
      result: z
        .object({
          contentType: ContentTypeEnum,
          sourceId: z.string().describe('Provider id of the result.'),
          title: z.string(),
          year: z.number().int().nullable().optional(),
          coverUrl: z.string().nullable().optional(),
          description: z.string().nullable().optional(),
          source: z.string().describe('Provider name, e.g. `anilist`.'),
          inLib: z.boolean(),
          inLibSeriesId: z.number().int().nullable().optional(),
          sources: z
            .record(z.string(), z.union([z.string(), z.number()]))
            .optional()
            .describe('Provider ids the result is cross-linked to.'),
        })
        .loose()
        .describe('A Discover search result (same shape as GET /api/discover/search results).'),
      library: SuwayomiLibraryMatch.nullable().describe('The library series it already is.'),
    }),
  ),
  linkedSeries: z
    .object({ seriesId: z.number().int(), title: z.string() })
    .nullable()
    .describe('The series with a confirmed link to this manga; null when none or not asked.'),
});
