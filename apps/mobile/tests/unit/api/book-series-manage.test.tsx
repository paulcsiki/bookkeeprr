// Collection management hooks (create, edit, delete, assign-or-move,
// candidates, convert, match): request shapes, response parsing and the
// invalidation set. Plus the pure helpers behind the collection UI.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import React from 'react';
import { AuthProvider } from '@/auth/AuthContext';
import { ApiError } from '@/api/client';
import { SeriesDetail } from '@/api/schemas';
import { AssignMemberResponse } from '@/api/schemas/book-series';
import type { BookSeriesCandidateType } from '@/api/schemas/book-series';
import {
  useAssignManyToBookSeries,
  useAssignToBookSeries,
  PartialAssignError,
  useConvertToBookSeries,
  useCreateBookSeries,
  useDeleteBookSeries,
  useMatchBookSeries,
  useMatchCandidates,
  useUpdateBookSeries,
} from '@/api/hooks/useBookSeries';
import {
  ADMIN_ONLY,
  candidateFacts,
  collectionErrorMessage,
  collectionTypeOf,
  editPatch,
  identityConflictId,
  parsePosition,
  positionFor,
} from '@/features/collections/model';
import { collectionRowValue } from '@/features/collections/CollectionSetting';
import { candidatesRequest, stepsFor } from '@/screens/library/CollectionMatch';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const WAIT = { timeout: 5000 } as const;

function setup() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = jest.spyOn(qc, 'invalidateQueries');
  function wrapper({ children }: { children: ReactNode }) {
    return React.createElement(
      AuthProvider,
      null,
      React.createElement(QueryClientProvider, { client: qc }, children),
    );
  }
  return { qc, invalidate, wrapper };
}

function mockFetch(body: unknown, status = 200): jest.Mock {
  const mock = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = mock;
  return mock;
}

function call(m: jest.Mock, i = 0): { url: string; method: string; body: unknown } {
  const [url, init] = m.mock.calls[i] as [string, RequestInit & { method: string }];
  return { url, method: init.method, body: init.body ? JSON.parse(init.body as string) : null };
}

function invalidatedKeys(spy: jest.SpyInstance): unknown[] {
  return spy.mock.calls.map((c) => (c[0] as { queryKey: unknown }).queryKey);
}

const detail = {
  id: 3,
  name: 'Saga',
  contentType: 'ebook',
  coverUrl: null,
  totalBooks: 3,
  memberCount: 1,
  source: 'manual',
  description: null,
  books: [],
};

const candidate: BookSeriesCandidateType = {
  source: 'openlibrary',
  contentType: 'ebook',
  externalId: 'OL1W',
  name: 'The Saga',
  coverUrl: null,
  description: 'A saga.',
  totalBooks: 12,
  entries: [
    { position: 1, title: 'The First Book', externalRef: null, coverUrl: null },
    { position: 2, title: 'Second: Book!', externalRef: null, coverUrl: null },
  ],
  matchedSeriesIds: [1, 2, 3, 4],
};

describe('schemas', () => {
  it('parses `moved` on the members POST response, defaulting to [] for older servers', () => {
    expect(
      AssignMemberResponse.parse({ ...detail, moved: [{ fromBookSeriesId: 9 }] }).moved,
    ).toEqual([{ fromBookSeriesId: 9 }]);
    expect(AssignMemberResponse.parse(detail).moved).toEqual([]);
  });

  const series = {
    id: 5,
    title: 'Book',
    contentType: 'ebook',
    coverUrl: null,
    monitored: true,
    volumes: 1,
    downloaded: 1,
    description: null,
    author: null,
    startYear: null,
    volumesList: [],
  };
  it('parses the optional bookSeries on the series detail', () => {
    const withIt = SeriesDetail.parse({
      ...series,
      bookSeries: { id: 2, name: 'Saga', position: 3, linkSource: 'manual' },
    });
    expect(withIt.bookSeries).toEqual({ id: 2, name: 'Saga', position: 3, linkSource: 'manual' });
    expect(SeriesDetail.parse({ ...series, bookSeries: null }).bookSeries).toBeNull();
    // Older servers (and non-collection types) omit it.
    expect(SeriesDetail.parse(series).bookSeries).toBeUndefined();
  });
});

