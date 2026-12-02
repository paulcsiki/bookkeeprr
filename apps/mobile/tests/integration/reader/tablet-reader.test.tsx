import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import type { ReaderManifest } from '@/api/schemas';

// Tablet landscape by default; tests flip the window (portrait iPad, phone).
let mockSize = { width: 1180, height: 820 };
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
import { loadReaderSettings } from '@/features/reader/lib/reader-settings';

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
  progress: progress('page:file:7', { spineIdx: 0, pageInItem: 0 }),
};
const mobi: ReaderManifest = {
  readableKey: 'page:file:77',
  contentType: 'ebook',
  reader: 'text',
  format: 'mobi',
  title: 'The Time Machine',
  seriesId: 9,
  volumeId: 11,
  epubResourceToken: 'scoped-mobi-tok',
  progress: progress('page:file:77', { frac: 0.3 }),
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

async function renderReader(node: React.ReactNode, platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <ReaderThemeProvider initialThemeKey="paper">{node}</ReaderThemeProvider>
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
}

const injected = () => screen.getByTestId('webview').props.injectedJavaScript as string;

beforeEach(async () => {
  mockSize = { width: 1180, height: 820 };
  await AsyncStorage.clear();
  commit.mockClear();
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

describe('chrome', () => {
  it('tablet: Contents, Bookmark and Display sit in the top bar; the bottom bar is the rail', async () => {
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    const top = within(screen.getByTestId('reader-chrome-top'));
    expect(top.getByTestId('reader-back')).toBeTruthy();
    expect(top.getByTestId('reader-toc-btn')).toBeTruthy();
    expect(top.getByTestId('reader-bookmark-btn')).toBeTruthy();
    expect(top.getByTestId('reader-settings-btn')).toBeTruthy();
    const bottom = within(screen.getByTestId('reader-chrome-bottom'));
    expect(bottom.getByTestId('reader-rail')).toBeTruthy();
    expect(bottom.queryByTestId('reader-toc-btn')).toBeNull();
    expect(bottom.queryByTestId('reader-settings-btn')).toBeNull();
  });

  it('phone: the actions stay in the bottom bar', async () => {
    mockSize = { width: 390, height: 844 };
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    const bottom = within(screen.getByTestId('reader-chrome-bottom'));
    expect(bottom.getByTestId('reader-toc-btn')).toBeTruthy();
    expect(bottom.getByTestId('reader-settings-btn')).toBeTruthy();
  });
});

describe('contents and display surfaces', () => {
  it('tablet: Contents opens a leading side panel (not a bottom sheet)', async () => {
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-toc-btn'));
    expect(await screen.findByTestId('reader-toc-panel-panel')).toBeTruthy();
    expect(screen.getByTestId('reader-toc-item-0')).toBeTruthy();
    expect(screen.getByTestId('reader-contents-tabs')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('reader-toc-panel-scrim'));
  });

  it('iPad: Display is a popover with the two-column toggle', async () => {
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(await screen.findByTestId('reader-settings-sheet-panel')).toBeTruthy();
    expect(screen.getByTestId('reader-two-columns')).toBeTruthy();
    expect(screen.queryByTestId('sheet-close')).toBeNull();
  });

  it('Android: Display is a side sheet titled Display', async () => {
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />, 'android');
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(await screen.findByTestId('reader-settings-sheet-panel')).toBeTruthy();
    expect(screen.getByText('Display')).toBeTruthy();
    expect(screen.getByTestId('sheet-close')).toBeTruthy();
  });
});

describe('text columns', () => {
  it('EPUB: two columns in landscape, one in portrait, and the chip says so', async () => {
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    expect(injected()).toContain('var twoCols=true');
    expect(screen.getByText('Two columns')).toBeTruthy();
    await cleanup();
    mockSize = { width: 834, height: 1194 };
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    expect(injected()).toContain('var twoCols=false');
    expect(screen.getByText('One column')).toBeTruthy();
  });

  it('EPUB: the Display toggle turns the second column off and persists it', async () => {
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    await fireEvent.press(await screen.findByTestId('reader-two-columns'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(injected()).toContain('var twoCols=false');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 600));
    });
    expect((await loadReaderSettings('text')).twoColumns).toBe(false);
  });

  it('phone EPUB is untouched: one column and no tablet chip', async () => {
    mockSize = { width: 390, height: 844 };
    await renderReader(<TextReader manifest={epub} onBack={jest.fn()} />);
    expect(injected()).toContain('var twoCols=false');
    expect(screen.queryByText('One column')).toBeNull();
    expect(screen.getByTestId('reader-percent')).toBeTruthy();
  });

  it('MOBI / AZW3: foliate gets two columns on a wide tablet, one in portrait', async () => {
    await renderReader(<TextReader manifest={mobi} onBack={jest.fn()} />);
    // The config (with the column cap) is injected into the static document.
    const cfg = screen.getByTestId('webview').props.injectedJavaScriptBeforeContentLoaded as string;
    expect(cfg).toContain('"columns":2');
    await cleanup();
    mockSize = { width: 834, height: 1194 };
    await renderReader(<TextReader manifest={mobi} onBack={jest.fn()} />);
    const cfg2 = screen.getByTestId('webview').props
      .injectedJavaScriptBeforeContentLoaded as string;
    expect(cfg2).toContain('"columns":1');
  });
});

