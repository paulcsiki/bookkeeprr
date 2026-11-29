// Reader across a fold (spec: 2026-11-23-foldable-reader-activity-design.md):
// folded (390x844, phone class) reads one page / one column, unfolded (832x880,
// foldable-unfolded) opens like a book, and folding or unfolding keeps the
// reading place without remounting the reader.
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactNode } from 'react';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import type { ReaderManifest } from '@/api/schemas';

const FOLDED = { width: 390, height: 844 };
const UNFOLDED = { width: 832, height: 880 };
let mockSize = FOLDED;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockSize,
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
import { TextReader } from '@/features/reader/TextReader';
import { ComicsReader } from '@/features/reader/ComicsReader';
import { AudioReader } from '@/features/reader/AudioReader';
import { useFoldStore } from '@/responsive/foldStore';

const commit = jest.fn();
const mockUseReadingProgress = jest.fn();
jest.mock('@/api/hooks/useReadingProgress', () => ({
  useReadingProgress: (...args: unknown[]) => mockUseReadingProgress(...args),
}));

const progress = (key: string, locator: ReaderManifest['progress']['locator']) => ({
  readableKey: key,
  position: 0,
  locator,
  finished: false,
  restartedFromFinish: false,
});

const epub: ReaderManifest = {
  readableKey: 'page:file:7',
  contentType: 'ebook',
  reader: 'text',
  format: 'epub',
  title: 'Dune',
  seriesId: 1,
  volumeId: 3,
  volumeLabel: 'Vol. 1',
  opfDir: 'OEBPS',
  epubResourceToken: 'scoped-tok-abc',
  spine: [
    { idx: 0, href: 'ch1.xhtml' },
    { idx: 1, href: 'ch2.xhtml' },
  ],
  toc: [
    { label: 'Chapter One', href: 'ch1.xhtml', spineIdx: 0 },
    { label: 'Chapter Two', href: 'ch2.xhtml', spineIdx: 1 },
  ],
  progress: progress('page:file:7', { spineIdx: 0, pageInItem: 10 }),
};
const audio: ReaderManifest = {
  readableKey: 'audio:vol:5',
  contentType: 'audiobook',
  reader: 'audio',
  format: 'audio',
  title: 'The Hobbit',
  author: 'J. R. R. Tolkien',
  seriesId: 1,
  volumeId: 5,
  volumeLabel: 'Vol. 1',
  tracks: [
    { idx: 0, fileId: 9, durationSec: 1800, title: 'Chapter 1' },
    { idx: 1, fileId: 10, durationSec: 1200, title: 'Chapter 2' },
  ],
  totalSec: 3000,
  progress: progress('audio:vol:5', { sec: 0 }),
};
const comic: ReaderManifest = {
  readableKey: 'page:file:42',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Saga',
  seriesId: 1,
  volumeId: 7,
  volumeLabel: 'Vol. 1',
  pageCount: 6,
  progress: progress('page:file:42', { page: 0 }),
};

async function renderReader(node: () => ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="paper">{node()}</ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>
  );
  const view = await render(tree());
  await act(async () => {
    await Promise.resolve();
  });
  const resize = async (size: typeof FOLDED) => {
    mockSize = size;
    await act(async () => {
      await view.rerender(tree());
    });
  };
  return { resize };
}

const send = async (msg: unknown) => {
  await act(() => {
    screen.getByTestId('webview').props.onMessage({ nativeEvent: { data: JSON.stringify(msg) } });
  });
};
const injected = () => screen.getByTestId('webview').props.injectedJavaScript as string;

beforeEach(async () => {
  mockSize = FOLDED;
  await AsyncStorage.clear();
  commit.mockClear();
  useFoldStore.getState().setRaw(null);
  mockUseReadingProgress.mockReset();
  mockUseReadingProgress.mockImplementation((_k: string, _c: unknown, seed: unknown) => ({
    progress: seed,
    commit,
    syncState: 'saved',
  }));
});
afterEach(async () => {
  await cleanup();
});

describe('EPUB', () => {
  it('folded is one column, unfolded two, and the reading place is rescaled both ways', async () => {
    const { resize } = await renderReader(() => <TextReader manifest={epub} onBack={jest.fn()} />);
    await send({ type: 'pageCount', count: 40 });
    expect(injected()).toContain('var twoCols=false');
    expect(injected()).toContain('var page=10;');
    // Page 10 of the one-column flow is page 5 of the two-column flow.
    await resize(UNFOLDED);
    expect(injected()).toContain('var twoCols=true');
    expect(screen.getByText('Two columns')).toBeTruthy();
    expect(injected()).toContain('var page=5;');
    await resize(FOLDED);
    expect(injected()).toContain('var twoCols=false');
    expect(injected()).toContain('var page=10;');
  });
});

