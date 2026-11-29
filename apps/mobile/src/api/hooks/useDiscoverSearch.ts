import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { resolveAssetUri } from '@/api/asset';
import { z } from 'zod';
import type { ContentType } from '@/api/schemas';

// The API layer uses the long-form content type names ('light_novel', 'audiobook').
// Mobile uses short forms ('novel', 'audio'). This maps between them.
const ApiContentType = z.enum(['manga', 'light_novel', 'comic', 'ebook', 'audiobook']);
type ApiContentType = z.infer<typeof ApiContentType>;

function apiTypeToMobile(apiType: ApiContentType): ContentType {
  if (apiType === 'light_novel') return 'novel';
  if (apiType === 'audiobook') return 'audio';
  return apiType as ContentType;
}

// Cross-linked provider ids for a discover result — mirrors the web DiscoverResult sources shape.
export type DiscoverResultSources = {
  anilist?: number | null | undefined;
  mal?: number | null | undefined;
  mangadex?: string | null | undefined;
  comicvine?: number | null | undefined;
  openlibrary?: string | null | undefined;
  audnex?: string | null | undefined;
  /** NovelUpdates slug a light novel is sourced from or cross-linked to. */
  novelupdates?: string | null | undefined;
};

/** Publication status some providers report (AniList, MAL, MangaDex). */
export type DiscoverResultStatus = 'releasing' | 'finished' | 'hiatus' | 'cancelled';

/**
 * The Suwayomi manga behind a result (`source: 'suwayomi'`): drives the
 * detail lookup and the add-from-source flow. `thumbnailUrl` is Suwayomi's own
 * path, as the server sends it in the result's `coverUrl` (and what a link
 * stores); `suwayomiParts` swaps the app-side `coverUrl` for the server's
 * thumbnail proxy of that path.
 */
export type SuwayomiRef = {
  sourceId: string;
  sourceName: string;
  lang: string;
  mangaId: number;
  url: string;
  realUrl: string | null;
  genres: string[];
  status: string | null;
  thumbnailUrl: string | null;
};

export const ApiSuwayomiRef = z.object({
  sourceId: z.string(),
  sourceName: z.string(),
  lang: z.string(),
  mangaId: z.number().int(),
  url: z.string(),
  realUrl: z.string().nullable().optional(),
  genres: z.array(z.string()).optional().catch([]),
  status: z.string().nullable().optional(),
});

/**
 * Client timeout for Suwayomi-backed requests: the server waits up to 20 s
 * per source (three at a time) and up to 45 s for a manga's chapter refresh,
 * past the client's default 30 s.
 */
export const SUWAYOMI_TIMEOUT_MS = 60_000;

/** Root-relative thumbnail proxy path for a Suwayomi thumbnail (null when there is none). */
export function suwayomiThumbPath(thumbnailUrl: string | null | undefined): string | null {
  return thumbnailUrl ? `/api/suwayomi/thumbnail?u=${encodeURIComponent(thumbnailUrl)}` : null;
}

/**
 * The Suwayomi block of a raw result plus its cover: the raw Suwayomi path
 * only loads through the admin thumbnail proxy, on the server's own origin, so
 * `Cover` sends the bearer.
 */
export function suwayomiParts(
  raw: {
    coverUrl?: string | null | undefined;
    suwayomi?: z.infer<typeof ApiSuwayomiRef> | null | undefined;
  },
  serverUrl: string,
): { coverUrl: string | null; suwayomi: SuwayomiRef | null } {
  if (!raw.suwayomi) return { coverUrl: raw.coverUrl ?? null, suwayomi: null };
  const thumb = raw.coverUrl ?? null;
  const s = raw.suwayomi;
  return {
    coverUrl: resolveAssetUri(serverUrl, suwayomiThumbPath(thumb)),
    suwayomi: {
      sourceId: s.sourceId,
      sourceName: s.sourceName,
      lang: s.lang,
      mangaId: s.mangaId,
      url: s.url,
      realUrl: s.realUrl ?? null,
      genres: s.genres ?? [],
      status: s.status ?? null,
      thumbnailUrl: thumb,
    },
  };
}

