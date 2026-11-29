import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { z } from 'zod';
import type { ContentType } from '@/api/schemas';
import {
  ApiDiscoverResultSources,
  ApiDiscoverStatus,
  ApiSuwayomiRef,
  SUWAYOMI_TIMEOUT_MS,
  suwayomiParts,
  type DiscoverProviderError,
  type DiscoverResultSources,
  type DiscoverResultStatus,
  type SuwayomiRef,
} from './useDiscoverSearch';

// The API layer uses the long-form content type names ('light_novel', 'audiobook').
// Mobile uses short forms ('novel', 'audio'). This maps between them.
const ApiContentType = z.enum(['manga', 'light_novel', 'comic', 'ebook', 'audiobook']);
type ApiContentType = z.infer<typeof ApiContentType>;

function apiTypeToMobile(apiType: ApiContentType): ContentType {
  if (apiType === 'light_novel') return 'novel';
  if (apiType === 'audiobook') return 'audio';
  return apiType as ContentType;
}

export type BrowseResultItem = {
  contentType: ContentType;
  sourceId: string;
  title: string;
  year: number | null;
  author: string | null;
  isbn: string | null;
  coverUrl: string | null;
  source: string;
  detail: string | null;
  inLib: boolean;
  /** Library series this result already is, when known. */
  inLibSeriesId?: number | null;
  sources?: DiscoverResultSources | null;
  malId?: number | null;
  status?: DiscoverResultStatus | null;
  /** Suwayomi shelves only: the source manga. */
  suwayomi?: SuwayomiRef | null;
};

export type BrowseRow = {
  id: string;
  label: string;
  meta: string;
  items: BrowseResultItem[];
};

/** Mobile→API content type for the browse query ('novel'→'light_novel', etc.). */
function mobileTypeToApi(t: ContentType): ApiContentType {
  if (t === 'novel') return 'light_novel';
  if (t === 'audio') return 'audiobook';
  return t as ApiContentType;
}

const ApiBrowseResultItem = z.object({
  contentType: ApiContentType,
  sourceId: z.string(),
  title: z.string(),
  year: z.number().int().nullable().optional(),
  author: z.string().nullable().optional(),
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

const ApiBrowseRow = z.object({
  // Row ids vary by content type (trending/popular/fresh for manga, but
  // novel-trending, ebook-trending, comic-recent, audio-itunes-top, …) — accept
  // any so non-manga browse rows aren't rejected.
  id: z.string(),
  label: z.string(),
  meta: z.string(),
  items: z.array(ApiBrowseResultItem),
});

const ApiProviderError = z.object({
  provider: z.string(),
  contentType: z.string().nullable().optional(),
  message: z.string(),
});

const ApiBrowseResponse = z.object({
  rows: z.array(ApiBrowseRow),
  providerErrors: z.array(ApiProviderError).optional(),
});

export type DiscoverBrowseResult = {
  rows: BrowseRow[];
  /** Providers that failed while building these rows (empty on older servers). */
  providerErrors: DiscoverProviderError[];
};

/**
 * Browse shelves for one content type (`GET /api/discover/browse`).
 * `provider` narrows the rows to one metadata provider ('all' = every row).
 * A provider that fails leaves its row empty and appears in `providerErrors`.
 * Suwayomi needs a `sourceId` (its Popular and Latest shelves); without one
 * the query stays idle. A Suwayomi source that is down is a 502.
 */
export function useDiscoverBrowse(
  contentType: ContentType = 'manga',
  provider = 'all',
  sourceId?: string | null,
) {
  const { state, signOut } = useAuth();
  const apiType = mobileTypeToApi(contentType);
  const source = provider === 'suwayomi' ? (sourceId ?? null) : null;
  return useQuery({
    enabled: state.status === 'authenticated' && (provider !== 'suwayomi' || source !== null),
    queryKey: ['discover-browse', apiType, provider, ...(source !== null ? [source] : [])],
    queryFn: async (): Promise<DiscoverBrowseResult> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const qs = new URLSearchParams({ contentType: apiType });
      if (provider !== 'all') qs.set('provider', provider);
      if (source !== null) qs.set('sourceId', source);
      const serverUrl = state.creds.serverUrl;
      const raw = await client.get(
        `/api/discover/browse?${qs.toString()}`,
        source !== null ? { timeoutMs: SUWAYOMI_TIMEOUT_MS } : undefined,
      );
      const parsed = ApiBrowseResponse.parse(raw);
      return {
        providerErrors: (parsed.providerErrors ?? []).map((e) => ({
          provider: e.provider,
          contentType: e.contentType ?? null,
          message: e.message,
        })),
        rows: parsed.rows.map((row) => ({
          id: row.id,
          label: row.label,
          meta: row.meta,
          items: row.items.map((item) => {
            const sw = suwayomiParts(item, serverUrl);
            return {
              contentType: apiTypeToMobile(item.contentType),
              sourceId: item.sourceId,
              title: item.title,
              year: item.year ?? null,
              author: item.author ?? null,
              isbn: item.isbn ?? null,
              coverUrl: sw.coverUrl,
              source: item.source,
              detail: item.detail ?? null,
              inLib: item.inLib ?? false,
              inLibSeriesId: item.inLibSeriesId ?? null,
              sources: item.sources ?? null,
              malId: item.malId ?? null,
              status: item.status ?? null,
              ...(sw.suwayomi ? { suwayomi: sw.suwayomi } : {}),
            };
          }),
        })),
      };
    },
    staleTime: 5 * 60_000,
  });
}
