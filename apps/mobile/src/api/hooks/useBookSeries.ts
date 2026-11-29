import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import {
  AssignMemberResponse,
  BookSeriesListResponse,
  BookSeriesDetailResponse,
  BookSeriesSummary,
  ConvertToBookSeriesResponse,
  MatchCandidatesResponse,
} from '@/api/schemas/book-series';
import type {
  BookSeriesCandidateType,
  BookSeriesContentTypeValue,
} from '@/api/schemas/book-series';

// ─── Queries ────────────────────────────────────────────────────────────────

export function useBookSeriesList(contentType?: BookSeriesContentTypeValue, enabled = true) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: enabled && state.status === 'authenticated',
    queryKey: ['book-series', 'list', contentType ?? null],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const qs = contentType ? `?contentType=${contentType}` : '';
      const raw = await client.get(`/api/book-series${qs}`);
      return BookSeriesListResponse.parse(raw);
    },
  });
}

export function useBookSeries(id: number | undefined) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated' && typeof id === 'number',
    queryKey: ['book-series', id],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.get(`/api/book-series/${id}`);
      return BookSeriesDetailResponse.parse(raw);
    },
  });
}

/**
 * Builds a Map<seriesId, bookSeriesId> by fetching the book-series list then
 * fetching each book-series detail in parallel (React Query handles caching).
 *
 * There is no dedicated /api/book-series/memberships endpoint on mobile; this
 * hook implements the equivalent by fetching details for all book-series (typically
 * a small number). Results are cached by React Query.
 *
 * Returns { memberMap, isLoading } where memberMap maps a library seriesId to the
 * bookSeriesId it belongs to. When loading, memberMap is an empty Map.
 */
export function useBookSeriesMemberMap(enabled = true) {
  const { state, signOut } = useAuth();
  const listQ = useBookSeriesList(undefined, enabled);
  // Stable while the data is: callers memoize large derivations on these.
  const bookSeriesList = useMemo(() => listQ.data?.bookSeries ?? [], [listQ.data]);

  const detailQueries = useQueries({
    queries: bookSeriesList.map((bs) => ({
      enabled: enabled && state.status === 'authenticated',
      queryKey: ['book-series', bs.id],
      queryFn: async () => {
        if (state.status !== 'authenticated') throw new Error('unauthenticated');
        const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
        const raw = await client.get(`/api/book-series/${bs.id}`);
        return BookSeriesDetailResponse.parse(raw);
      },
    })),
  });

  // `useQueries` returns a fresh array every render: key on the data instead,
  // or every render would rebuild these maps and, with them, the whole Library.
  const detailsSig = detailQueries.map((q) => `${q.dataUpdatedAt}`).join(',');
  const memberMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const dq of detailQueries) {
      if (dq.data) {
        const bookSeriesId = dq.data.id;
        for (const book of dq.data.books) {
          if (book.seriesId !== null) {
            map.set(book.seriesId, bookSeriesId);
          }
        }
      }
    }
    return map;
  }, [detailsSig]);

  const isLoading = listQ.isLoading || detailQueries.some((q) => q.isLoading && !q.data);

  // Positions ride along so a title's collection row can show "Book n".
  const positionMap = useMemo(() => {
    const map = new Map<number, number | null>();
    for (const dq of detailQueries) {
      for (const book of dq.data?.books ?? []) {
        if (book.seriesId !== null) map.set(book.seriesId, book.position);
      }
    }
    return map;
  }, [detailsSig]);

  return { memberMap, positionMap, isLoading, bookSeriesList };
}

/** A title's collection as the Settings row shows it. */
export type TitleCollection = { id: number; name: string; position: number | null };

/**
 * Which collection a title is in. Reads `bookSeries` from the series detail
 * (newer servers); when the field is absent (older servers) falls back to the
 * member map, which fetches every collection's detail. `contentTypeOk` false
 * (manga, comics, light novels) disables both.
 */
export function useTitleCollection(
  seriesId: number,
  fromDetail: TitleCollection | null | undefined,
  contentTypeOk: boolean,
): { collection: TitleCollection | null; isLoading: boolean } {
  const fallback = useBookSeriesMemberMap(contentTypeOk && fromDetail === undefined);
  if (!contentTypeOk) return { collection: null, isLoading: false };
  if (fromDetail !== undefined) {
    return {
      collection: fromDetail
        ? { id: fromDetail.id, name: fromDetail.name, position: fromDetail.position }
        : null,
      isLoading: false,
    };
  }
  const bsId = fallback.memberMap.get(seriesId);
  const bs = bsId !== undefined ? fallback.bookSeriesList.find((b) => b.id === bsId) : undefined;
  return {
    collection: bs
      ? { id: bs.id, name: bs.name, position: fallback.positionMap.get(seriesId) ?? null }
      : null,
    isLoading: fallback.isLoading,
  };
}

export type CandidatesRequest =
  | { contentType: BookSeriesContentTypeValue; seriesIds: number[] }
  | { contentType: BookSeriesContentTypeValue; query: string };

/**
 * POST /api/book-series/match-candidates (admin): provider sagas for a
 * selection (`seriesIds`) or a free-text `query`. A POST, but read-only, so it
 * is a query keyed on the request. Kept outside the ['book-series'] key so a
 * collection write does not re-run the (slow) provider lookups.
 */