export type DiscoverResultItem = {
  contentType: ContentType;
  sourceId: string;
  title: string;
  year: number | null;
  author: string | null;
  /** Book blurb (ebook and audiobook results); forwarded when adding. */
  description?: string | null;
  isbn: string | null;
  coverUrl: string | null;
  source: string;
  detail: string | null;
  inLib: boolean;
  /** Library series this result already is, when known. */
  inLibSeriesId?: number | null;
  /** Cross-linked provider ids (optional — not all sources populate this). */
  sources?: DiscoverResultSources | null;
  /** MyAnimeList id, when present as a top-level field from the API. */
  malId?: number | null;
  /** Publication status, when the provider reports one. */
  status?: DiscoverResultStatus | null;
  /** Suwayomi results only: the source manga. */
  suwayomi?: SuwayomiRef | null;
};

export const ApiDiscoverResultSources = z
  .object({
    anilist: z.number().int().nullable().optional(),
    mal: z.number().int().nullable().optional(),
    mangadex: z.string().nullable().optional(),
    comicvine: z.number().int().nullable().optional(),
    openlibrary: z.string().nullable().optional(),
    audnex: z.string().nullable().optional(),
    novelupdates: z.string().nullable().optional(),
  })
  .optional()
  .nullable();

/** Unknown statuses from a newer server read as unknown, never a parse failure. */
export const ApiDiscoverStatus = z
  .enum(['releasing', 'finished', 'hiatus', 'cancelled'])
  .nullable()
  .optional()
  .catch(null);

export const ApiDiscoverResult = z.object({
  contentType: ApiContentType,
  sourceId: z.string(),
  title: z.string(),
  year: z.number().int().nullable().optional(),
  author: z.string().nullable().optional(),
  description: z.string().nullable().optional().catch(null),
  isbn: z.string().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  source: z.string(),
  detail: z.string().nullable().optional(),
  inLib: z.boolean().optional(),
  inLibSeriesId: z.number().int().nullable().optional(),
  sources: ApiDiscoverResultSources,
  malId: z.number().int().nullable().optional(),
  status: ApiDiscoverStatus,
  suwayomi: ApiSuwayomiRef.nullable().optional(),
});

/** One raw search result (also a Suwayomi match candidate) in app shape. */
export function toDiscoverResultItem(raw: unknown, serverUrl: string): DiscoverResultItem {
  const r = ApiDiscoverResult.parse(raw);
  const sw = suwayomiParts(r, serverUrl);
  return {
    contentType: apiTypeToMobile(r.contentType),
    sourceId: r.sourceId,
    title: r.title,
    year: r.year ?? null,
    author: r.author ?? null,
    description: r.description ?? null,
    isbn: r.isbn ?? null,
    coverUrl: sw.coverUrl,
    source: r.source,
    detail: r.detail ?? null,
    inLib: r.inLib ?? false,
    inLibSeriesId: r.inLibSeriesId ?? null,
    sources: r.sources ?? null,
    malId: r.malId ?? null,
    status: r.status ?? null,
    ...(sw.suwayomi ? { suwayomi: sw.suwayomi } : {}),
  };
}

// A provider that failed for this search (the others' results still arrive).
const ApiProviderError = z.object({
  provider: z.string(),
  contentType: z.string().nullable().optional(),
  message: z.string(),
});
export type DiscoverProviderError = {
  provider: string;
  contentType: string | null;
  message: string;
};

const ApiDiscoverSearchResponse = z.object({
  results: z.array(ApiDiscoverResult),
  tookMs: z.number(),
  errors: z.record(z.string(), z.string()).optional(),
  providerErrors: z.array(ApiProviderError).optional(),
  /** Suwayomi with one source: whether the source has another page. */
  hasNextPage: z.boolean().optional(),
});

export type DiscoverSearchResult = {
  results: DiscoverResultItem[];
  tookMs: number;
  errors?: Record<string, string>;
  /** Providers that failed for this query (empty on older servers). */
  providerErrors: DiscoverProviderError[];
};

type SearchPage = DiscoverSearchResult & { hasNextPage: boolean };

/** Mobile short form to the API's long form ('all' stays unset). */
function mobileTypeToApi(t: ContentType): string {
  if (t === 'novel') return 'light_novel';
  if (t === 'audio') return 'audiobook';
  return t;
}

/**
 * Query string of `GET /api/discover/search`. `sourceId` only goes with the
 * Suwayomi provider (one source; without it the server searches the preferred
 * sources); `page` is sent from the second page on.
 */
