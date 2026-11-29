import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/auth/AuthContext';
import { useDiscoverBrowse } from '@/api/hooks/useDiscoverBrowse';
import { useDiscoverCategory } from '@/api/hooks/useDiscoverCategory';
import { SUWAYOMI_TIMEOUT_MS, useDiscoverSearch } from '@/api/hooks/useDiscoverSearch';
import { useSuwayomiManga } from '@/api/hooks/useSuwayomi';
import { server } from '../../mocks/server';
import { SW_SOURCES, suwayomiHandlers, swResult, type SwCall } from '../../mocks/suwayomi-discover';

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

// The real client, with every GET's per-call options recorded by path.
const mockGets: { path: string; timeoutMs: number | undefined }[] = [];
jest.mock('@/api/client', () => {
  const actual = jest.requireActual('@/api/client');
  return {
    ...actual,
    createApiClient: (...args: unknown[]) => {
      const c = actual.createApiClient(...args);
      return {
        ...c,
        get: (path: string, opts?: { timeoutMs?: number }) => {
          mockGets.push({ path, timeoutMs: opts?.timeoutMs });
          return c.get(path, opts);
        },
      };
    },
  };
});

const wrapper = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
};

const SRC = SW_SOURCES[0]!.id;
const timeoutOf = (prefix: string) => mockGets.find((g) => g.path.startsWith(prefix))?.timeoutMs;

beforeEach(() => {
  mockGets.length = 0;
  server.use(
    http.get('https://srv/api/discover/search', () =>
      HttpResponse.json({ results: [swResult(1, 'Hit')], tookMs: 1, providerErrors: [] }),
    ),
    http.get('https://srv/api/discover/browse', () =>
      HttpResponse.json({ rows: [], providerErrors: [] }),
    ),
    http.get('https://srv/api/discover/category', () =>
      HttpResponse.json({ items: [], hasMore: false }),
    ),
  );
});

// The server waits up to 20 s per source and 45 s for a chapter refresh: the
// phone must not give up at its default 30 s while the server still works.
it('Suwayomi search waits longer; other providers keep the default', async () => {
  const sw = await renderHook(
    () =>
      useDiscoverSearch({
        query: 'hit',
        contentType: 'manga',
        provider: 'suwayomi',
        sourceId: SRC,
      }),
    { wrapper },
  );
  await waitFor(() => expect(sw.result.current.data?.results).toHaveLength(1));
  expect(timeoutOf('/api/discover/search')).toBe(SUWAYOMI_TIMEOUT_MS);
  expect(SUWAYOMI_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);

  mockGets.length = 0;
  const other = await renderHook(
    () => useDiscoverSearch({ query: 'hit', contentType: 'manga', provider: 'anilist' }),
    { wrapper },
  );
  await waitFor(() => expect(other.result.current.data?.results).toHaveLength(1));
  expect(mockGets.some((g) => g.path.startsWith('/api/discover/search'))).toBe(true);
  expect(timeoutOf('/api/discover/search')).toBeUndefined();
});

it('browse and See all wait longer only for a Suwayomi source', async () => {
  const sw = await renderHook(() => useDiscoverBrowse('manga', 'suwayomi', SRC), { wrapper });
  await waitFor(() => expect(sw.result.current.isFetched).toBe(true));
  const cat = await renderHook(() => useDiscoverCategory('manga', 'suwayomi-popular', true, SRC), {
    wrapper,
  });
  await waitFor(() => expect(cat.result.current.isFetched).toBe(true));
  expect(timeoutOf('/api/discover/browse')).toBe(SUWAYOMI_TIMEOUT_MS);
  expect(timeoutOf('/api/discover/category')).toBe(SUWAYOMI_TIMEOUT_MS);

  mockGets.length = 0;
  const plain = await renderHook(() => useDiscoverBrowse('manga', 'all', null), { wrapper });
  await waitFor(() => expect(plain.result.current.isFetched).toBe(true));
  expect(timeoutOf('/api/discover/browse')).toBeUndefined();
});

it('the manga detail (which may refresh chapters) waits longer', async () => {
  const calls: SwCall[] = [];
  server.use(...suwayomiHandlers(calls));
  const detail = await renderHook(() => useSuwayomiManga(101), { wrapper });
  await waitFor(() => expect(detail.result.current.isSuccess).toBe(true));
  expect(timeoutOf('/api/suwayomi/manga/101')).toBe(SUWAYOMI_TIMEOUT_MS);
});
