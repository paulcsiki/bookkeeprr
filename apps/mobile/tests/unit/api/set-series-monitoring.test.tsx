import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import {
  monitorDidNotStick,
  monitorOnMode,
  useSetSeriesMonitoring,
} from '@/api/hooks/useSetSeriesMonitoring';
import { useAuth, AuthProvider } from '@/auth/AuthContext';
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

// A bulk change that fails part-way has already changed the earlier series;
// the library must refetch so it doesn't keep showing their old state.
it('refreshes the library even when a later series fails', async () => {
  const patched: string[] = [];
  server.use(
    http.patch('https://srv/api/series/:id', ({ params }) => {
      patched.push(String(params.id));
      return params.id === '2'
        ? HttpResponse.json({ message: 'boom' }, { status: 500 })
        : HttpResponse.json({ ok: true });
    }),
  );
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => ({ auth: useAuth(), m: useSetSeriesMonitoring() }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
  await act(async () => {
    await result.current.m
      .mutateAsync({
        series: [1, 2, 3].map((id) => ({ id, contentType: 'manga' as const })),
        monitored: true,
      })
      .catch(() => {});
  });
  expect(patched).toEqual(['1', '2']);
  await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['library'] }));
  expect(spy).toHaveBeenCalledWith({ queryKey: ['series'] });
});

// The server stores `future` as `none` for single books, and auto-disables
// `future` on finished series, so "Monitor" must send `all` for those.
describe('monitorOnMode', () => {
  it.each([
    ['ebook', null, 'all'],
    ['audio', 'releasing', 'all'],
    ['manga', 'finished', 'all'],
    ['comic', 'cancelled', 'all'],
    ['manga', 'releasing', 'future'],
    ['novel', null, 'future'],
    ['comic', 'hiatus', 'future'],
  ] as const)('%s / %s -> %s', (contentType, status, mode) => {
    expect(monitorOnMode({ id: 1, contentType, status })).toBe(mode);
  });

  it('flags a Monitor the server did not keep', () => {
    expect(monitorDidNotStick(['all', 'future'])).toBe(false);
    expect(monitorDidNotStick(['all', 'none'])).toBe(true);
  });
});

it('sends all for an ebook and resolves to what the server stored', async () => {
  const bodies: unknown[] = [];
  server.use(
    http.patch('https://srv/api/series/:id', async ({ request, params }) => {
      const body = (await request.json()) as { monitoring: string };
      bodies.push(body);
      return HttpResponse.json({ id: Number(params.id), monitoring: body.monitoring });
    }),
  );
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => ({ auth: useAuth(), m: useSetSeriesMonitoring() }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
  let stored: unknown;
  await act(async () => {
    stored = await result.current.m.mutateAsync({
      series: [
        { id: 7, contentType: 'ebook' },
        { id: 8, contentType: 'manga', status: 'releasing' },
      ],
      monitored: true,
    });
  });
  expect(bodies).toEqual([{ monitoring: 'all' }, { monitoring: 'future' }]);
  expect(stored).toEqual(['all', 'future']);
});

function harness() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  return { qc, wrapper };
}

// Bulk Monitor must never lower a series that is already monitored (an "All"
// manga would otherwise drop to "Future only" and stop chasing its back
// catalogue). Only the unmonitored ones are patched.
it('leaves already-monitored series alone when turning monitoring on', async () => {
  const patched: string[] = [];
  server.use(
    http.patch('https://srv/api/series/:id', async ({ request, params }) => {
      patched.push(String(params.id));
      const body = (await request.json()) as { monitoring: string };
      return HttpResponse.json({ id: Number(params.id), monitoring: body.monitoring });
    }),
  );
  const { wrapper } = harness();
  const { result } = await renderHook(() => ({ auth: useAuth(), m: useSetSeriesMonitoring() }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
  let stored: unknown;
  await act(async () => {
    stored = await result.current.m.mutateAsync({
      series: [
        { id: 1, contentType: 'manga', monitored: true },
        { id: 2, contentType: 'manga', monitored: false },
      ],
      monitored: true,
    });
  });
  expect(patched).toEqual(['2']);
  expect(stored).toEqual([null, 'future']);
});

it('still turns every selected series off on Stop monitoring', async () => {
  const patched: string[] = [];
  server.use(
    http.patch('https://srv/api/series/:id', ({ params }) => {
      patched.push(String(params.id));
      return HttpResponse.json({ id: Number(params.id), monitoring: 'none' });
    }),
  );
  const { qc, wrapper } = harness();
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const { result } = await renderHook(() => ({ auth: useAuth(), m: useSetSeriesMonitoring() }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
  await act(async () => {
    await result.current.m.mutateAsync({
      series: [
        { id: 1, contentType: 'manga', monitored: true },
        { id: 2, contentType: 'manga', monitored: true },
      ],
      monitored: false,
    });
  });
  expect(patched).toEqual(['1', '2']);
  // Calendar ("Will grab") and Home must drop the series too.
  expect(spy).toHaveBeenCalledWith({ queryKey: ['calendar'] });
  expect(spy).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
});

// The server switches `future` off for a series with at most one volume,
// except a releasing serial (a newly started series keeps waiting): MD3-1.
describe('monitorOnMode for one-volume series', () => {
  it.each([
    ['manga', 'releasing', 1, 'future'],
    ['comic', 'releasing', 0, 'future'],
    ['novel', 'releasing', 1, 'future'],
    ['manga', 'hiatus', 1, 'all'],
    ['comic', null, 1, 'all'],
    ['novel', undefined, 0, 'all'],
    ['manga', 'releasing', 2, 'future'],
    ['manga', 'hiatus', null, 'future'],
  ] as const)('%s / %s / totalVolumes %s -> %s', (contentType, status, totalVolumes, mode) => {
    expect(monitorOnMode({ id: 1, contentType, status, totalVolumes })).toBe(mode);
  });
});
