import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { SeriesListResponse } from '@/api/schemas';
import { reconcileDiscoverAdds } from '@/state/discoverAddStore';

export interface LibraryParams {
  sort?: 'added_at:desc' | 'added_at:asc' | 'title:asc';
  q?: string | undefined;
}

/** The server's maximum page size for GET /api/series. */
export const LIBRARY_PAGE_SIZE = 100;
/** Hard stop so a server that ignores `page` can never loop forever. */
const MAX_PAGES = 200;
/** Pages requested at once after the first. */
const PAGE_CONCURRENCY = 4;

/**
 * The whole library (every page of GET /api/series), matching what the web
 * library renders. Groups, book-series collapsing and the group counts all
 * work on this list, so fetching only the first page silently dropped every
 * series past it from its group.
 */
export function useLibrary(params: LibraryParams = {}) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    // Keep the previous page's rows while a new query (e.g. each search
    // keystroke changes `q`) is in flight. Without this, `isLoading` flips true
    // on every key change, the Library screen falls back to its skeleton, the
    // search TextInput unmounts, and its `autoFocus` reopens the keyboard —
    // making it flicker open/closed on every character typed.
    placeholderData: keepPreviousData,
    queryKey: ['library', params],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const startedAt = Date.now();
      const fetchPage = async (page: number) => {
        const qs = new URLSearchParams({
          page: String(page),
          limit: String(LIBRARY_PAGE_SIZE),
          ...(params.sort ? { sort: params.sort } : {}),
          ...(params.q ? { q: params.q } : {}),
        });
        return SeriesListResponse.parse(await client.get(`/api/series?${qs.toString()}`));
      };

      const first = await fetchPage(1);
      const seen = new Set(first.rows.map((r) => r.id));
      const rows = [...first.rows];
      // The first page says how many pages there are: fetch the rest a few at a
      // time instead of one after another (16 round trips for 1500 series).
      // A page that repeats rows or comes back empty adds nothing, so a server
      // that ignores `page` can never loop or duplicate.
      const pageCount = Math.min(
        MAX_PAGES,
        Math.ceil(first.total / Math.max(1, first.rows.length)),
      );
      for (let from = 2; from <= pageCount && first.rows.length > 0; from += PAGE_CONCURRENCY) {
        const batch = await Promise.all(
          Array.from({ length: Math.min(PAGE_CONCURRENCY, pageCount - from + 1) }, (_, i) =>
            fetchPage(from + i),
          ),
        );
        let added = 0;
        for (const next of batch) {
          for (const r of next.rows) {
            if (seen.has(r.id)) continue;
            seen.add(r.id);
            rows.push(r);
            added += 1;
          }
        }
        if (added === 0) break;
      }
      // The unfiltered list is the whole library: Discover "added" marks for
      // series it no longer holds (deleted here or elsewhere) are stale.
      if (!params.q && rows.length >= first.total) {
        reconcileDiscoverAdds(new Set(rows.map((r) => String(r.id))), startedAt);
      }
      return { ...first, rows, page: 1, limit: rows.length || first.limit };
    },
  });
}
