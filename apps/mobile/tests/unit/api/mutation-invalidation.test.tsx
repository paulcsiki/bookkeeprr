/**
 * Mutations refetch every screen that shows what they changed.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { useAuth, AuthProvider } from '@/auth/AuthContext';
import { ApiError } from '@/api/client';
import { useDeleteSeries, useUpdateSeries } from '@/api/hooks/useSeriesDetail';
import { useAddSeries } from '@/api/hooks/useAddSeries';
import { manualGrabErrorMessage, useManualGrab } from '@/api/hooks/useManualGrab';
import { useDeleteIndexer } from '@/api/hooks/useDeleteIndexer';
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
  server.use(
    http.patch('https://srv/api/series/:id', () => HttpResponse.json({ id: 5 })),
    http.delete('https://srv/api/series/:id', () => new HttpResponse(null, { status: 204 })),
    http.post('https://srv/api/series', () => HttpResponse.json({ id: 5 }, { status: 201 })),
    http.post('https://srv/api/series/:id/manual-grab', () =>
      HttpResponse.json({ downloadId: 1, releaseId: 2, status: 'queued' }, { status: 201 }),
    ),
    http.delete('https://srv/api/indexers/:id', () => HttpResponse.json({ ok: true })),
  );
});

async function run<T>(useHook: () => { mutateAsync: (v: T) => Promise<unknown> }, vars: T) {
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
    await result.current.m.mutateAsync(vars);
  });
  return spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
}

it('a series settings change refreshes the calendar and Home', async () => {
  const keys = await run(() => useUpdateSeries(5), { monitoring: 'none' as const });
  expect(keys).toEqual(expect.arrayContaining(['["calendar"]', '["dashboard"]']));
});

it('deleting a series refreshes the calendar and Home', async () => {
  const keys = await run(() => useDeleteSeries(5), false);
  expect(keys).toEqual(expect.arrayContaining(['["calendar"]', '["dashboard"]']));
});

it('adding a series refreshes the calendar', async () => {
  const keys = await run(() => useAddSeries(), { contentType: 'manga' });
  expect(keys).toEqual(expect.arrayContaining(['["calendar"]', '["dashboard"]']));
});

it('a manual grab refreshes the series tiles and stored releases', async () => {
  const keys = await run(() => useManualGrab(), { seriesId: 5, magnet: 'magnet:?xt=urn:btih:a' });
  expect(keys).toEqual(
    expect.arrayContaining(['["downloads"]', '["series",5]', '["series-releases",5]']),
  );
  expect(keys).not.toContain('["activity"]');
});

it('deleting an indexer refreshes downloads and stored releases', async () => {
  const keys = await run(() => useDeleteIndexer(), 3);
  expect(keys).toEqual(
    expect.arrayContaining(['["indexers"]', '["downloads"]', '["series-releases"]']),
  );
});

describe('manual grab errors', () => {
  it('passes the server wording through for 400/409/502', () => {
    const msg = 'qBittorrent rejected the torrent: bad hash';
    for (const status of [400, 409, 502]) {
      expect(manualGrabErrorMessage(new ApiError(status, { error: msg }, 'x'))).toBe(msg);
    }
  });

  it('403 is a permission error and the fallback has no em dash', () => {
    expect(manualGrabErrorMessage(new ApiError(403, { message: 'admin only' }, 'x'))).toBe(
      'Only admins can add downloads.',
    );
    expect(manualGrabErrorMessage(new Error('x'))).not.toMatch(/—/);
  });
});
