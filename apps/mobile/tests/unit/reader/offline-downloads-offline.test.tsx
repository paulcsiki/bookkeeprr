import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { useOfflineDownloads } from '@/features/reader/lib/useOfflineDownloads';

const mockEnumerate = jest.fn();
const mockRemove = jest.fn();
jest.mock('@/features/reader/lib/offline-download', () => ({
  ...jest.requireActual('@/features/reader/lib/offline-download'),
  enumerateOfflineReadables: () => mockEnumerate(),
  removeOfflineReadable: (k: string) => mockRemove(k),
}));

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

// The device-e2e bug: a cold start offline left Downloads empty, because the
// disk scan was an 'online' query that TanStack pauses while offline (the
// connectivity store drives onlineManager). The integration tests mock this
// hook, so they never saw it.
describe('useOfflineDownloads while offline', () => {
  beforeEach(() => {
    mockEnumerate.mockReset().mockResolvedValue([
      {
        readableKey: 'page_file_2',
        bytes: 2048,
        lastReadAt: 1,
        manifest: {
          type: 'comics',
          localPaths: ['reader/page_file_2/page-0'],
          title: 'Volume 1',
          seriesName: 'Seed Comic',
          contentType: 'comic',
          seriesId: 2,
          volumeId: 2,
          downloadedAt: 1,
        },
      },
    ]);
    mockRemove.mockReset().mockResolvedValue(undefined);
    onlineManager.setOnline(false);
  });
  afterEach(() => onlineManager.setOnline(true));

  it('still scans the disk on a cold start offline', async () => {
    const { result } = await renderHook(() => useOfflineDownloads(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.items[0]!.seriesName).toBe('Seed Comic');
    expect(result.current.isLoading).toBe(false);
  });

  it('removes a download offline instead of pausing', async () => {
    const { result } = await renderHook(() => useOfflineDownloads(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    await act(async () => {
      await result.current.removeOne('page_file_2');
    });
    expect(mockRemove).toHaveBeenCalledWith('page_file_2');
  });
});