describe('comics', () => {
  const tapRight = async (width: number) => {
    const overlay = screen.getByTestId('reader-tap-overlay');
    await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width, height: 800 } } });
    await fireEvent(overlay, 'press', { nativeEvent: { locationX: width - 20, locationY: 400 } });
  };

  it('folded shows one page, unfolded a spread, and the page survives both ways', async () => {
    const { resize } = await renderReader(() => (
      <ComicsReader manifest={comic} onBack={jest.fn()} />
    ));
    await tapRight(390);
    await tapRight(390); // page index 2, turned by hand (a remount would reset it)
    expect(screen.getByTestId('reader-comic-page')).toBeTruthy();
    expect(screen.queryByTestId('reader-comic-spread')).toBeNull();
    expect(screen.getByText('Page 3 of 6')).toBeTruthy();

    await resize(UNFOLDED);
    expect(screen.getByTestId('reader-comic-spread')).toBeTruthy();
    // Pair [1,2] holds page index 2.
    expect(screen.getByTestId('reader-comic-page-1')).toBeTruthy();
    expect(screen.getByTestId('reader-comic-page-2')).toBeTruthy();
    expect(screen.getByText('Page 3 of 6')).toBeTruthy();

    await resize(FOLDED);
    expect(screen.queryByTestId('reader-comic-spread')).toBeNull();
    expect(screen.getByText('Page 3 of 6')).toBeTruthy();
  });

  it('a hinge that hides part of the screen opens a gap between the two pages', async () => {
    useFoldStore.getState().setRaw({
      state: 'FLAT',
      orientation: 'VERTICAL',
      bounds: { left: 410, top: 0, right: 422, bottom: 880 },
      isSeparating: true,
      occlusionType: 'FULL',
    });
    mockSize = UNFOLDED;
    await renderReader(() => <ComicsReader manifest={comic} onBack={jest.fn()} />);
    await tapRight(832); // [1,2]
    const ids = screen
      .getByTestId('reader-comic-spread')
      .children.map((c) => (typeof c === 'string' ? c : (c.props.testID as string | undefined)));
    expect(ids).toEqual(['reader-spread-slot-1', 'reader-spread-hinge', 'reader-spread-slot-2']);
    expect(
      Object.assign({}, ...[screen.getByTestId('reader-spread-hinge').props.style].flat()).width,
    ).toBe(12);
  });

  it('a lone cover sits in one half beside the hinge, not across it', async () => {
    useFoldStore.getState().setRaw({
      state: 'FLAT',
      orientation: 'VERTICAL',
      bounds: { left: 410, top: 0, right: 422, bottom: 880 },
      isSeparating: true,
      occlusionType: 'FULL',
    });
    mockSize = UNFOLDED;
    await renderReader(() => <ComicsReader manifest={comic} onBack={jest.fn()} />);
    expect(screen.getByTestId('reader-spread-hinge')).toBeTruthy();
    expect(screen.getByTestId('reader-comic-page-0')).toBeTruthy();
    expect(screen.queryByTestId('reader-comic-page-1')).toBeNull();
  });

  it('without a hinge signal the spread has no gap (the gutter is the window centre)', async () => {
    mockSize = UNFOLDED;
    await renderReader(() => <ComicsReader manifest={comic} onBack={jest.fn()} />);
    expect(screen.getByTestId('reader-comic-spread')).toBeTruthy();
    expect(screen.queryByTestId('reader-spread-hinge')).toBeNull();
  });
});

describe('audiobook', () => {
  it('folded is the single column; unfolded puts the chapter list beside the controls', async () => {
    const { resize } = await renderReader(() => (
      <AudioReader manifest={audio} onBack={jest.fn()} />
    ));
    expect(screen.queryByTestId('reader-audio-chapters')).toBeNull();
    expect(screen.getByTestId('reader-toc-btn')).toBeTruthy();
    await resize(UNFOLDED);
    expect(screen.getByTestId('reader-audio-chapters')).toBeTruthy();
    expect(screen.getByTestId('reader-audio-playpause')).toBeTruthy();
    await resize(FOLDED);
    expect(screen.queryByTestId('reader-audio-chapters')).toBeNull();
    expect(screen.getByTestId('reader-audio-playpause')).toBeTruthy();
  });
});

describe('Display', () => {
  it('unfolded explains spreads in terms of the two screens', async () => {
    mockSize = UNFOLDED;
    await renderReader(() => <ComicsReader manifest={comic} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(
      await screen.findByText(
        'Auto shows two-page spreads on the inner screen and single pages on the cover screen.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('reader-pages-per-screen')).toBeTruthy();
  });

  it('folded keeps the phone copy and no pages-per-screen choice', async () => {
    await renderReader(() => <ComicsReader manifest={comic} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(
      await screen.findByText('Two-page spreads turn on when you rotate to landscape.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('reader-pages-per-screen')).toBeNull();
  });

  it('an open Display stays open when the screen folds', async () => {
    mockSize = UNFOLDED;
    const { resize } = await renderReader(() => (
      <ComicsReader manifest={comic} onBack={jest.fn()} />
    ));
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    await screen.findByText(
      'Auto shows two-page spreads on the inner screen and single pages on the cover screen.',
    );
    await resize(FOLDED);
    expect(
      await screen.findByText('Two-page spreads turn on when you rotate to landscape.'),
    ).toBeTruthy();
  });
});
