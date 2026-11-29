import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { useLibrarySearch, librarySearchTerm } from '@/api/hooks/useLibrarySearch';
import { useDiscoverSearch } from '@/api/hooks/useDiscoverSearch';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';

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

const wrapper = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
};

describe('useLibrarySearch', () => {
  it('sends the Bearer token and q, maps long-form content types', async () => {
    let seen: { auth: string | null; q: string | null } = { auth: null, q: null };
    server.use(
      http.get('https://srv/api/library/search', ({ request }) => {
        const url = new URL(request.url);
        seen = { auth: request.headers.get('authorization'), q: url.searchParams.get('q') };
        return HttpResponse.json({
          query: 'solo',
          series: [
            {
              id: 1,
              title: 'Solo Leveling',
              contentType: 'light_novel',
              coverUrl: null,
              author: 'Chugong',
              matchedField: 'title',
              matchedText: 'Solo Leveling',
              owned: 18,
              total: 18,
              groupId: null,
              groupName: null,
              progressPercent: 34,
              resume: { readableKey: 'page:file:42', position: 0.34 },
            },
          ],
          collections: [
            {
              id: 3,
              name: 'The Old Kingdom',
              contentType: 'audiobook',
              coverUrl: null,
              author: 'Garth Nix',
              matchedField: 'author',
              matchedText: 'Garth Nix',
              memberCount: 4,
              totalBooks: 6,
            },
          ],
          groups: [
            { id: 2, name: 'Book club', path: 'Book club', seriesCount: 4, subgroupCount: 0 },
          ],
        });
      }),
    );
    const { result } = await renderHook(() => useLibrarySearch('  solo '), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(seen).toEqual({ auth: 'Bearer t', q: 'solo' });
    expect(result.current.data?.series[0]?.contentType).toBe('novel');
    expect(result.current.data?.collections[0]?.contentType).toBe('audio');
    expect(result.current.data?.groups[0]?.name).toBe('Book club');
  });

  it('does not query for a blank term', async () => {
    const hit = jest.fn();
    server.use(
      http.get('https://srv/api/library/search', () => {
        hit();
        return HttpResponse.json({ query: '', series: [], collections: [], groups: [] });
      }),
    );
    const { result } = await renderHook(() => useLibrarySearch('   '), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
    expect(hit).not.toHaveBeenCalled();
  });

  it('trims and caps the term at 100 characters', () => {
    expect(librarySearchTerm(`  ${'a'.repeat(120)} `)).toHaveLength(100);
  });
});

describe('useDiscoverSearch providerErrors', () => {
  it('sends contentType in the API form and parses providerErrors', async () => {
    let contentType: string | null = null;
    server.use(
      http.get('https://srv/api/discover/search', ({ request }) => {
        contentType = new URL(request.url).searchParams.get('contentType');
        return HttpResponse.json({
          results: [],
          tookMs: 12,
          providerErrors: [
            { provider: 'anilist', contentType: 'light_novel', message: 'timed out' },
          ],
        });
      }),
    );
    const { result } = await renderHook(
      () => useDiscoverSearch({ query: 'vinland', contentType: 'novel' }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(contentType).toBe('light_novel');
    expect(result.current.data?.providerErrors).toEqual([
      { provider: 'anilist', contentType: 'light_novel', message: 'timed out' },
    ]);
  });

  it('defaults providerErrors to [] on older servers', async () => {
    server.use(
      http.get('https://srv/api/discover/search', () =>
        HttpResponse.json({ results: [], tookMs: 3 }),
      ),
    );
    const { result } = await renderHook(
      () => useDiscoverSearch({ query: 'x', contentType: 'all' }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.providerErrors).toEqual([]);
  });
});

describe('useDiscoverSearch provider filter', () => {
  it('asks only the chosen provider', async () => {
    let qs = '';
    server.use(
      http.get('https://srv/api/discover/search', ({ request }) => {
        qs = new URL(request.url).search;
        return HttpResponse.json({ results: [], tookMs: 1 });
      }),
    );
    const { result } = await renderHook(
      () => useDiscoverSearch({ query: 'frieren', contentType: 'manga', provider: 'mangadex' }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const p = new URLSearchParams(qs);
    expect(p.get('provider')).toBe('mangadex');
    expect(p.get('contentType')).toBe('manga');
  });
});
