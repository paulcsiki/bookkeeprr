import { z } from 'zod';

// Suwayomi settings and series links. Mirrors apps/web server/openapi/schemas
// (settings.ts, suwayomi.ts). The connection settings and the connection test
// result live in native-auth.ts (the first-run setup uses them too).

export const SuwayomiAuthMode = z.enum(['none', 'basic', 'ui_login']);
export type SuwayomiAuthMode = z.infer<typeof SuwayomiAuthMode>;

/** PUT /api/settings/suwayomi 200. */
export const SuwayomiSaveResponse = z.object({
  ok: z.literal(true),
  proposeJobId: z.number().nullable().optional(),
});

/** POST /api/settings/suwayomi/test 200 (a 502 carries `{ ok: false, error }`). */
export const SuwayomiTest = z.object({
  ok: z.boolean(),
  version: z.string().optional(),
  sourceCount: z.number().optional(),
  warning: z.string().optional(),
  error: z.string().optional(),
});
export type SuwayomiTest = z.infer<typeof SuwayomiTest>;

/** One installed source (GET /api/settings/suwayomi/sources). */
export const SuwayomiSource = z.object({
  id: z.string(),
  displayName: z.string(),
  lang: z.string(),
  isNsfw: z.boolean(),
  supportsLatest: z.boolean().optional(),
});
export type SuwayomiSource = z.infer<typeof SuwayomiSource>;
export const SuwayomiSourcesResponse = z.object({ sources: z.array(SuwayomiSource) });

export const SuwayomiLinkStatus = z.enum(['proposed', 'confirmed', 'rejected', 'broken']);
export type SuwayomiLinkStatus = z.infer<typeof SuwayomiLinkStatus>;

const SeriesType = z.enum([
  'manga',
  'comic',
  'light_novel',
  'ebook',
  'audiobook',
  'novel',
  'audio',
]);

/** One row of GET /api/suwayomi/links. */
export const SuwayomiLinkItem = z.object({
  id: z.number(),
  seriesId: z.number(),
  sourceId: z.string(),
  sourceName: z.string(),
  mangaId: z.number(),
  mangaTitle: z.string(),
  chapterCount: z.number().nullable(),
  status: SuwayomiLinkStatus,
  score: z.number().nullable(),
  brokenReason: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
  series: z.object({
    id: z.number(),
    title: z.string(),
    contentType: SeriesType,
    granularity: z.enum(['volume', 'chapter']),
    coverUrl: z.string().nullable(),
  }),
  needsGranularityChoice: z.boolean(),
  matchReason: z.string().nullable(),
});
export type SuwayomiLinkItem = z.infer<typeof SuwayomiLinkItem>;
export const SuwayomiLinksResponse = z.object({ links: z.array(SuwayomiLinkItem) });

/** One row of GET /api/suwayomi/unlinked. */
export const SuwayomiUnlinkedSeries = z.object({
  id: z.number(),
  title: z.string(),
  contentType: SeriesType,
  granularity: z.enum(['volume', 'chapter']),
  coverUrl: z.string().nullable(),
  rejected: z.boolean(),
});
export type SuwayomiUnlinkedSeries = z.infer<typeof SuwayomiUnlinkedSeries>;
export const SuwayomiUnlinkedResponse = z.object({ series: z.array(SuwayomiUnlinkedSeries) });

/** POST /api/suwayomi/links/:seriesId/confirm body. */
export interface ConfirmLinkBody {
  mangaId?: number;
  switchToChapters?: boolean;
  ownedThroughChapter?: number;
}

/** One hit of GET /api/series/:id/suwayomi/search. */
export const SuwayomiSearchResult = z.object({
  mangaId: z.number(),
  title: z.string(),
  url: z.string(),
  thumbnailUrl: z.string().nullable(),
});
export type SuwayomiSearchResult = z.infer<typeof SuwayomiSearchResult>;
export const SuwayomiSearchResponse = z.object({ results: z.array(SuwayomiSearchResult) });

/** PUT /api/series/:id/suwayomi/link body: a manual pick, confirmed at once. */
export interface ManualLinkBody {
  sourceId: string;
  sourceName: string;
  mangaId: number;
  mangaTitle: string;
  mangaUrl: string;
  thumbnailUrl?: string | null;
  chapterCount?: number | null;
  switchToChapters?: boolean;
  ownedThroughChapter?: number;
}

/** 409 body of a confirm or manual link that needs the volume/chapter choice. */
export const NeedsGranularityChoice = z.object({
  error: z.literal('needs-granularity-choice'),
  ownedVolumeFiles: z.number(),
});

/** GET /api/suwayomi/manga/:mangaId (Discover detail; refreshes the chapter list). */
export const SuwayomiMangaDetail = z.object({
  mangaId: z.number(),
  title: z.string(),
  url: z.string(),
  realUrl: z.string().nullable().optional(),
  thumbnailUrl: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  artist: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  genres: z.array(z.string()).optional().catch([]),
  status: z.string().nullable().optional(),
  sourceId: z.string(),
  sourceName: z.string(),
  chapterCount: z.number(),
});
export type SuwayomiMangaDetail = z.infer<typeof SuwayomiMangaDetail>;

/** A library series a metadata candidate already is (`id`) or shares a title with (`title`). */
export const SuwayomiLibraryMatch = z.object({
  seriesId: z.number(),
  title: z.string(),
  kind: z.enum(['id', 'title']),
});
export type SuwayomiLibraryMatch = z.infer<typeof SuwayomiLibraryMatch>;

/**
 * GET /api/suwayomi/match. `result` is a Discover search result (parsed with
 * the Discover search schema by the hook).
 */
export const SuwayomiMatchResponse = z.object({
  candidates: z.array(z.object({ result: z.unknown(), library: SuwayomiLibraryMatch.nullable() })),
  linkedSeries: z.object({ seriesId: z.number(), title: z.string() }).nullable(),
});

/** The `suwayomiLink` outcome on a POST /api/series 201 body (absent when none was sent). */
export const SuwayomiCreateLinkResult = z.union([
  z.object({
    ok: z.literal(true),
    pollJobId: z.number().nullable(),
    needsGranularityChoice: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.string(),
    ownedVolumeFiles: z.number().optional(),
  }),
]);
export type SuwayomiCreateLinkResult = z.infer<typeof SuwayomiCreateLinkResult>;

/** PUT /api/series/:id/suwayomi/link 200. */
export const SuwayomiLinkResponse = z.object({ pollJobId: z.number().nullable().optional() });
