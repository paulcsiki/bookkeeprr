import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import type { ReaderManifest } from '@/api/schemas';

// Landscape/wide viewport so the two-up spread activates (it falls back to
// single on narrow/portrait phones). Overrides the portrait default from
// tests/setup.ts for this file only.
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 1180, height: 820 }),
}));

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv.example',
      token: 'tok-123',
      refreshToken: 'r',
      expiresAt: '2099-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

import { AuthProvider } from '@/auth/AuthContext';
import { ComicsReader } from '@/features/reader/ComicsReader';

const commit = jest.fn();
const onFinished = jest.fn();
const mockUseReadingProgress = jest.fn();
jest.mock('@/api/hooks/useReadingProgress', () => ({
  useReadingProgress: (...args: unknown[]) => mockUseReadingProgress(...args),
}));

// A comic (LTR by default) starting on page 0, with enough pages for a spread.
const manifest: ReaderManifest = {
  readableKey: 'page:file:42',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Saga',
  seriesId: 1,
  volumeId: 7,
  volumeLabel: 'Vol. 1',
  pageCount: 6,
  progress: {
    readableKey: 'page:file:42',
    position: 0,
    locator: { page: 0 },
    finished: false,
    restartedFromFinish: false,
  },
};

async function renderReader(m: ReaderManifest = manifest) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="oled">
            <ComicsReader manifest={m} onBack={jest.fn()} onFinished={onFinished} />
          </ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function flushAuth() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  commit.mockClear();
  onFinished.mockClear();
  mockUseReadingProgress.mockReset();
  mockUseReadingProgress.mockImplementation((_k: string, _c: unknown, seed: unknown) => ({
    progress: seed,
    commit,
    syncState: 'saved',
  }));
});

async function tapRightEdge() {
  const overlay = screen.getByTestId('reader-tap-overlay');
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 1180, height: 820 } } });
  await fireEvent(overlay, 'press', { nativeEvent: { locationX: 1100, locationY: 400 } });
}

function justifyOf(page: number): string {
  const slot = screen.getByTestId(`reader-spread-slot-${page}`);
  const style = Array.isArray(slot.props.style)
    ? Object.assign({}, ...slot.props.style)
    : slot.props.style;
  return style.justifyContent as string;
}

it('shows two-page spreads on a wide (landscape) screen, cover on its own', async () => {
  await renderReader();
  await flushAuth();
  expect(screen.getByTestId('reader-comic-spread')).toBeTruthy();
  // Page 0 (the cover) is alone and centred.
  expect(screen.getByTestId('reader-comic-page-0')).toBeTruthy();
  expect(screen.queryByTestId('reader-comic-page-1')).toBeNull();
  expect(justifyOf(0)).toBe('center');
});

// Regression (bug: gap at the gutter): each page sat centred in an equal
// half-width slot, so pages narrower than the slot floated apart. The left
// page must hug the right edge of its slot and the right page the left edge.
it('pairs facing pages that meet at the gutter (no gap)', async () => {
  await renderReader();
  await flushAuth();
  await tapRightEdge();

  // Cover alone, then [1,2]: page 1 on the left (LTR), page 2 on the right.
  expect(commit).toHaveBeenLastCalledWith(0.2, { page: 1 });
  expect(justifyOf(1)).toBe('flex-end');
  expect(justifyOf(2)).toBe('flex-start');
});

it('orders a right-to-left spread with the first page on the right', async () => {
  await renderReader({
    ...manifest,
    contentType: 'manga',
    progress: { ...manifest.progress, locator: { page: 1 } },
  });
  await flushAuth();
  const ids = screen.getAllByTestId(/^reader-spread-slot-/).map((n) => n.props.testID as string);
  expect(ids).toEqual(['reader-spread-slot-2', 'reader-spread-slot-1']);
  expect(justifyOf(2)).toBe('flex-end');
  expect(justifyOf(1)).toBe('flex-start');
});