describe('collection hooks', () => {
  it('create POSTs { name, contentType } and invalidates the collection set', async () => {
    const f = mockFetch({
      id: 8,
      name: 'New',
      contentType: 'audiobook',
      coverUrl: null,
      totalBooks: null,
      memberCount: 0,
      source: 'manual',
    });
    const { wrapper, invalidate } = setup();
    const { result } = await renderHook(() => useCreateBookSeries(), { wrapper });
    let out: unknown;
    await act(async () => {
      out = await result.current.mutateAsync({ name: '  New ', contentType: 'audiobook' });
    });
    expect(call(f)).toEqual({
      url: 'https://srv/api/book-series',
      method: 'POST',
      body: { name: 'New', contentType: 'audiobook' },
    });
    expect((out as { id: number }).id).toBe(8);
    expect(invalidatedKeys(invalidate)).toEqual(
      expect.arrayContaining([['book-series'], ['library'], ['series']]),
    );
  });

  it('edit PATCHes only the given fields', async () => {
    const f = mockFetch({ ...detail });
    const { wrapper, invalidate } = setup();
    const { result } = await renderHook(() => useUpdateBookSeries(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ bookSeriesId: 3, patch: { name: 'Renamed' } });
    });
    expect(call(f)).toEqual({
      url: 'https://srv/api/book-series/3',
      method: 'PATCH',
      body: { name: 'Renamed' },
    });
    expect(invalidatedKeys(invalidate)).toEqual(expect.arrayContaining([['book-series']]));
  });

  it('delete DELETEs the collection and leaves its cached detail alone while the page pops', async () => {
    const f = mockFetch({ ok: true });
    const { wrapper, qc, invalidate } = setup();
    qc.setQueryData(['book-series', 3], detail);
    const { result } = await renderHook(() => useDeleteBookSeries(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ bookSeriesId: 3 });
    });
    expect(call(f)).toEqual({ url: 'https://srv/api/book-series/3', method: 'DELETE', body: null });
    // Kept and not marked stale: a refetch would 404 and flash "not found".
    expect(qc.getQueryData(['book-series', 3])).toEqual(detail);
    expect(qc.getQueryState(['book-series', 3])?.isInvalidated).toBe(false);
    expect(invalidatedKeys(invalidate)).toEqual(
      expect.arrayContaining([['book-series'], ['library']]),
    );
  });

  it('assign POSTs { seriesId, position } and returns `moved`', async () => {
    const f = mockFetch({ ...detail, moved: [{ fromBookSeriesId: 7 }] });
    const { wrapper, invalidate } = setup();
    const { result } = await renderHook(() => useAssignToBookSeries(), { wrapper });
    let out: { moved: { fromBookSeriesId: number }[] } | undefined;
    await act(async () => {
      out = await result.current.mutateAsync({ bookSeriesId: 3, seriesId: 5, position: 2 });
    });
    expect(call(f)).toEqual({
      url: 'https://srv/api/book-series/3/members',
      method: 'POST',
      body: { seriesId: 5, position: 2 },
    });
    expect(out?.moved).toEqual([{ fromBookSeriesId: 7 }]);
    expect(invalidatedKeys(invalidate)).toEqual(expect.arrayContaining([['series']]));
  });

  it('add titles POSTs each title in order and invalidates once after the batch', async () => {
    const f = mockFetch({ ...detail, moved: [] });
    const { wrapper, invalidate } = setup();
    const { result } = await renderHook(() => useAssignManyToBookSeries(), { wrapper });
    let out: { added: number; moved: number } | undefined;
    await act(async () => {
      out = await result.current.mutateAsync({
        bookSeriesId: 3,
        titles: [{ seriesId: 5, position: 1 }, { seriesId: 6 }],
      });
    });
    expect(f).toHaveBeenCalledTimes(2);
    expect(call(f, 0).body).toEqual({ seriesId: 5, position: 1 });
    expect(call(f, 1).body).toEqual({ seriesId: 6 });
    expect(out).toEqual({ added: 2, moved: 0 });
    const bookSeriesCalls = invalidatedKeys(invalidate).filter(
      (k) => JSON.stringify(k) === JSON.stringify(['book-series']),
    );
    expect(bookSeriesCalls).toHaveLength(1);
  });

  it('add titles stops at the first failure and says how many went in', async () => {
    const f = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ...detail, moved: [] }),
      })
      .mockResolvedValueOnce({ ok: false, status: 422, json: async () => ({ error: 'nope' }) });
    (globalThis as unknown as { fetch: jest.Mock }).fetch = f;
    const { wrapper, invalidate } = setup();
    const { result } = await renderHook(() => useAssignManyToBookSeries(), { wrapper });
    let caught: unknown;
    await act(async () => {
      await result.current
        .mutateAsync({
          bookSeriesId: 3,
          titles: [{ seriesId: 5 }, { seriesId: 6 }, { seriesId: 7 }],
        })
        .catch((e: unknown) => {
          caught = e;
        });
    });
    expect(f).toHaveBeenCalledTimes(2);
    expect(caught).toBeInstanceOf(PartialAssignError);
    expect((caught as PartialAssignError).added).toBe(1);
    expect(invalidatedKeys(invalidate)).toEqual(expect.arrayContaining([['book-series']]));
  });

  it('candidates POSTs exactly one of seriesIds / query', async () => {
    const f = mockFetch({ candidates: [candidate] });
    const { wrapper } = setup();
    const { result } = await renderHook(
      () => useMatchCandidates({ contentType: 'ebook', seriesIds: [1, 2] }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true), WAIT);
    expect(call(f)).toEqual({
      url: 'https://srv/api/book-series/match-candidates',
      method: 'POST',
      body: { contentType: 'ebook', seriesIds: [1, 2] },
    });
    expect(result.current.data?.candidates[0]?.externalId).toBe('OL1W');
  });

  it('candidates does not run without a request', async () => {
    const f = mockFetch({ candidates: [] });
    const { wrapper } = setup();
    await renderHook(() => useMatchCandidates(null), { wrapper });
    await new Promise((r) => setTimeout(r, 50));
    expect(f).not.toHaveBeenCalled();
  });

  it('convert POSTs the candidate or the manual name', async () => {
    const f = mockFetch({ bookSeriesId: 12, merged: false, moved: [] });
    const { wrapper, invalidate } = setup();
    const { result } = await renderHook(() => useConvertToBookSeries(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ seriesIds: [1, 2], candidate });
    });
    await act(async () => {
      await result.current.mutateAsync({ seriesIds: [1], manualName: 'Mine' });
    });
    expect(call(f, 0)).toEqual({
      url: 'https://srv/api/book-series/convert',
      method: 'POST',
      body: { seriesIds: [1, 2], candidate },
    });
    expect(call(f, 1).body).toEqual({ seriesIds: [1], manualName: 'Mine' });
    expect(invalidatedKeys(invalidate)).toEqual(expect.arrayContaining([['book-series']]));
  });

  it('match POSTs { candidate } to the collection', async () => {
    const f = mockFetch({ ...detail, name: 'The Saga', source: 'openlibrary' });
    const { wrapper } = setup();
    const { result } = await renderHook(() => useMatchBookSeries(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ bookSeriesId: 3, candidate });
    });
    expect(call(f)).toEqual({
      url: 'https://srv/api/book-series/3/match',
      method: 'POST',
      body: { candidate },
    });
  });
});

