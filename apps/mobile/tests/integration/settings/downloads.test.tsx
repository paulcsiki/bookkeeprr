import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import Downloads from '@/screens/settings/Downloads';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { useReaderDownloads } from '@/state/readerDownloadsStore';
import { loadOfflineSettings } from '@/features/reader/lib/offline-settings';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';
import { UNDO_MS } from '@/features/downloads/usePendingRemoval';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2099-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

// The screen's disk data comes only from useOfflineDownloads (a disk scan).
const mockRemoveMany = jest.fn().mockResolvedValue(undefined);
let mockItems: OfflineItem[] = [];
jest.mock('@/features/reader/lib/useOfflineDownloads', () => ({
  KEY: ['offline-downloads'],
  useOfflineDownloads: () => ({
    items: mockItems,
    totalBytes: 0,
    byType: {},
    isLoading: false,
    refetch: jest.fn(),
    removeOne: jest.fn(),
    removeMany: mockRemoveMany,
  }),
}));
jest.mock('@/features/reader/lib/offline-download', () => {
  const actual = jest.requireActual('@/features/reader/lib/offline-download');
  return { ...actual, diskSpace: jest.fn().mockResolvedValue({ free: 20 * GB, total: 64 * GB }) };
});

const mockPause = jest.fn();
const mockRetry = jest.fn().mockResolvedValue({ ok: true });
const mockDiscard = jest.fn().mockResolvedValue(undefined);
const mockDownload = jest.fn().mockResolvedValue({ ok: true });
const mockResume = jest.fn().mockResolvedValue(undefined);
jest.mock('@/state/readerDownloadsStore', () => {
  const actual = jest.requireActual('@/state/readerDownloadsStore');
  return {
    ...actual,
    pauseDownload: (...a: unknown[]) => mockPause(...a),
    pauseAllDownloads: jest.fn(),
    retryDownload: (...a: unknown[]) => mockRetry(...a),
    discardDownload: (...a: unknown[]) => mockDiscard(...a),
    downloadReadable: (...a: unknown[]) => mockDownload(...a),
    resumeInterruptedDownloads: (...a: unknown[]) => mockResume(...a),
  };
});

const MB = 1024 * 1024;
const GB = 1024 * MB;

// Series 1 is the MSW fixture 'Vinland Saga' (25 volumes, 22 owned, vol 1 read).
function vinland(): OfflineItem {
  const vols = [1, 2].map((n) => ({
    readableKey: `page_file_${999 + n}`,
    title: `Vol. ${n}`,
    bytes: 140 * MB,
    broken: false,
    downloadedAt: 1000 + n,
  }));
  return {
    readableKey: vols[0]!.readableKey,
    readableKeys: vols.map((v) => v.readableKey),
    volumeCount: 2,
    title: 'Vinland Saga',
    seriesName: 'Vinland Saga',
    contentType: 'manga',
    coverUrl: null,
    hue: 12,
    seriesId: 1,
    bytes: 280 * MB,
    lastReadAt: 0,
    downloadedAt: 1001,
    resolved: true,
    broken: false,
    volumes: vols,
  };
}
function dune(): OfflineItem {
  return {
    readableKey: 'page_file_77',
    readableKeys: ['page_file_77'],
    volumeCount: 1,
    title: 'Dune',
    seriesName: 'Dune',
    contentType: 'ebook',
    coverUrl: null,
    hue: 150,
    seriesId: null,
    bytes: 3 * MB,
    lastReadAt: 0,
    downloadedAt: 5000,
    resolved: true,
    broken: false,
    volumes: [
      {
        readableKey: 'page_file_77',
        title: 'Dune',
        bytes: 3 * MB,
        broken: false,
        downloadedAt: 5000,
      },
    ],
  };
}

async function renderDownloads(platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <Downloads />
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

const lastToast = () => useToasts.getState().toasts.at(-1);

beforeEach(async () => {
  await AsyncStorage.clear();
  mockItems = [];
  jest.clearAllMocks();
  useReaderDownloads.setState({ downloads: {} });
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true, onCellular: false });
});

describe('empty', () => {
  it('shows the empty state with Browse library and no settings list', async () => {
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-empty')).toBeTruthy());
    expect(screen.getByText('Nothing on this iPhone yet')).toBeTruthy();
    expect(screen.getByTestId('btn-browse-library')).toBeTruthy();
    expect(screen.queryByTestId('toggle-wifi-only')).toBeNull();
    expect(screen.queryByTestId('downloads-more')).toBeNull();
  });
});