it('turns a whole spread per tap and finishes past the last one', async () => {
  await renderReader();
  await flushAuth();
  await tapRightEdge(); // [1,2]
  await tapRightEdge(); // [3,4]
  expect(commit).toHaveBeenLastCalledWith(0.6, { page: 3 });
  await tapRightEdge(); // [5]
  expect(commit).toHaveBeenLastCalledWith(1, { page: 5 });
  expect(onFinished).not.toHaveBeenCalled();
  await tapRightEdge(); // past the end
  expect(onFinished).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenLastCalledWith(1, { page: 5 });
});

describe('cover on its own and fit width', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const settings = require('@/features/reader/lib/reader-settings');

  beforeEach(async () => {
    await AsyncStorage.clear();
  });
  afterEach(async () => {
    await settings.flushReaderSettings();
  });

  it('cover alone off pairs pages 1-2 and is remembered', async () => {
    await renderReader();
    await flushAuth();
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    const toggle = await screen.findByTestId('reader-cover-alone');
    await fireEvent.press(toggle);
    expect(screen.getByTestId('reader-comic-page-0')).toBeTruthy();
    expect(screen.getByTestId('reader-comic-page-1')).toBeTruthy();
    await settings.flushReaderSettings();
    expect((await settings.loadReaderSettings('comics')).coverAlone).toBe(false);
  });

  it('toggling the pairing keeps the current page on screen', async () => {
    await renderReader({
      ...manifest,
      progress: { ...manifest.progress, locator: { page: 2 }, position: 0.4 },
    });
    await flushAuth();
    // Cover alone: [0] [1,2] [3,4] [5] -> page 2 shows with page 1.
    expect(screen.getByTestId('reader-comic-page-1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    await fireEvent.press(await screen.findByTestId('reader-cover-alone'));
    // From page 0: [0,1] [2,3] [4,5] -> page 2 shows with page 3.
    expect(screen.getByTestId('reader-comic-page-2')).toBeTruthy();
    expect(screen.getByTestId('reader-comic-page-3')).toBeTruthy();
    expect(screen.queryByTestId('reader-comic-page-1')).toBeNull();
  });

  it('a stored coverAlone=false loads the 0-1 pairing', async () => {
    await AsyncStorage.setItem(
      'bookkeeprr-reader-settings:comics',
      JSON.stringify({ coverAlone: false }),
    );
    await renderReader();
    await flushAuth();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('reader-comic-page-1')).toBeTruthy();
  });

  it('fit width sizes each spread page to half the stage in a vertical scroll', async () => {
    await renderReader();
    await flushAuth();
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    await fireEvent.press(await screen.findByTestId('reader-fit-width'));
    expect(screen.getByTestId('reader-fit-width-scroll')).toBeTruthy();
    // Assistive tech (and iOS e2e) read the choice as selected.
    expect(screen.getByTestId('reader-fit-width').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByTestId('reader-fit-height').props.accessibilityState).toMatchObject({
      selected: false,
    });
    const overlay = screen.getByTestId('reader-tap-overlay');
    await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 1000, height: 820 } } });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { StyleSheet } = require('react-native');
    // FastImage puts the sized style on its wrapper around the native view.
    const node = screen.getByTestId('reader-comic-page-0');
    const style = StyleSheet.flatten(node.parent?.props.style);
    expect(style.width).toBe(500);
    await settings.flushReaderSettings();
    expect((await settings.loadReaderSettings('comics')).fit).toBe('width');
  });

  it('hides Fit and cover alone in webtoon scroll', async () => {
    await renderReader();
    await flushAuth();
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(await screen.findByTestId('reader-fit')).toBeTruthy();
    expect(screen.queryByTestId('reader-font-book')).toBeNull();
    await fireEvent.press(screen.getByTestId('reader-layout-scroll'));
    expect(screen.queryByTestId('reader-fit')).toBeNull();
    expect(screen.queryByTestId('reader-cover-alone')).toBeNull();
  });
});
