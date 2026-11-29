/**
 * Saving a metadata key, the search-provider toggles, FlareSolverr or the
 * Discover settings, or the Suwayomi connection refetches Discover's sources, browse, category and search
 * queries (5 minute staleTime), so Discover stops saying a source is missing.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { useAuth, AuthProvider } from '@/auth/AuthContext';
import { useSaveKeySetting } from '@/api/hooks/useKeySetting';
import { useSaveSearchProviders } from '@/api/hooks/useSaveSearchProviders';
import { useSaveFlaresolverr } from '@/api/hooks/useSaveFlaresolverr';
import { useSaveDiscover } from '@/api/hooks/useSaveDiscover';
import { useSaveSuwayomiSettings } from '@/api/hooks/useSuwayomi';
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

beforeEach(() => {
  server.use(http.put('https://srv/api/settings/:name', () => HttpResponse.json({ ok: true })));
});

const cases: [string, () => { mutateAsync: (v: never) => Promise<unknown> }, unknown][] = [
  [
    'metadata key',
    () => useSaveKeySetting('/api/settings/comicvine', '/api/settings/comicvine', 'apiKey'),
    'k',
  ],
  ['search providers', () => useSaveSearchProviders(), {}],
  ['FlareSolverr', () => useSaveFlaresolverr(), {}],
  ['Discover settings', () => useSaveDiscover(), {}],
  // The sources block and the preferred ranks come from the Suwayomi setting.
  ['Suwayomi connection and preferred sources', () => useSaveSuwayomiSettings(), {}],
];

it.each(cases)('%s save refetches Discover', async (_name, useHook, body) => {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => ({ auth: useAuth(), m: useHook() }), { wrapper });
  await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
  await act(async () => {
    await result.current.m.mutateAsync(body as never);
  });
  for (const key of [
    'discover-sources',
    'discover-browse',
    'discover-category',
    'discover-search',
  ]) {
    expect(spy).toHaveBeenCalledWith({ queryKey: [key] });
  }
});
