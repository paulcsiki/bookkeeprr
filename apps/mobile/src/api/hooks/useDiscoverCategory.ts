import { useInfiniteQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import type { ContentType } from '@/api/schemas';
import {
  ApiDiscoverResultSources,
  ApiDiscoverStatus,
  ApiSuwayomiRef,
  SUWAYOMI_TIMEOUT_MS,
  suwayomiParts,
  type DiscoverResultSources,
  type DiscoverResultStatus,
  type SuwayomiRef,
} from './useDiscoverSearch';

// Mirror of useDiscoverBrowse's content-type mapping (mobile → API long-form).
const ApiContentType = z.enum(['manga', 'light_novel', 'comic', 'ebook', 'audiobook']);
type ApiContentType = z.infer<typeof ApiContentType>;
function mobileTypeToApi(t: ContentType): ApiContentType {
  if (t === 'novel') return 'light_novel';
  if (t === 'audio') return 'audiobook';
  return t as ApiContentType;
}
function apiTypeToMobile(t: ApiContentType): ContentType {
  if (t === 'light_novel') return 'novel';
  if (t === 'audiobook') return 'audio';
  return t as ContentType;
}

export type CategoryItem = {
  contentType: ContentType;
  sourceId: string;
  title: string;
  year: number | null;
  author: string | null;
  isbn: string | null;
  coverUrl: string | null;
  detail: string | null;
  inLib: boolean;
  /** Library series this result already is, when known. */
  inLibSeriesId?: number | null;
  /** API source identifier (e.g. 'anilist', 'mal', 'mangadex'). */
  source: string;
  /** Cross-linked provider ids, MyAnimeList id and status, when sent. */
  sources: DiscoverResultSources | null;
  malId: number | null;
  status: DiscoverResultStatus | null;
  /** Suwayomi lists only: the source manga. */
  suwayomi?: SuwayomiRef | null;
};

const ApiItem = z.object({
  contentType: ApiContentType,
  sourceId: z.string(),
  title: z.string(),
  year: z.number().int().nullable().optional(),
  author: z.string().nullable().optional(),
  isbn: z.string().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  detail: z.string().nullable().optional(),
  inLib: z.boolean().optional(),
  inLibSeriesId: z.number().int().nullable().optional(),
  source: z.string().optional(),
  sources: ApiDiscoverResultSources,
  malId: z.number().int().nullable().optional(),
  status: ApiDiscoverStatus,
  suwayomi: ApiSuwayomiRef.nullable().optional(),
});
type ApiItem = z.input<typeof ApiItem>;
const ApiResponse = z.object({ items: z.array(ApiItem), hasMore: z.boolean() });

/** One See all item in app shape (parses the raw API item). */
export function toCategoryItem(raw: ApiItem, serverUrl = ''): CategoryItem {
  const it = ApiItem.parse(raw);
  const sw = suwayomiParts(it, serverUrl);
  return {
    contentType: apiTypeToMobile(it.contentType),
    sourceId: it.sourceId,
    title: it.title,
    year: it.year ?? null,
    author: it.author ?? null,
    isbn: it.isbn ?? null,
    coverUrl: sw.coverUrl,
    detail: it.detail ?? null,
    inLib: it.inLib ?? false,
    inLibSeriesId: it.inLibSeriesId ?? null,
    source: it.source ?? '',
    sources: it.sources ?? null,
    malId: it.malId ?? null,
    status: it.status ?? null,
    ...(sw.suwayomi ? { suwayomi: sw.suwayomi } : {}),
  };
}

/**
 * Paginated "See all" for one Discover browse row (`/api/discover/category`).
 * 1-based pages; advances while the server reports `hasMore`. Suwayomi rows
 * (`suwayomi-popular` / `suwayomi-latest`) carry their source's `sourceId`.
 */
export function useDiscoverCategory(
  contentType: ContentType,
  rowId: string,
  enabled: boolean,
  sourceId?: string | null,
) {
  const { state, signOut } = useAuth();
  const apiType = mobileTypeToApi(contentType);
  return useInfiniteQuery({
    enabled: enabled && state.status === 'authenticated',
    queryKey: ['discover-category', apiType, rowId, ...(sourceId ? [sourceId] : [])],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const source = sourceId ? `&sourceId=${encodeURIComponent(sourceId)}` : '';
      const raw = await client.get(
        `/api/discover/category?contentType=${apiType}&row=${encodeURIComponent(rowId)}&page=${pageParam as number}${source}`,
        sourceId ? { timeoutMs: SUWAYOMI_TIMEOUT_MS } : undefined,
      );
      const parsed = ApiResponse.parse(raw);
      const serverUrl = state.creds.serverUrl;
      const items: CategoryItem[] = parsed.items.map((it) => toCategoryItem(it, serverUrl));
      return { items, hasMore: parsed.hasMore };
    },
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length + 1 : undefined),
    staleTime: 5 * 60_000,
  });
}
