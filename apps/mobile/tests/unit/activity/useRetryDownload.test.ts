import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import {
  useRetryDownload,
  useRetryFailedDownloads,
  useRetryRows,
} from '@/api/hooks/useRetryDownload';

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

const qc = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});
const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(AuthProvider, null, createElement(QueryClientProvider, { client: qc }, children));

const row = { qbtHash: '12:34', series: { id: 7, title: 'Berserk' } };
const msgs = () => useToasts.getState().toasts.map((x) => x.message);

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  (tokenStore.clear as jest.Mock).mockClear();
});

async function mount<T>(hook: () => T) {
  const r = await renderHook(hook, { wrapper });
  await act(async () => {
    await Promise.resolve();
  });
  return r;
}

it('url-encodes a Suwayomi ref and toasts the queued search', async () => {
  let url = '';
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', ({ request }) => {
      url = new URL(request.url).pathname;
      return HttpResponse.json({ queued: true, rejected: false });
    }),
  );
  const { result } = await mount(() => useRetryDownload());
  await waitFor(() => expect(typeof result.current.mutate).toBe('function'));
  await act(async () => {
    result.current.mutate(row);
  });
  await waitFor(() => expect(msgs()).toContain('Re-search queued for Berserk'));
  expect(url).toBe('/api/downloads/12%3A34/retry');
});

it('toasts the not-monitored copy when queued is false', async () => {
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () =>
      HttpResponse.json({ queued: false, rejected: false }),
    ),
  );
  const { result } = await mount(() => useRetryDownload());
  await act(async () => {
    result.current.mutate(row);
  });
  await waitFor(() =>
    expect(msgs()).toContain('Berserk was retried, not monitored so no search was queued'),
  );
});

it('guards an empty ref with the no-hash toast and no request', async () => {
  const hit = jest.fn();
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () => {
      hit();
      return HttpResponse.json({ queued: true, rejected: false });
    }),
  );
  const { result } = await mount(() => useRetryDownload());
  await act(async () => {
    result.current.mutate({ qbtHash: '', series: null });
  });
  expect(msgs()).toContain('No torrent hash yet - try again in a moment');
  expect(hit).not.toHaveBeenCalled();
});

it('409 -> Already retried info toast', async () => {
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () =>
      HttpResponse.json({ error: 'not failed' }, { status: 409 }),
    ),
  );
  const { result } = await mount(() => useRetryDownload());
  await act(async () => {
    result.current.mutate(row);
  });
  await waitFor(() => expect(msgs()).toContain('Already retried'));
  expect(useToasts.getState().toasts.at(-1)?.tone).toBe('info');
});

it('403 -> permission toast and no sign-out', async () => {
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () =>
      HttpResponse.json({ error: 'forbidden' }, { status: 403 }),
    ),
  );
  const { result } = await mount(() => useRetryDownload());
  await act(async () => {
    result.current.mutate(row);
  });
  await waitFor(() => expect(msgs()).toContain("You don't have permission to retry downloads"));
  expect(useToasts.getState().toasts.at(-1)?.tone).toBe('err');
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('offline -> no request, offline toast', async () => {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  const hit = jest.fn();
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () => {
      hit();
      return HttpResponse.json({ queued: true, rejected: false });
    }),
  );
  const { result } = await mount(() => useRetryDownload());
  await act(async () => {
    result.current.mutate(row);
  });
  expect(msgs()).toContain('Unavailable offline');
  expect(hit).not.toHaveBeenCalled();
});

it('retry all posts the kind and toasts the totals', async () => {
  let body: unknown;
  server.use(
    http.post('https://srv/api/downloads/retry-failed', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ retried: 2, searches: 1 });
    }),
  );
  const { result } = await mount(() => useRetryFailedDownloads());
  await act(async () => {
    result.current.mutate('stalled');
  });
  await waitFor(() => expect(msgs()).toContain('Retried 2 downloads, 1 search queued'));
  expect(body).toEqual({ kind: 'stalled' });
});

describe('useRetryRows (Retry all)', () => {
  const rowA = { qbtHash: 'aa', series: { id: 7, title: 'Berserk' } };
  const rowB = { qbtHash: 'bb', series: { id: 7, title: 'Berserk' } };

  it('filtered to a series: a double tap retries each row once', async () => {
    let posts = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    server.use(
      http.post('https://srv/api/downloads/:hash/retry', async () => {
        posts += 1;
        await gate;
        return HttpResponse.json({ queued: true, rejected: false });
      }),
    );
    const { result } = await mount(() => useRetryRows(7));
    await act(async () => {
      result.current.retryRows([rowA, rowB]);
      result.current.retryRows([rowA, rowB]);
    });
    await waitFor(() => expect(posts).toBe(2));
    expect(result.current.pending).toBe(true);
    // Still in flight: another tap is ignored too.
    await act(async () => {
      result.current.retryRows([rowA, rowB]);
    });
    release();
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(posts).toBe(2);
  });

  it('unfiltered: a double tap sends one retry-failed request', async () => {
    let posts = 0;
    server.use(
      http.post('https://srv/api/downloads/retry-failed', () => {
        posts += 1;
        return HttpResponse.json({ retried: 2, searches: 2 });
      }),
    );
    const { result } = await mount(() => useRetryRows(undefined));
    await act(async () => {
      result.current.retryRows([rowA, rowB]);
      result.current.retryRows([rowA, rowB]);
    });
    await waitFor(() => expect(result.current.pending).toBe(false));
    await waitFor(() => expect(msgs()).toContain('Retried 2 downloads, 2 searches queued'));
    expect(posts).toBe(1);
  });
});
