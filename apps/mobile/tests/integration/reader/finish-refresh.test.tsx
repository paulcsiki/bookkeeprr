import { renderHook, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/auth/AuthContext';
import { useReadingProgress } from '@/api/hooks/useReadingProgress';
import { server } from '../../mocks/server';

// A finished read changes what the series screen offers next (its Read button
// moves on to the next volume or chapter), so once the server has the finish
// the series, library and continue-reading caches must refetch. Before this,
// "Back to series" after finishing still offered the finished volume.

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
      userId: 1,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const BASE = 'https://srv';

afterEach(async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const spy = jest.spyOn(qc, 'invalidateQueries');
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
  }
  return { spy, Wrapper };
}

function invalidatedKeys(spy: jest.SpyInstance): unknown[] {
  return spy.mock.calls.map((c) => (c[0] as { queryKey?: unknown } | undefined)?.queryKey);
}

describe('useReadingProgress: finished reads refresh the series', () => {
  it('invalidates the series, library and continue-reading after the finish lands', async () => {
    let puts = 0;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request }) => {
        puts += 1;
        const body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          readableKey: 'page:file:42',
          position: body.position,
          locator: body.locator,
          finished: true,
        });
      }),
    );
    const { spy, Wrapper } = setup();
    const { result } = await renderHook(
      () =>
        useReadingProgress('page:file:42', {
          seriesId: 7,
          volumeId: 3,
          contentType: 'manga',
          debounceMs: 100_000,
        }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current).not.toBeNull());
    result.current.commit(1, { page: 199 });

    await waitFor(() => expect(invalidatedKeys(spy)).toContainEqual(['series', 7]));
    expect(puts).toBe(1);
    expect(invalidatedKeys(spy)).toContainEqual(['series-chapters', 7]);
    expect(invalidatedKeys(spy)).toContainEqual(['library']);
    expect(invalidatedKeys(spy)).toContainEqual(['continue-reading']);
  });

  it('leaves the caches alone for an unfinished save', async () => {
    let puts = 0;
    server.use(
      http.put(`${BASE}/api/reader/progress/:key`, async ({ request }) => {
        puts += 1;
        const body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          readableKey: 'page:file:42',
          position: body.position,
          locator: body.locator,
          finished: false,
        });
      }),
    );
    const { spy, Wrapper } = setup();
    const { result } = await renderHook(
      () =>
        useReadingProgress('page:file:42', {
          seriesId: 7,
          volumeId: 3,
          contentType: 'manga',
          debounceMs: 100_000,
        }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current).not.toBeNull());
    result.current.commit(0.5, { page: 100 });
    result.current.flush();

    await waitFor(() => expect(puts).toBe(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(invalidatedKeys(spy)).not.toContainEqual(['series', 7]);
  });
});
