import { renderHook, act, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { AuthProvider } from '@/auth/AuthContext';
import { downloadsKey } from '@/api/hooks/useDownloads';
import { useDeleteDownload } from '@/api/hooks/useDeleteDownload';
import { usePauseDownload } from '@/api/hooks/useActivityActions';
import type { Download, DownloadsResponse } from '@/api/schemas';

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

const dl = (id: number): Download =>
  ({
    id,
    qbtHash: `h${id}`,
    status: 'downloading',
    addedAt: '2026-06-10T00:00:00Z',
    completedAt: null,
    importedAt: null,
    error: null,
    paused: false,
    downloadSpeed: 100,
    release: null,
    series: { id: 7, title: 'S', contentType: 'manga' },
  }) as Download;

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const list: DownloadsResponse = { downloads: [dl(1), dl(2)] };
  qc.setQueryData(downloadsKey('7'), list);
  qc.setQueryData(downloadsKey(), list);
  qc.setQueryData(['downloads', 'counts'], { active: 2 });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  return { qc, wrapper };
}
const rows = (qc: QueryClient, key: readonly unknown[]) =>
  qc.getQueryData<DownloadsResponse>(key)!.downloads;

it('pause updates the filtered list at once and leaves counts alone', async () => {
  server.use(http.post('https://srv/api/downloads/:ref/pause', () => HttpResponse.json({})));
  const { qc, wrapper } = setup();
  const { result } = await renderHook(() => usePauseDownload(), { wrapper });
  await act(async () => {
    result.current.mutate({ download: dl(1), pause: true, title: 'x' });
  });
  await waitFor(() => expect(rows(qc, downloadsKey('7'))[0]!.paused).toBe(true));
  expect(rows(qc, downloadsKey())[0]!.paused).toBe(true);
  expect(qc.getQueryData(['downloads', 'counts'])).toEqual({ active: 2 });
});

it('remove updates the filtered list at once', async () => {
  server.use(http.delete('https://srv/api/downloads/:ref', () => HttpResponse.json({})));
  const { qc, wrapper } = setup();
  const { result } = await renderHook(() => useDeleteDownload(), { wrapper });
  await act(async () => {
    result.current.mutate('h1');
  });
  await waitFor(() => expect(rows(qc, downloadsKey('7')).map((d) => d.id)).toEqual([2]));
});

it('rolls every touched list back when the request fails', async () => {
  server.use(
    http.post('https://srv/api/downloads/:ref/pause', () =>
      HttpResponse.json({ error: 'x' }, { status: 500 }),
    ),
  );
  const { qc, wrapper } = setup();
  const { result } = await renderHook(() => usePauseDownload(), { wrapper });
  await act(async () => {
    result.current.mutate({ download: dl(1), pause: true, title: 'x' });
  });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(rows(qc, downloadsKey('7'))[0]!.paused).toBe(false);
  expect(rows(qc, downloadsKey())[0]!.paused).toBe(false);
});
