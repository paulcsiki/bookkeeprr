import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useOfflineDownloads } from '@/features/reader/lib/useOfflineDownloads';
import { useReaderDownloads } from '@/state/readerDownloadsStore';

const mockEnumerate = jest.fn();
jest.mock('@/features/reader/lib/offline-download', () => ({
  ...jest.requireActual('@/features/reader/lib/offline-download'),
  enumerateOfflineReadables: () => mockEnumerate(),
}));

const entry = (key: string, series: string, seriesId: number) => ({
  readableKey: key,
  bytes: 2048,
  lastReadAt: 1,
  manifest: {
    type: 'comics',
    localPaths: [`reader/${key}/page-0`],
    title: 'Volume 1',
    seriesName: series,
    contentType: 'comic',
    seriesId,
    volumeId: seriesId,
    downloadedAt: 1,
  },
});

describe('useOfflineDownloads items are stable but still follow real changes', () => {
  let qc: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockEnumerate.mockReset().mockResolvedValue([entry('page_file_2', 'Seed Comic', 2)]);
  });

  it('keeps the same array across renders with nothing new', async () => {
    const { result, rerender } = await renderHook(() => useOfflineDownloads(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    const first = result.current.items;
    await rerender({});
    await rerender({});
    expect(result.current.items).toBe(first);
  });

  it('updates when a download finishes on disk (the scan returns a new set)', async () => {
    const { result } = await renderHook(() => useOfflineDownloads(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    const first = result.current.items;
    mockEnumerate.mockResolvedValue([
      entry('page_file_2', 'Seed Comic', 2),
      entry('page_file_3', 'Other Comic', 3),
    ]);
    await act(async () => {
      await qc.invalidateQueries();
    });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items).not.toBe(first);
    expect(result.current.items.map((i) => i.seriesId).sort()).toEqual([2, 3]);
  });

  it('updates when a download is removed', async () => {
    const { result } = await renderHook(() => useOfflineDownloads(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    mockEnumerate.mockResolvedValue([]);
    await act(async () => {
      await qc.invalidateQueries();
    });
    await waitFor(() => expect(result.current.items).toHaveLength(0));
  });

  it('re-derives when the persisted download store changes (legacy metadata fallback)', async () => {
    const { result } = await renderHook(() => useOfflineDownloads(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    const first = result.current.items;
    await act(async () => {
      useReaderDownloads.setState((s) => ({ downloads: { ...s.downloads } }));
    });
    expect(result.current.items).not.toBe(first);
    expect(result.current.items).toHaveLength(1);
  });
});
