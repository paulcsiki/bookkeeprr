import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import type { ContentType } from '@/api/schemas';

// GET /api/library/search (docs/api.md): searches what is already in the
// library. Accepts the mobile Bearer token. Content types come back in the API's
// long form ('light_novel', 'audiobook') and are mapped to the app's short form.

const ApiType = z.enum(['manga', 'light_novel', 'comic', 'ebook', 'audiobook']);
type ApiType = z.infer<typeof ApiType>;

export function libraryTypeToMobile(t: ApiType): ContentType {
  if (t === 'light_novel') return 'novel';
  if (t === 'audiobook') return 'audio';
  return t;
}

const MatchedField = z.enum(['title', 'altTitle', 'author']);

const SeriesHit = z.object({
  id: z.number().int(),
  title: z.string(),
  contentType: ApiType,
  coverUrl: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  matchedField: MatchedField,
  matchedText: z.string().nullable().optional(),
  owned: z.number().int().nullable().optional(),
  total: z.number().int().nullable().optional(),
  groupId: z.number().int().nullable().optional(),
  groupName: z.string().nullable().optional(),
  progressPercent: z.number().nullable().optional(),
});

const CollectionHit = z.object({
  id: z.number().int(),
  name: z.string(),
  contentType: ApiType,
  coverUrl: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  matchedField: MatchedField,
  matchedText: z.string().nullable().optional(),
  memberCount: z.number().int().nullable().optional(),
  totalBooks: z.number().int().nullable().optional(),
});

const GroupHit = z.object({
  id: z.number().int(),
  name: z.string(),
  path: z.string().nullable().optional(),
  seriesCount: z.number().int().nullable().optional(),
  subgroupCount: z.number().int().nullable().optional(),
});

export const LibrarySearchResponse = z.object({
  query: z.string(),
  series: z.array(SeriesHit),
  collections: z.array(CollectionHit),
  groups: z.array(GroupHit),
});

export type LibrarySeriesHit = Omit<z.infer<typeof SeriesHit>, 'contentType'> & {
  contentType: ContentType;
};
export type LibraryCollectionHit = Omit<z.infer<typeof CollectionHit>, 'contentType'> & {
  contentType: ContentType;
};
export type LibraryGroupHit = z.infer<typeof GroupHit>;

export interface LibrarySearchResult {
  query: string;
  series: LibrarySeriesHit[];
  collections: LibraryCollectionHit[];
  groups: LibraryGroupHit[];
}

/** Query string accepted by the route: trimmed, 1-100 chars. */
export function librarySearchTerm(q: string): string {
  return q.trim().slice(0, 100);
}

export function useLibrarySearch(q: string, { limit = 20 }: { limit?: number } = {}) {
  const { state, signOut } = useAuth();
  const term = librarySearchTerm(q);
  return useQuery({
    enabled: state.status === 'authenticated' && term.length > 0,
    queryKey: ['library-search', term, limit],
    queryFn: async (): Promise<LibrarySearchResult> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const qs = new URLSearchParams({ q: term, limit: String(limit) });
      const raw = await client.get(`/api/library/search?${qs.toString()}`);
      const parsed = LibrarySearchResponse.parse(raw);
      return {
        query: parsed.query,
        series: parsed.series.map((s) => ({
          ...s,
          contentType: libraryTypeToMobile(s.contentType),
        })),
        collections: parsed.collections.map((c) => ({
          ...c,
          contentType: libraryTypeToMobile(c.contentType),
        })),
        groups: parsed.groups,
      };
    },
    // Keep the previous hits on screen while the next keystroke's query runs.
    placeholderData: (prev) => prev,
    staleTime: 15_000,
  });
}