describe('collection helpers', () => {
  it('formats the candidate facts line', () => {
    expect(candidateFacts(candidate, 5)).toBe('12 books · matches 4 of 5');
    expect(candidateFacts(candidate, 0)).toBe('12 books');
    expect(candidateFacts({ ...candidate, contentType: 'audiobook', totalBooks: 1 }, 0)).toBe(
      '1 audiobook',
    );
    expect(candidateFacts({ ...candidate, totalBooks: null, entries: [] }, 2)).toBe(
      'matches 4 of 2',
    );
  });

  it('only collection types get collection UI', () => {
    expect(collectionTypeOf('ebook')).toBe('ebook');
    expect(collectionTypeOf('audio')).toBe('audiobook');
    expect(collectionTypeOf('manga')).toBeNull();
    expect(collectionTypeOf('comic')).toBeNull();
    expect(collectionTypeOf('novel')).toBeNull();
  });

  it('edit patches carry only what changed, blanks clear', () => {
    const base = { name: 'A', description: 'd', coverUrl: '' };
    expect(editPatch(base, base)).toEqual({});
    expect(editPatch(base, { ...base, name: ' B ' })).toEqual({ name: 'B' });
    expect(editPatch(base, { ...base, description: '' })).toEqual({ description: null });
    expect(editPatch(base, { ...base, coverUrl: 'https://x/c.jpg' })).toEqual({
      coverUrl: 'https://x/c.jpg',
    });
  });

  it('parses the position field', () => {
    expect(parsePosition('')).toBeNull();
    expect(parsePosition('2.5')).toBe(2.5);
    expect(parsePosition('x')).toBe('invalid');
  });

  it('matches positions by loose title', () => {
    expect(positionFor('second book', candidate.entries)).toBe(2);
    expect(positionFor('Unknown', candidate.entries)).toBeNull();
  });

  it('row value names the collection and the book number', () => {
    expect(collectionRowValue(null)).toBe('None');
    expect(collectionRowValue({ id: 1, name: 'Saga', position: 3 })).toBe('Saga · Book 3');
    expect(collectionRowValue({ id: 1, name: 'Saga', position: null })).toBe('Saga');
  });

  it('error copy: 403 is the admin line; message ?? error otherwise', () => {
    expect(collectionErrorMessage(new ApiError(403, { message: 'Forbidden' }, 'x'), 'f')).toBe(
      ADMIN_ONLY,
    );
    expect(
      collectionErrorMessage(new ApiError(422, { error: 'content type mismatch' }, 'x'), 'f'),
    ).toBe('content type mismatch');
    expect(
      collectionErrorMessage(new ApiError(404, { message: 'Gone', error: 'e' }, 'x'), 'f'),
    ).toBe('Gone');
    expect(collectionErrorMessage(new ApiError(400, { error: '[zod dump]' }, 'x'), 'f')).toBe('f');
    expect(collectionErrorMessage(new Error('boom'), 'f')).toBe('f');
  });

  it('reads the existing collection from a match 409 only', () => {
    expect(
      identityConflictId(new ApiError(409, { error: 'x', existingBookSeriesId: 7 }, 'x')),
    ).toBe(7);
    expect(identityConflictId(new ApiError(409, { error: 'x' }, 'x'))).toBeNull();
    expect(identityConflictId(new ApiError(422, { existingBookSeriesId: 7 }, 'x'))).toBeNull();
    expect(identityConflictId(new Error('x'))).toBeNull();
  });

  it('steps per mode and the candidates request', () => {
    expect(stepsFor('convert')).toEqual(['titles', 'match', 'confirm']);
    expect(stepsFor('match')).toEqual(['match', 'confirm']);
    expect(stepsFor('add')).toEqual(['titles', 'confirm']);
    const conv = { mode: 'convert' as const, contentType: 'ebook' as const };
    expect(candidatesRequest(conv, [1, 2], undefined, '')).toEqual({
      contentType: 'ebook',
      seriesIds: [1, 2],
    });
    expect(candidatesRequest(conv, [1], undefined, ' saga ')).toEqual({
      contentType: 'ebook',
      query: 'saga',
    });
    expect(candidatesRequest(conv, [], undefined, '')).toBeNull();
    const m = { mode: 'match' as const, contentType: 'ebook' as const, bookSeriesId: 3 };
    const empty = { ...detail, contentType: 'ebook' as const, source: 'manual' as const };
    expect(candidatesRequest(m, [], empty, '')).toEqual({ contentType: 'ebook', query: 'Saga' });
    expect(
      candidatesRequest(
        m,
        [],
        {
          ...empty,
          books: [
            {
              position: 1,
              title: 'a',
              externalRef: null,
              coverUrl: null,
              owned: true,
              seriesId: 4,
            },
          ],
        },
        '',
      ),
    ).toEqual({ contentType: 'ebook', seriesIds: [4] });
  });
});