describe('collapsed title row progress', () => {
  const seed = (e: Record<string, unknown>) => {
    mockItems = [];
    useReaderDownloads.setState({
      downloads: {
        'page:file:2001': { pct: 0, bytes: 5 * MB, seriesId: 9, seriesName: 'Bleach', ...e },
      } as never,
    });
  };

  it('shows a determinate bar and percentage while downloading', async () => {
    seed({ state: 'downloading', pct: 37 });
    await renderDownloads();
    expect(await screen.findByTestId('download-group-state-s-9')).toHaveTextContent(
      'Downloading · 37%',
    );
    expect(screen.getByTestId('download-group-bar-s-9').props.accessibilityValue.now).toBe(37);
    expect(screen.getByText('0/1 · 5.0 MB')).toBeTruthy();
  });

  it('is indeterminate (no bar) when the total is unknown', async () => {
    seed({ state: 'downloading', pct: 0 });
    await renderDownloads();
    expect(await screen.findByTestId('download-group-state-s-9')).toHaveTextContent('Downloading');
    expect(screen.getByTestId('download-group-state-s-9')).not.toHaveTextContent('%');
    expect(screen.queryByTestId('download-group-bar-s-9')).toBeNull();
  });

  it('shows paused with its last percentage', async () => {
    seed({ state: 'paused', pct: 40, userPaused: true });
    await renderDownloads();
    expect(await screen.findByTestId('download-group-state-s-9')).toHaveTextContent('Paused · 40%');
  });

  it('shows failed', async () => {
    seed({ state: 'error', pct: 10 });
    await renderDownloads();
    expect(await screen.findByTestId('download-group-state-s-9')).toHaveTextContent(
      "Couldn't finish · 10%",
    );
  });

  it('shows no progress line once done', async () => {
    mockItems = [dune()];
    useReaderDownloads.setState({ downloads: {} });
    await renderDownloads();
    await screen.findByTestId(/^download-group-toggle-/);
    expect(screen.queryByTestId(/^download-group-progress-/)).toBeNull();
  });
});

