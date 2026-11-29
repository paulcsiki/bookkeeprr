import { View } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import Downloads from '@/screens/settings/Downloads';
import { SHEET_HANDOFF_MS } from '@/components/kit/Sheet';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { useReaderDownloads } from '@/state/readerDownloadsStore';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';
import { isTabletDevice } from '@/responsive/deviceKind';

// Tablet-sized window; individual tests resize it for portrait.
const mockWin = { width: 1180, height: 820 };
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
  mockWin.width = 1180;
  mockWin.height = 820;
  useReaderDownloads.setState({ downloads: {} });
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true, onCellular: false });
});

describe('empty', () => {
  it('uses the device name and keeps Browse library', async () => {
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-empty')).toBeTruthy());
    expect(screen.getByText('Nothing on this iPad yet')).toBeTruthy();
    expect(screen.getByTestId('tablet-push-header-eyebrow')).toHaveTextContent(
      'Offline · this iPad only',
    );
    expect(screen.queryByTestId('downloads-more')).toBeNull();
  });

  it('Android says this tablet', async () => {
    await renderDownloads('android');
    await waitFor(() => expect(screen.getByText('Nothing on this tablet yet')).toBeTruthy());
  });
});

describe('populated', () => {
  beforeEach(() => {
    mockItems = [vinland(), dune()];
  });

  it('landscape: storage and settings in the leading column, titles trailing', async () => {
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    expect(screen.getByTestId('downloads-split')).toBeTruthy();
    expect(screen.getByTestId('downloads-aside')).toBeTruthy();
    expect(screen.getByTestId('downloads-storage-eyebrow')).toHaveTextContent('Used on this iPad');
    expect(screen.getByText('How downloads work')).toBeTruthy();
    expect(screen.getByTestId('downloads-hint')).toHaveTextContent(
      /Swipe left on a row to remove it, or use Select/,
    );
    await fireEvent.press(screen.getByTestId('download-group-toggle-s-1'));
    expect(screen.getByTestId('download-unit-state-page_file_1000')).toHaveTextContent(
      'On this device · 140 MB',
    );
  });

  it('portrait: one column in the design order', async () => {
    mockWin.width = 820;
    mockWin.height = 1180;
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('download-group-s-1')).toBeTruthy());
    expect(screen.queryByTestId('downloads-split')).toBeNull();
    expect(screen.getByTestId('toggle-wifi-only')).toBeTruthy();
  });

  it('More opens the context menu under the button', async () => {
    // The button is measured in window coordinates; the host mock has no layout.
    jest
      .spyOn(View.prototype, 'measureInWindow')
      .mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) =>
        cb(1100, 40, 44, 44),
      );
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-more')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('downloads-more'));
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());
    expect(screen.getByTestId('ctx-select')).toBeTruthy();
    expect(screen.getByTestId('ctx-pause-all')).toBeTruthy();
    expect(screen.getByTestId('ctx-remove-all')).toBeTruthy();
    // The phone bottom sheet is not used on tablets.
    expect(screen.queryByTestId('downloads-menu')).toBeNull();
    // Hold the hand-off timer so a slow runner cannot let it elapse before the
    // assertion below; the test releases it explicitly.
    const held: (() => void)[] = [];
    const realSetTimeout = global.setTimeout;
    const timerSpy = jest.spyOn(global, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms?: number,
      ...rest: unknown[]
    ) => {
      if (ms === SHEET_HANDOFF_MS) {
        held.push(fn);
        return 0 as unknown as ReturnType<typeof setTimeout>;
      }
      return (realSetTimeout as unknown as (...a: unknown[]) => ReturnType<typeof setTimeout>)(
        fn,
        ms,
        ...rest,
      );
    }) as typeof setTimeout);
    await fireEvent.press(screen.getByTestId('ctx-remove-all'));
    // iOS: the dialog waits for the menu's modal to go (UIKit drops a modal
    // presented while another is dismissing).
    expect(screen.queryByText('Remove all downloads?')).toBeNull();
    expect(held).toHaveLength(1);
    timerSpy.mockRestore();
    await act(async () => held.forEach((fn) => fn()));
    await waitFor(() => expect(screen.getByTestId('downloads-confirm')).toBeTruthy());
    expect(screen.getByText('Remove all downloads?')).toBeTruthy();
    expect(screen.getByText(/on this iPad\. Everything stays/)).toBeTruthy();
  });

  it('iPad Select shows the floating bar; the dialog confirm removes with Undo', async () => {
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-select')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('downloads-select'));
    expect(screen.getByTestId('downloads-select-bar')).toBeTruthy();
    expect(screen.getByTestId('downloads-done')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('download-group-toggle-k-page_file_77'));
    await fireEvent.press(screen.getByTestId('downloads-select-remove'));
    expect(screen.getByText('Remove 1 title · 1 item?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('downloads-confirm-confirm'));
    expect(screen.queryByTestId('download-group-k-page_file_77')).toBeNull();
    expect(lastToast()?.message).toBe('Removed from this iPad');
    expect(lastToast()?.action?.label).toBe('Undo');
  });

  it('Android: long-press selects and the contextual bar removes through the dialog', async () => {
    await renderDownloads('android');
    await waitFor(() => expect(screen.getByTestId('download-group-toggle-s-1')).toBeTruthy());
    expect(screen.queryByTestId('downloads-select')).toBeNull();
    await fireEvent(screen.getByTestId('download-group-toggle-s-1'), 'longPress');
    expect(screen.getByTestId('selection-bar')).toBeTruthy();
    expect(screen.queryByTestId('downloads-select-bar')).toBeNull();
    await fireEvent.press(screen.getByTestId('downloads-selection-remove'));
    expect(screen.getByTestId('downloads-confirm')).toBeTruthy();
    expect(screen.getByText(/Frees .* on this tablet/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('downloads-confirm-confirm'));
    expect(lastToast()?.message).toBe('Removed from this tablet');
    expect(lastToast()?.action?.label).toBe('Undo');
  });
});

describe('network', () => {
  beforeEach(() => {
    mockItems = [vinland()];
  });

  it('offline banner says this device', async () => {
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-offline')).toBeTruthy());
    expect(screen.getByText(/Everything marked "On this device" still opens/)).toBeTruthy();
  });

  it('cellular notice names the network per platform', async () => {
    useConnectivity.setState({ onCellular: true });
    await renderDownloads();
    await waitFor(() => expect(screen.getByTestId('downloads-cellular')).toBeTruthy());
    expect(screen.getByText('Download over cellular data now')).toBeTruthy();
  });

  it('Android: mobile data', async () => {
    useConnectivity.setState({ onCellular: true });
    await renderDownloads('android');
    await waitFor(() => expect(screen.getByText('Download over mobile data now')).toBeTruthy());
  });
});

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