export function discoverSearchQs(p: {
  q: string;
  contentType: ContentType | 'all';
  provider?: string | undefined;
  sourceId?: string | null | undefined;
  page?: number | undefined;
}): string {
  const qs = new URLSearchParams({ q: p.q });
  if (p.contentType !== 'all') qs.set('contentType', mobileTypeToApi(p.contentType));
  if (p.provider && p.provider !== 'all') qs.set('provider', p.provider);
  if (p.provider === 'suwayomi' && p.sourceId) qs.set('sourceId', p.sourceId);
  if (p.page !== undefined && p.page > 1) qs.set('page', String(p.page));
  return qs.toString();
}

/** Pages of one search as one result: results in order (deduped), every failed provider once. */
export function mergeSearchPages(pages: readonly DiscoverSearchResult[]): DiscoverSearchResult {
  const seen = new Set<string>();
  const results: DiscoverResultItem[] = [];
  for (const p of pages) {
    for (const r of p.results) {
      const k = `${r.source}:${r.sourceId}`;
      if (seen.has(k)) continue;
      seen.add(k);
      results.push(r);
    }
  }
  const errs = new Map<string, DiscoverProviderError>();
  for (const p of pages) {
    for (const e of p.providerErrors) errs.set(`${e.provider}:${e.message}`, e);
  }
  const first = pages[0];
  return {
    results,
    tookMs: pages.reduce((n, p) => n + p.tookMs, 0),
    providerErrors: [...errs.values()],
    ...(first?.errors !== undefined ? { errors: first.errors } : {}),
  };
}

interface Params {
  query: string;
  contentType: ContentType | 'all';
  /** One metadata provider (Discover's source filter); `all` or omitted asks every one. */
  provider?: string | undefined;
  /** Suwayomi only: search this one source (paged); unset searches the preferred sources. */
  sourceId?: string | null | undefined;
  enabled?: boolean;
}

/**
 * Discover search (`GET /api/discover/search`). An infinite query: only a
 * single Suwayomi source pages (`hasNextPage`); every other search is one
 * page. `data` is the pages merged.
 */
export function useDiscoverSearch({
  query,
  contentType,
  provider,
  sourceId,
  enabled = true,
}: Params) {
  const { state, signOut } = useAuth();
  const trimmed = query.trim();
  const source = provider === 'suwayomi' ? (sourceId ?? null) : null;
  const q = useInfiniteQuery({
    enabled: enabled && state.status === 'authenticated' && trimmed.length > 0,
    queryKey: ['discover-search', trimmed, contentType, provider ?? 'all', source],
    initialPageParam: 1,
    queryFn: async ({ pageParam }): Promise<SearchPage> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const qs = discoverSearchQs({
        q: trimmed,
        contentType,
        provider,
        sourceId: source,
        page: pageParam,
      });
      const raw = await client.get(
        `/api/discover/search?${qs}`,
        provider === 'suwayomi' ? { timeoutMs: SUWAYOMI_TIMEOUT_MS } : undefined,
      );
      const parsed = ApiDiscoverSearchResponse.parse(raw);
      const serverUrl = state.creds.serverUrl;
      return {
        results: parsed.results.map((r) => toDiscoverResultItem(r, serverUrl)),
        tookMs: parsed.tookMs,
        providerErrors: (parsed.providerErrors ?? []).map((e) => ({
          provider: e.provider,
          contentType: e.contentType ?? null,
          message: e.message,
        })),
        hasNextPage: parsed.hasNextPage ?? false,
        ...(parsed.errors !== undefined ? { errors: parsed.errors } : {}),
      };
    },
    getNextPageParam: (last, pages) => (last.hasNextPage ? pages.length + 1 : undefined),
    staleTime: 30_000,
  });
  const pages = q.data?.pages;
  const data = useMemo(() => (pages ? mergeSearchPages(pages) : undefined), [pages]);
  return {
    data,
    isLoading: q.isLoading,
    isError: q.isError,
    isSuccess: q.isSuccess,
    error: q.error,
    isFetching: q.isFetching,
    refetch: q.refetch,
    hasNextPage: q.hasNextPage,
    fetchNextPage: q.fetchNextPage,
    isFetchingNextPage: q.isFetchingNextPage,
  };
}