describe('populated', () => {
  beforeEach(() => {
    mockItems = [vinland(), dune()];
    useReaderDownloads.setState({
      downloads: {
        'page:file:1002': {
          state: 'downloading',
          pct: 62,
          bytes: 90 * MB,
          seriesId: 1,
          volumeLabel: 'Vol. 3',
        },
        'page:file:1003': {
          state: 'error',
          pct: 10,
          bytes: MB,
          seriesId: 1,
          volumeLabel: 'Vol. 4',
        },
      },
    });
  });

  it('groups by series with storage totals and per-item states', async () => {
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    expect(screen.getByTestId('downloads-storage-used')).toHaveTextContent('374 MB');
    expect(screen.getByText('2 titles · 3 files · 2 in progress')).toBeTruthy();
    expect(screen.getByText('2/4 · 371 MB')).toBeTruthy();
    // Recent first: the group with work in progress is on top.
    const toggles = screen.getAllByTestId(/^download-group-toggle-/);
    expect(toggles[0]?.props.testID).toBe('download-group-toggle-s-1');

    await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
    expect(screen.getByTestId('download-unit-state-page_file_1000')).toHaveTextContent(
      'On this iPhone · 140 MB',
    );
    expect(screen.getByTestId('download-unit-state-page-file-1002')).toHaveTextContent(
      'Downloading · 62% · 90 MB',
    );
    expect(screen.getByTestId('download-unit-state-page-file-1003')).toHaveTextContent(
      "Couldn't finish · 10% · 1.0 MB",
    );
    // Finished mark from the server (vol 1 is read in the fixture).
    await waitFor(() => expect(screen.getByLabelText('Finished')).toBeTruthy());
    // 22 owned, 4 accounted for on the phone.
    await waitFor(() => expect(screen.getByTestId('download-rest-s-1')).toBeTruthy());
    expect(screen.getByText('Download rest of series · 18')).toBeTruthy();
  });

  it('a finished book with pages left to the server says so', async () => {
    const d = dune();
    mockItems = [{ ...d, volumes: [{ ...d.volumes[0]!, skippedPages: 2 }] }];
    useReaderDownloads.setState({ downloads: {} });
    await renderDownloads();
    const toggle = await screen.findByTestId(/^download-group-toggle-/);
    await fireEvent.press(toggle);
    expect(screen.getByTestId('download-unit-skipped-page_file_77')).toHaveTextContent(
      "2 pages couldn't be prepared offline and load from the server when you're online.",
    );
  });

  it('a stopped download says why it could not be saved', async () => {
    useReaderDownloads.setState({
      downloads: {
        'page:file:1002': {
          state: 'paused',
          pct: 40,
          bytes: 9 * MB,
          seriesId: 1,
          volumeLabel: 'Vol. 3',
          failReason: 'size-mismatch',
        },
        'page:file:1003': {
          state: 'error',
          pct: 10,
          bytes: MB,
          seriesId: 1,
          volumeLabel: 'Vol. 4',
          failReason: 'insufficient-storage',
        },
        'page:file:1004': {
          state: 'paused',
          pct: 5,
          bytes: MB,
          seriesId: 1,
          volumeLabel: 'Vol. 5',
          userPaused: true,
        },
      },
    });
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
    expect(screen.getByTestId('download-unit-state-page-file-1002')).toHaveTextContent(
      'Paused · resumes where it stopped · 40% · 9.0 MB',
    );
    expect(screen.getByTestId('download-unit-reason-page-file-1002')).toHaveTextContent(
      "Couldn't save this book offline: The download was damaged. Try again.",
    );
    expect(screen.getByTestId('download-unit-reason-page-file-1003')).toHaveTextContent(
      "Couldn't save this book offline: There is not enough storage on this device.",
    );
    // A pause the user asked for has nothing to explain.
    expect(screen.queryByTestId('download-unit-reason-page-file-1004')).toBeNull();
  });

  it('pauses, retries and downloads the rest', async () => {
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
    await fireEvent.press(screen.getByTestId('download-unit-pause-page-file-1002'));
    expect(mockPause).toHaveBeenCalledWith('page:file:1002');
    await fireEvent.press(screen.getByTestId('download-unit-retry-page-file-1003'));
    await waitFor(() =>
      expect(mockRetry).toHaveBeenCalledWith(
        'page:file:1003',
        expect.objectContaining({ token: 't' }),
      ),
    );
    await waitFor(() => expect(screen.getByTestId('download-rest-s-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('download-rest-s-1'));
    expect(mockDownload).toHaveBeenCalledTimes(18);
    expect(mockDownload).toHaveBeenCalledWith(
      'page:file:1004',
      expect.objectContaining({ seriesId: 1, volumeLabel: 'Vol. 5', seriesName: 'Vinland Saga' }),
    );
  });

  it('sorts largest first', async () => {
    mockItems = [dune(), vinland()];
    useReaderDownloads.setState({ downloads: {} });
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-sort')).toBeTruthy());
    expect(screen.getAllByTestId(/^download-group-toggle-/)[0]?.props.testID).toBe(
      'download-group-toggle-k-page_file_77',
    );
    await fireEvent.press(screen.getByTestId('downloads-sort'));
    expect(screen.getByText('Largest first')).toBeTruthy();
    expect(screen.getAllByTestId(/^download-group-toggle-/)[0]?.props.testID).toBe(
      'download-group-toggle-s-1',
    );
  });

  it('iOS: swipe action removes a title, Undo keeps the files', async () => {
    jest.useFakeTimers();
    try {
      await renderDownloads('ios');
      await waitFor(() => expect(screen.getByTestId('download-group-k-page_file_77')).toBeTruthy());
      await act(async () => {
        await fireEvent.press(screen.getByTestId('download-group-swipe-k-page_file_77-action'));
        jest.advanceTimersByTime(300);
      });
      await waitFor(() => expect(screen.queryByTestId('download-group-k-page_file_77')).toBeNull());
      expect(lastToast()?.message).toBe('Removed Dune from this iPhone');
      await act(async () => lastToast()?.action?.onPress());
      expect(screen.getByTestId('download-group-k-page_file_77')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(UNDO_MS + 100);
      });
      expect(mockRemoveMany).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('iOS: Select, pick a title, confirm, and the files go after the Undo window', async () => {
    jest.useFakeTimers();
    try {
      await renderDownloads('ios');
      await waitFor(() => expect(screen.getByTestId('downloads-select')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('downloads-select'));
      expect(screen.getByText('Select titles to remove')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
      const bar = screen.getByTestId('downloads-select-bar');
      expect(within(bar).getByText('1 title · 4 items')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('downloads-select-remove'));
      expect(screen.getByText('Remove 1 title · 4 items?')).toBeTruthy();
      await act(async () => {
        await fireEvent.press(screen.getByTestId('downloads-confirm-remove'));
      });
      expect(screen.queryByTestId('download-group-s-1')).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(UNDO_MS + 100);
      });
      expect(mockDiscard).toHaveBeenCalledWith('page:file:1002');
      expect(mockDiscard).toHaveBeenCalledWith('page:file:1003');
      expect(mockRemoveMany).toHaveBeenCalledWith(['page_file_1000', 'page_file_1001']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('Android: long-press enters the contextual selection bar', async () => {
    await renderDownloads('android');
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    expect(screen.queryByTestId('downloads-select')).toBeNull();
    expect(screen.queryByTestId('download-group-swipe-s-1-action')).toBeNull();
    await fireEvent(screen.getByTestId('download-group-toggle-s-1'), 'longPress');
    expect(screen.getByTestId('selection-bar')).toBeTruthy();
    expect(screen.getByTestId('selection-bar-count')).toHaveTextContent('1 title · 4 items');
    // Tapping the other title adds it.
    await fireEvent.press(screen.getByTestId('download-group-toggle-k-page_file_77'));
    expect(screen.getByTestId('selection-bar-count')).toHaveTextContent('2 titles · 5 items');
    await fireEvent.press(screen.getByTestId('downloads-selection-remove'));
    expect(screen.getByText('Remove 2 titles · 5 items?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('selection-bar-close'));
    expect(screen.queryByTestId('selection-bar')).toBeNull();
  });

  it('Android: More opens the drop menu with Remove all', async () => {
    await renderDownloads('android');
    await waitFor(() => expect(screen.getByTestId('downloads-more')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('downloads-more'));
    expect(screen.getByTestId('menu-pause-all')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('menu-remove-all'));
    expect(screen.getByText('Remove all downloads?')).toBeTruthy();
  });

  it('settings switches persist, including Remove when finished', async () => {
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('toggle-auto-remove')).toBeTruthy());
    await act(async () => {
      await fireEvent.press(screen.getByTestId('toggle-auto-remove'));
    });
    await waitFor(async () => expect((await loadOfflineSettings()).autoRemoveFinished).toBe(true));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('toggle-wifi-only'));
    });
    await waitFor(() => expect(mockResume).toHaveBeenCalled());
    expect((await loadOfflineSettings()).wifiOnly).toBe(false);
  });
});

describe('network', () => {
  beforeEach(() => {
    mockItems = [vinland()];
  });

  it('offline: warns, keeps the list, and gates Retry', async () => {
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    useReaderDownloads.setState({
      downloads: { 'page:file:1003': { state: 'error', pct: 0, bytes: 0, seriesId: 1 } },
    });
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-offline')).toBeTruthy());
    expect(screen.queryByTestId('download-rest-s-1')).toBeNull();
    await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
    await fireEvent.press(screen.getByTestId('download-unit-retry-page-file-1003'));
    expect(mockRetry).not.toHaveBeenCalled();
    expect(lastToast()?.message).toBe('Unavailable offline');
  });

  it('mobile data with Wi-Fi only: queued work waits and can go over mobile data', async () => {
    useConnectivity.setState({ onCellular: true });
    useReaderDownloads.setState({
      downloads: {
        'page:file:1002': { state: 'queued', pct: 0, bytes: 0, seriesId: 1, volumeLabel: 'Vol. 3' },
      },
    });
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-cellular')).toBeTruthy());
    expect(screen.getByText(/1 download is waiting for Wi-Fi/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
    expect(screen.getByTestId('download-unit-state-page-file-1002')).toHaveTextContent(
      'Waiting for Wi-Fi · 0 MB',
    );
    await act(async () => {
      await fireEvent.press(screen.getByTestId('downloads-cellular-allow'));
    });
    await waitFor(() => expect(mockResume).toHaveBeenCalled());
    expect(screen.queryByTestId('downloads-cellular')).toBeNull();
  });
});
