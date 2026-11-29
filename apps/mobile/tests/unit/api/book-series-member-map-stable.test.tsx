import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { http, HttpResponse } from 'msw';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useBookSeriesMemberMap } from '@/api/hooks/useBookSeries';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

describe('useBookSeriesMemberMap', () => {
  it('keeps the same maps across renders while the data has not changed', async () => {
    server.use(
      http.get('https://srv/api/book-series', () => HttpResponse.json({ bookSeries: [] })),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
    const { result, rerender } = await renderHook(() => useBookSeriesMemberMap(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const first = result.current;
    await rerender({});
    await rerender({});
    // The Library memoizes its whole item list on these: a new Map or array per
    // render rebuilt every row (1500 series) on each unrelated state change.
    expect(result.current.memberMap).toBe(first.memberMap);
    expect(result.current.positionMap).toBe(first.positionMap);
    expect(result.current.bookSeriesList).toBe(first.bookSeriesList);
  });

  const summary = (id: number, name: string) => ({
    id,
    name,
    contentType: 'ebook',
    coverUrl: null,
    totalBooks: 2,
    memberCount: 2,
    source: 'manual',
  });
  const detail = (id: number, name: string, seriesIds: number[]) => ({
    ...summary(id, name),
    description: null,
    books: seriesIds.map((seriesId, i) => ({
      position: i + 1,
      title: `Book ${seriesId}`,
      externalRef: null,
      coverUrl: null,
      seriesId,
      owned: true,
    })),
  });

  it('still updates when a collection gains a member, or a new collection appears', async () => {
    let list = [summary(1, 'Mistborn')];
    let members = [10];
    server.use(
      http.get('https://srv/api/book-series', () => HttpResponse.json({ bookSeries: list })),
      http.get('https://srv/api/book-series/1', () =>
        HttpResponse.json(detail(1, 'Mistborn', members)),
      ),
      http.get('https://srv/api/book-series/2', () =>
        HttpResponse.json(detail(2, 'Stormlight', [30])),
      ),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
    const { result } = await renderHook(() => useBookSeriesMemberMap(), { wrapper });
    await waitFor(() => expect(result.current.memberMap.get(10)).toBe(1));
    const before = result.current.memberMap;
    expect(result.current.memberMap.has(11)).toBe(false);

    // A series joins the collection: the detail query refetches.
    members = [10, 11];
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['book-series', 1] });
    });
    await waitFor(() => expect(result.current.memberMap.get(11)).toBe(1));
    expect(result.current.memberMap).not.toBe(before);
    expect(result.current.positionMap.get(11)).toBe(2);

    // A new collection is created.
    list = [summary(1, 'Mistborn'), summary(2, 'Stormlight')];
    const listBefore = result.current.bookSeriesList;
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['book-series'] });
    });
    await waitFor(() => expect(result.current.memberMap.get(30)).toBe(2));
    expect(result.current.bookSeriesList).not.toBe(listBefore);
    expect(result.current.bookSeriesList).toHaveLength(2);
  });
});