describe('comics pages per screen', () => {
  it('landscape tablet shows a spread, portrait a single page', async () => {
    await renderReader(<ComicsReader manifest={comic} onBack={jest.fn()} />);
    expect(screen.getByTestId('reader-comic-spread')).toBeTruthy();
    await cleanup();
    mockSize = { width: 834, height: 1194 };
    await renderReader(<ComicsReader manifest={comic} onBack={jest.fn()} />);
    expect(screen.queryByTestId('reader-comic-spread')).toBeNull();
  });

  it('Display offers Pages per screen on a tablet; Spread forces two pages in portrait', async () => {
    mockSize = { width: 834, height: 1194 };
    await renderReader(<ComicsReader manifest={comic} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(await screen.findByTestId('reader-pages-per-screen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('reader-pages-per-screen-double'));
    expect(await screen.findByTestId('reader-comic-spread')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('reader-pages-per-screen-single'));
    expect(screen.queryByTestId('reader-comic-spread')).toBeNull();
  });

  it('hides Show the cover on its own for Single, shows it for Auto and Spread', async () => {
    mockSize = { width: 834, height: 1194 };
    await renderReader(<ComicsReader manifest={comic} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(await screen.findByTestId('reader-cover-alone')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('reader-pages-per-screen-single'));
    expect(screen.queryByTestId('reader-cover-alone')).toBeNull();
    await fireEvent.press(screen.getByTestId('reader-pages-per-screen-double'));
    expect(screen.getByTestId('reader-cover-alone')).toBeTruthy();
  });

  it('the phone Display sheet has no Pages per screen', async () => {
    mockSize = { width: 390, height: 844 };
    await renderReader(<ComicsReader manifest={comic} onBack={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    await screen.findByTestId('reader-layout');
    expect(screen.queryByTestId('reader-pages-per-screen')).toBeNull();
  });
});

describe('audiobook split', () => {
  it('tablet: the chapter list is always on screen next to the controls', async () => {
    await renderReader(<AudioReader manifest={audio} onBack={jest.fn()} />);
    expect(screen.getByTestId('reader-audio-chapters')).toBeTruthy();
    expect(screen.getByTestId('reader-toc-item-0')).toBeTruthy();
    expect(screen.getByTestId('reader-toc-item-1')).toBeTruthy();
    expect(screen.getByTestId('reader-audio-playpause')).toBeTruthy();
    expect(screen.getByTestId('reader-bookmark-btn')).toBeTruthy();
    expect(screen.queryByTestId('reader-audio-cover-stage')).toBeNull();
  });

  it('13-inch tablet portrait (tall two-pane) stacks a flexible cover stage above metadata and controls', async () => {
    mockSize = { width: 1032, height: 1376 };
    await renderReader(<AudioReader manifest={audio} onBack={jest.fn()} />);
    expect(screen.getByTestId('reader-audio-chapters')).toBeTruthy();
    const stage = screen.getByTestId('reader-audio-cover-stage');
    expect(stage.props.style).toMatchObject({ flex: 1 });
    await fireEvent(stage, 'layout', {
      nativeEvent: { layout: { width: 460, height: 880 } },
    });
    expect(screen.getByTestId('reader-audio-cover-placeholder')).toBeTruthy();
    expect(screen.getByTestId('reader-bookmark-btn')).toBeTruthy();
    expect(screen.getByTestId('reader-audio-playpause')).toBeTruthy();
  });

  it('tablet portrait stacks the same list under the controls', async () => {
    mockSize = { width: 834, height: 1194 };
    await renderReader(<AudioReader manifest={audio} onBack={jest.fn()} />);
    expect(screen.getByTestId('reader-audio-chapters')).toBeTruthy();
    expect(screen.getByTestId('reader-audio-playpause')).toBeTruthy();
    expect(screen.queryByTestId('reader-audio-cover-stage')).toBeNull();
  });

  it('phone keeps the single column with the Chapters button', async () => {
    mockSize = { width: 390, height: 844 };
    await renderReader(<AudioReader manifest={audio} onBack={jest.fn()} />);
    expect(screen.queryByTestId('reader-audio-chapters')).toBeNull();
    expect(screen.getByTestId('reader-toc-btn')).toBeTruthy();
  });

  it('Playback is a side sheet on Android tablets', async () => {
    await renderReader(<AudioReader manifest={audio} onBack={jest.fn()} />, 'android');
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(await screen.findByTestId('reader-playback-sheet-panel')).toBeTruthy();
    expect(screen.getByTestId('reader-speed-1')).toBeTruthy();
  });
});