export function useMatchCandidates(req: CandidatesRequest | null) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated' && req !== null,
    queryKey: ['book-series-candidates', req],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      if (state.status !== 'authenticated' || !req) throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.post('/api/book-series/match-candidates', req, {
        timeoutMs: 60_000,
      });
      return MatchCandidatesResponse.parse(raw);
    },
  });
}

// ─── Mutations ───────────────────────────────────────────────────────────────

export function invalidateBookSeries(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['book-series'] });
  qc.invalidateQueries({ queryKey: ['library'] });
  qc.invalidateQueries({ queryKey: ['series'] });
}

/**
 * POST /api/book-series/{id}/members — assign a library series to a book series.
 * body: { seriesId, position? }. Assign means move: the response's `moved`
 * lists the collections the title left (empty on older servers).
 */
export function useAssignToBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      bookSeriesId,
      seriesId,
      position,
    }: {
      bookSeriesId: number;
      seriesId: number;
      position?: number | null;
    }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const body: Record<string, unknown> = { seriesId };
      if (position !== undefined) body.position = position;
      const raw = await client.post(`/api/book-series/${bookSeriesId}/members`, body);
      return AssignMemberResponse.parse(raw);
    },
    onSuccess: () => invalidateBookSeries(qc),
  });
}

/**
 * DELETE /api/book-series/{id}/members/{seriesId} — unassign a library series.
 */
export function useRemoveFromBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ bookSeriesId, seriesId }: { bookSeriesId: number; seriesId: number }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return client.delete(`/api/book-series/${bookSeriesId}/members/${seriesId}`);
    },
    onSuccess: () => invalidateBookSeries(qc),
  });
}

/**
 * POST /api/book-series/{id}/refresh — trigger detection refresh for all members.
 */
export function useRefreshBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ bookSeriesId }: { bookSeriesId: number }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return client.post(`/api/book-series/${bookSeriesId}/refresh`, {});
    },
    onSuccess: () => invalidateBookSeries(qc),
  });
}

/** POST /api/book-series — create an empty manual collection. */
export function useCreateBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { name: string; contentType: BookSeriesContentTypeValue }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.post('/api/book-series', { ...body, name: body.name.trim() });
      return BookSeriesSummary.parse(raw);
    },
    onSuccess: () => invalidateBookSeries(qc),
  });
}

/** A batch add that stopped part way: how many titles went in first. */
export class PartialAssignError extends Error {
  constructor(
    public readonly added: number,
    public override readonly cause: unknown,
  ) {
    super('assign stopped part way');
  }
}

/**
 * Add titles: POST /api/book-series/{id}/members once per title, in order,
 * stopping at the first failure (a PartialAssignError says how many went in).
 * Invalidates once after the batch, success or not.
 */
export function useAssignManyToBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      bookSeriesId,
      titles,
    }: {
      bookSeriesId: number;
      titles: { seriesId: number; position?: number | null }[];
    }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      let added = 0;
      let moved = 0;
      for (const { seriesId, position } of titles) {
        const body: Record<string, unknown> = { seriesId };
        if (position !== undefined) body.position = position;
        try {
          const raw = await client.post(`/api/book-series/${bookSeriesId}/members`, body);
          moved += AssignMemberResponse.parse(raw).moved.length > 0 ? 1 : 0;
        } catch (err) {
          throw new PartialAssignError(added, err);
        }
        added += 1;
      }
      return { added, moved };
    },
    onSettled: () => invalidateBookSeries(qc),
  });
}

/** PATCH /api/book-series/{id} — only the changed name / description / cover. */
export function useUpdateBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      bookSeriesId,
      patch,
    }: {
      bookSeriesId: number;
      patch: { name?: string; description?: string | null; coverUrl?: string | null };
    }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return client.patch(`/api/book-series/${bookSeriesId}`, patch);
    },
    onSuccess: () => invalidateBookSeries(qc),
  });
}

/** DELETE /api/book-series/{id} — the collection goes; its titles stay. */
export function useDeleteBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ bookSeriesId }: { bookSeriesId: number }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return client.delete(`/api/book-series/${bookSeriesId}`);
    },
    onSuccess: (_d, { bookSeriesId }) => {
      // Leave the deleted detail alone: removing or refetching it (a 404)
      // would flash "Couldn't load" on the page while it pops. Its cache entry
      // is garbage-collected once nothing observes it.
      qc.invalidateQueries({
        queryKey: ['book-series'],
        predicate: (q) => q.queryKey[1] !== bookSeriesId,
      });
      qc.invalidateQueries({ queryKey: ['library'] });
      qc.invalidateQueries({ queryKey: ['series'] });
    },
  });
}

/**
 * POST /api/book-series/convert — standalone titles into a collection, from a
 * provider candidate or a manual name.
 */
export function useConvertToBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      body:
        | { seriesIds: number[]; candidate: BookSeriesCandidateType }
        | { seriesIds: number[]; manualName: string },
    ) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.post('/api/book-series/convert', body, { timeoutMs: 60_000 });
      return ConvertToBookSeriesResponse.parse(raw);
    },
    onSuccess: () => invalidateBookSeries(qc),
  });
}

/** POST /api/book-series/{id}/match — stamp a collection with a provider saga. */
export function useMatchBookSeries() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      bookSeriesId,
      candidate,
    }: {
      bookSeriesId: number;
      candidate: BookSeriesCandidateType;
    }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.post(
        `/api/book-series/${bookSeriesId}/match`,
        { candidate },
        { timeoutMs: 60_000 },
      );
      return BookSeriesDetailResponse.parse(raw);
    },
    onSuccess: () => invalidateBookSeries(qc),
  });
}
