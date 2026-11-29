import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import Downloads from '@/screens/settings/Downloads';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { useReaderDownloads } from '@/state/readerDownloadsStore';
import { useShellTabBarStore } from '@/state/shellTabBarStore';
import { useFoldStore } from '@/responsive/foldStore';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';

// Unfolded inner screen; tests fold to the 390x844 cover screen.
const mockWin = { width: 832, height: 880 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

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

const FOLDED = { width: 390, height: 844 };
const UNFOLDED = { width: 832, height: 880 };
function size(s: { width: number; height: number }) {
  mockWin.width = s.width;
  mockWin.height = s.height;
}

function tree(platform: KitPlatform, qc: QueryClient) {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <Downloads />
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>
  );
}
async function mount(platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const r = await render(tree(platform, qc));
  return { ...r, again: () => r.rerender(tree(platform, qc)) };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  mockItems = [vinland(), dune()];
  jest.clearAllMocks();
  size(UNFOLDED);
  useReaderDownloads.setState({ downloads: {} });
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true, onCellular: false });
  useShellTabBarStore.setState({ hidden: false });
  useFoldStore.getState().setRaw(null);
});

describe('folded (390x844, phone layout)', () => {
  it('one column, no split, this iPhone copy', async () => {
    size(FOLDED);
    await mount();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    expect(screen.queryByTestId('downloads-split')).toBeNull();
    expect(screen.queryByTestId('tablet-push-header')).toBeNull();
    expect(screen.getByTestId('toggle-wifi-only')).toBeTruthy();
    expect(screen.getByText('Offline · this iPhone only')).toBeTruthy();
  });

  it('More actions opened folded does not come back after unfold and fold', async () => {
    size(FOLDED);
    const view = await mount();
    await waitFor(() => expect(screen.getByTestId('downloads-more')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('downloads-more'));
    await waitFor(() => expect(screen.getByTestId('downloads-menu')).toBeTruthy());
    size(UNFOLDED);
    await view.again();
    size(FOLDED);
    await view.again();
    expect(screen.queryByTestId('downloads-menu')).toBeNull();
  });

  it('iOS Select hides the tab bar; leaving Select brings it back', async () => {
    size(FOLDED);
    await mount();
    await waitFor(() => expect(screen.getByTestId('downloads-select')).toBeTruthy());
    expect(useShellTabBarStore.getState().hidden).toBe(false);
    await fireEvent.press(screen.getByTestId('downloads-select'));
    expect(useShellTabBarStore.getState().hidden).toBe(true);
    expect(screen.getByTestId('downloads-select-bar')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('downloads-done'));
    expect(useShellTabBarStore.getState().hidden).toBe(false);
  });

  it('Android keeps the navigation bar while selecting', async () => {
    size(FOLDED);
    await mount('android');
    await waitFor(() => expect(screen.getByTestId('download-group-toggle-s-1')).toBeTruthy());
    await fireEvent(screen.getByTestId('download-group-toggle-s-1'), 'longPress');
    expect(screen.getByTestId('selection-bar')).toBeTruthy();
    expect(useShellTabBarStore.getState().hidden).toBe(false);
  });
});

describe('unfolded (832x880, foldable-unfolded)', () => {
  it('storage and settings in the left half, titles in the right half, cut at the fold', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    expect(screen.getByTestId('downloads-split')).toBeTruthy();
    expect(screen.getByTestId('downloads-split-left')).toContainElement(
      screen.getByTestId('downloads-aside'),
    );
    expect(screen.getByTestId('downloads-aside')).toContainElement(
      screen.getByTestId('toggle-wifi-only'),
    );
    expect(screen.getByTestId('downloads-split-right')).toContainElement(
      screen.getByTestId('download-group-s-1'),
    );
    expect(screen.getByTestId('downloads-storage-eyebrow')).toHaveTextContent(
      'Used on this iPhone',
    );
    expect(screen.getByTestId('tablet-push-header-eyebrow')).toHaveTextContent(
      'Offline · this iPhone only',
    );
  });

  it('Android says this phone', async () => {
    await mount('android');
    await waitFor(() =>
      expect(screen.getByTestId('tablet-push-header-eyebrow')).toHaveTextContent(
        'Offline · this phone only',
      ),
    );
  });

  it('Select does not hide anything (no bottom tab bar unfolded)', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('downloads-select')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('downloads-select'));
    expect(useShellTabBarStore.getState().hidden).toBe(false);
    expect(screen.getByTestId('downloads-select-bar')).toBeTruthy();
  });

  it('a narrow unfolded window is one column', async () => {
    size({ width: 640, height: 700 });
    await mount();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    expect(screen.queryByTestId('downloads-split')).toBeNull();
  });
});

describe('across a fold', () => {
  it('keeps the selection, the sort, and the screen while the layout swaps', async () => {
    size(FOLDED);
    const m = await mount();
    await waitFor(() => expect(screen.getByTestId('downloads-select')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('downloads-select'));
    await fireEvent.press(screen.getByTestId('download-group-toggle-k-page_file_77'));
    expect(screen.getByTestId('downloads-select-bar')).toHaveTextContent(/1 title · 1 item/);
    const root = screen.getByTestId('screen-downloads');
    expect(useShellTabBarStore.getState().hidden).toBe(true);

    size(UNFOLDED);
    await m.again();
    expect(screen.getByTestId('downloads-split')).toBeTruthy();
    expect(screen.getByTestId('screen-downloads')).toBe(root);
    expect(screen.getByTestId('downloads-select-bar')).toHaveTextContent(/1 title · 1 item/);
    // The tab bar is not drawn unfolded, so nothing stays hidden.
    expect(useShellTabBarStore.getState().hidden).toBe(false);

    size(FOLDED);
    await m.again();
    expect(screen.queryByTestId('downloads-split')).toBeNull();
    expect(screen.getByTestId('screen-downloads')).toBe(root);
    expect(screen.getByTestId('downloads-select-bar')).toHaveTextContent(/1 title · 1 item/);
    expect(useShellTabBarStore.getState().hidden).toBe(true);
  });

  it('keeps an expanded group open', async () => {
    const m = await mount();
    await waitFor(() => expect(screen.getByTestId('download-group-toggle-s-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
    expect(screen.getByTestId('download-unit-state-page_file_1000')).toBeTruthy();
    size(FOLDED);
    await m.again();
    expect(screen.getByTestId('download-unit-state-page_file_1000')).toBeTruthy();
    size(UNFOLDED);
    await m.again();
    expect(screen.getByTestId('download-unit-state-page_file_1000')).toBeTruthy();
  });
});
