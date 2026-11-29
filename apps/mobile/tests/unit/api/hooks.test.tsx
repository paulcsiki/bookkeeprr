import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { useLibrary } from '@/api/hooks/useLibrary';
import { AuthProvider } from '@/auth/AuthContext';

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

it('useLibrary fetches and parses', async () => {
  (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      rows: [
        {
          id: 1,
          title: 'Vinland Saga',
          contentType: 'manga',
          coverUrl: null,
          monitored: true,
          volumes: 25,
          downloaded: 20,
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    }),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => useLibrary(), { wrapper });
  await waitFor(() => expect(result.current.data?.total).toBe(1));
});

it('useLibrary fetches every page so series past the first page keep their group', async () => {
  const row = (id: number) => ({
    id,
    title: `S${id}`,
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 1,
    downloaded: 1,
  });
  const fetchMock = jest.fn().mockImplementation(async (url: string) => {
    const page = Number(new URL(url).searchParams.get('page'));
    const ids =
      page === 1 ? [...Array(100).keys()].map((i) => i + 1) : page === 2 ? [101, 102] : [];
    return {
      ok: true,
      status: 200,
      json: async () => ({ rows: ids.map(row), total: 102, page, limit: 100 }),
    };
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => useLibrary(), { wrapper });
  await waitFor(() => expect(result.current.data?.rows).toHaveLength(102));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(String(fetchMock.mock.calls[0][0])).toContain('limit=100');
});

it('useLibrary fetches the remaining pages in parallel (4 at a time), in order', async () => {
  const row = (id: number) => ({
    id,
    title: `S${id}`,
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 1,
    downloaded: 1,
  });
  const TOTAL = 1526;
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchMock = jest.fn().mockImplementation(async (url: string) => {
    const page = Number(new URL(url).searchParams.get('page'));
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    // Later pages answer first: the result must still be in page order.
    await new Promise((r) => setTimeout(r, page === 1 ? 0 : 20 - page));
    inFlight -= 1;
    const start = (page - 1) * 100;
    const ids = Array.from(
      { length: Math.max(0, Math.min(100, TOTAL - start)) },
      (_, i) => start + i + 1,
    );
    return {
      ok: true,
      status: 200,
      json: async () => ({ rows: ids.map(row), total: TOTAL, page, limit: 100 }),
    };
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => useLibrary(), { wrapper });
  await waitFor(() => expect(result.current.data?.rows).toHaveLength(TOTAL));
  expect(fetchMock).toHaveBeenCalledTimes(16);
  expect(maxInFlight).toBe(4);
  expect(result.current.data?.rows.map((r) => r.id)).toEqual(
    Array.from({ length: TOTAL }, (_, i) => i + 1),
  );
});

it('useLibrary pages by what the server really returned when it caps the page size', async () => {
  const row = (id: number) => ({
    id,
    title: `S${id}`,
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 1,
    downloaded: 1,
  });
  const fetchMock = jest.fn().mockImplementation(async (url: string) => {
    const page = Number(new URL(url).searchParams.get('page'));
    const start = (page - 1) * 50;
    const ids = Array.from(
      { length: Math.max(0, Math.min(50, 180 - start)) },
      (_, i) => start + i + 1,
    );
    return {
      ok: true,
      status: 200,
      json: async () => ({ rows: ids.map(row), total: 180, page, limit: 50 }),
    };
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => useLibrary(), { wrapper });
  await waitFor(() => expect(result.current.data?.rows).toHaveLength(180));
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('useLibrary stops when the server repeats a page instead of looping', async () => {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      rows: [
        {
          id: 1,
          title: 'Only',
          contentType: 'manga',
          coverUrl: null,
          monitored: true,
          volumes: 1,
          downloaded: 0,
        },
      ],
      total: 5,
      page: 1,
      limit: 100,
    }),
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => useLibrary(), { wrapper });
  await waitFor(() => expect(result.current.data?.rows).toHaveLength(1));
  // The first page plus one batch of parallel pages (4), then it stops: bounded.
  expect(fetchMock).toHaveBeenCalledTimes(5);
});

it('useLibrary drops Discover "added" marks for series no longer in the library', async () => {
  const { setAddState, useDiscoverAdds, resetDiscoverAdds } = jest.requireActual<
    typeof import('@/state/discoverAddStore')
  >('@/state/discoverAddStore');
  resetDiscoverAdds();
  setAddState('manga:42', 'added', undefined, '7');
  setAddState('manga:43', 'added', undefined, '1');
  (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      rows: [
        {
          id: 1,
          title: 'Kept',
          contentType: 'manga',
          coverUrl: null,
          monitored: true,
          volumes: 1,
          downloaded: 0,
        },
      ],
      total: 1,
      page: 1,
      limit: 100,
    }),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => useLibrary(), { wrapper });
  await waitFor(() => expect(result.current.data?.rows).toHaveLength(1));
  expect(useDiscoverAdds.getState().states['manga:42']).toBeUndefined();
  expect(useDiscoverAdds.getState().states['manga:43']).toBe('added');
});
