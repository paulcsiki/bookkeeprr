import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/auth/AuthContext';
import { useDiscoverBrowse } from '@/api/hooks/useDiscoverBrowse';
import { useDiscoverCategory } from '@/api/hooks/useDiscoverCategory';
import { useDiscoverSearch } from '@/api/hooks/useDiscoverSearch';
import { useSuwayomiManga, useSuwayomiMatch } from '@/api/hooks/useSuwayomi';
import { server } from '../../mocks/server';
import {
  SW_SOURCES,
  candidate,
  suwayomiHandlers,
  swResult,
  type SwCall,
} from '../../mocks/suwayomi-discover';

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

const wrapper = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
};

const SRC = SW_SOURCES[0]!.id;

it('searches one Suwayomi source page by page', async () => {
  const seen: URLSearchParams[] = [];
  server.use(
    http.get('https://srv/api/discover/search', ({ request }) => {
      const qs = new URL(request.url).searchParams;
      seen.push(qs);
      const page = Number(qs.get('page') ?? '1');
      return HttpResponse.json({
        results: [swResult(page, `Hit ${page}`)],
        tookMs: 3,
        providerErrors: [],
        hasNextPage: page < 2,
      });
    }),
  );
  const { result } = await renderHook(
    () =>
      useDiscoverSearch({
        query: 'hit',
        contentType: 'manga',
        provider: 'suwayomi',
        sourceId: SRC,
      }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.data?.results).toHaveLength(1));
  expect(seen[0]!.get('sourceId')).toBe(SRC);
  expect(seen[0]!.get('page')).toBeNull();
  expect(result.current.hasNextPage).toBe(true);
  await act(async () => {
    await result.current.fetchNextPage();
  });
  await waitFor(() => expect(result.current.data?.results).toHaveLength(2));
  expect(seen[1]!.get('page')).toBe('2');
  expect(result.current.hasNextPage).toBe(false);
  expect(result.current.data?.results[0]?.suwayomi?.mangaId).toBe(1);
});

it('browse and See all send the source; browse idles without one', async () => {
  const seen: string[] = [];
  server.use(
    http.get('https://srv/api/discover/browse', ({ request }) => {
      seen.push(new URL(request.url).search);
      return HttpResponse.json({
        rows: [
          {
            id: 'suwayomi-popular',
            label: 'Popular',
            meta: 'MangaDex · EN',
            items: [swResult(5, 'Popular one')],
          },
        ],
        providerErrors: [],
      });
    }),
    http.get('https://srv/api/discover/category', ({ request }) => {
      seen.push(new URL(request.url).search);
      return HttpResponse.json({ items: [swResult(6, 'More')], hasMore: false });
    }),
  );
  const idle = await renderHook(() => useDiscoverBrowse('manga', 'suwayomi', null), { wrapper });
  const withSource = await renderHook(() => useDiscoverBrowse('manga', 'suwayomi', SRC), {
    wrapper,
  });
  await waitFor(() => expect(withSource.result.current.data?.rows).toHaveLength(1));
  expect(idle.result.current.fetchStatus).toBe('idle');
  expect(seen[0]).toContain(`provider=suwayomi&sourceId=${SRC}`);
  expect(withSource.result.current.data?.rows[0]?.items[0]?.coverUrl).toContain(
    'https://srv/api/suwayomi/thumbnail?u=',
  );
  const cat = await renderHook(() => useDiscoverCategory('manga', 'suwayomi-popular', true, SRC), {
    wrapper,
  });
  await waitFor(() => expect(cat.result.current.data?.pages).toHaveLength(1));
  expect(seen[1]).toContain(`row=suwayomi-popular&page=1&sourceId=${SRC}`);
});

it('loads the manga detail and the match candidates', async () => {
  const calls: SwCall[] = [];
  server.use(
    ...suwayomiHandlers(calls, {
      candidates: [
        {
          result: candidate('154587', 'Frieren'),
          library: { seriesId: 7, title: 'Frieren', kind: 'id' },
        },
      ],
      linkedSeries: { seriesId: 7, title: 'Frieren' },
    }),
  );
  const detail = await renderHook(() => useSuwayomiManga(101), { wrapper });
  await waitFor(() => expect(detail.result.current.data?.chapterCount).toBe(120));
  const match = await renderHook(
    () => useSuwayomiMatch({ contentType: 'manga', q: 'Frieren', sourceId: SRC, mangaId: 101 }),
    { wrapper },
  );
  await waitFor(() => expect(match.result.current.data?.candidates).toHaveLength(1));
  expect(match.result.current.data?.candidates[0]?.library?.kind).toBe('id');
  expect(match.result.current.data?.linkedSeries?.seriesId).toBe(7);
  const q = new URLSearchParams(calls.find((c) => c.path === '/api/suwayomi/match')!.search);
  expect(Object.fromEntries(q)).toEqual({
    contentType: 'manga',
    q: 'Frieren',
    sourceId: SRC,
    mangaId: '101',
  });
});
