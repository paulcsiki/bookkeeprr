import { render, screen, act, fireEvent, cleanup } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import { flushReaderSettings, loadReaderSettings } from '@/features/reader/lib/reader-settings';
import type { ReaderManifest } from '@/api/schemas';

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

const mockCommit = jest.fn();
jest.mock('@/api/hooks/useReadingProgress', () => ({
  useReadingProgress: () => ({ progress: null, commit: mockCommit, syncState: 'idle' }),
}));

const epub: ReaderManifest = {
  readableKey: 'page:file:7',
  contentType: 'ebook',
  reader: 'text',
  format: 'epub',
  title: 'Dune',
  seriesId: 1,
  volumeId: 3,
  opfDir: 'OEBPS',
  epubResourceToken: 'scoped-tok-abc',
  spine: [{ idx: 0, href: 'ch1.xhtml' }],
  toc: [],
  progress: {
    readableKey: 'page:file:7',
    position: 0,
    locator: { spineIdx: 0, pageInItem: 0 },
    finished: false,
    restartedFromFinish: false,
  },
};

const mobi: ReaderManifest = {
  readableKey: 'page:file:77',
  contentType: 'light_novel',
  reader: 'text',
  format: 'azw3',
  title: 'The Time Machine',
  seriesId: 9,
  volumeId: 11,
  epubResourceToken: 'scoped-mobi-tok',
  progress: {
    readableKey: 'page:file:77',
    position: 0,
    locator: { frac: 0 },
    finished: false,
    restartedFromFinish: false,
  },
};

const injectLog = (globalThis as unknown as { __webviewInjectLog: string[] }).__webviewInjectLog;

async function renderReader(manifest: ReaderManifest) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="paper">
            <TextReader manifest={manifest} onBack={jest.fn()} />
          </ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const DYS_RULE = 'font-family:\\"OpenDyslexic\\"';

beforeEach(async () => {
  await AsyncStorage.clear();
  injectLog.length = 0;
});

afterEach(async () => {
  await cleanup();
  await flushReaderSettings();
});

it('EPUB keeps the book fonts by default', async () => {
  await renderReader(epub);
  const js = screen.getByTestId('webview').props.injectedJavaScript as string;
  expect(js).not.toContain('OpenDyslexic');
  await act(async () => {
    screen.getByTestId('webview').props.onLoadEnd();
  });
  expect(injectLog.some((s) => s.includes('@font-face'))).toBe(false);
});

it('Display > Font > Dyslexic sets EPUB text in OpenDyslexic and is remembered', async () => {
  await renderReader(epub);
  await act(async () => {
    screen.getByTestId('webview').props.onLoadEnd();
  });
  await fireEvent.press(screen.getByTestId('reader-settings-btn'));
  await fireEvent.press(await screen.findByTestId('reader-font-dyslexic'));
  // The page rule switches and the face is installed in the live chapter.
  expect(screen.getByTestId('webview').props.injectedJavaScript as string).toContain(DYS_RULE);
  expect(injectLog.some((s) => s.includes('@font-face') && s.includes("'rd-font'"))).toBe(true);
  await flushReaderSettings();
  expect(await loadReaderSettings('text')).toEqual({ textFont: 'dyslexic' });
});

it('EPUB re-measures the pages once the font has loaded', async () => {
  await AsyncStorage.setItem(
    'bookkeeprr-reader-settings:text',
    JSON.stringify({ textFont: 'dyslexic' }),
  );
  await renderReader(epub);
  await act(async () => {
    screen.getByTestId('webview').props.onLoadEnd();
  });
  injectLog.length = 0;
  await act(async () => {
    screen
      .getByTestId('webview')
      .props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'fontReady' }) } });
  });
  expect(injectLog.some((s) => s.includes("'rd-inject'"))).toBe(true);
});

it('AZW3 (foliate) carries the font face and rule in its stylesheet', async () => {
  await AsyncStorage.setItem(
    'bookkeeprr-reader-settings:text',
    JSON.stringify({ textFont: 'dyslexic' }),
  );
  await renderReader(mobi);
  // The document is built before the saved setting loads; once foliate is
  // ready the current stylesheet (with the font) is applied.
  await act(async () => {
    screen
      .getByTestId('webview')
      .props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'ready' }) } });
  });
  const css = injectLog.filter((s) => s.includes('setStyles')).join('\n');
  expect(css).toContain('@font-face');
  expect(css).toContain('font-family:\\"OpenDyslexic\\"');
});

it('Display shows the five font chips and Sans installs Geist in the EPUB chapter', async () => {
  await renderReader(epub);
  await act(async () => {
    screen.getByTestId('webview').props.onLoadEnd();
  });
  await fireEvent.press(screen.getByTestId('reader-settings-btn'));
  for (const key of ['book', 'serif', 'sans', 'mono', 'dyslexic']) {
    expect(await screen.findByTestId(`reader-font-${key}`)).toBeTruthy();
  }
  expect(screen.queryByTestId('reader-fit')).toBeNull();
  await fireEvent.press(screen.getByTestId('reader-font-sans'));
  expect(screen.getByTestId('webview').props.injectedJavaScript as string).toContain(
    'font-family:\\"Geist\\"',
  );
  expect(injectLog.some((s) => s.includes('@font-face') && s.includes('Geist'))).toBe(true);
  await fireEvent.press(screen.getByTestId('reader-font-serif'));
  expect(screen.getByTestId('webview').props.injectedJavaScript as string).toContain(
    'font-family:Georgia',
  );
  await flushReaderSettings();
  expect(await loadReaderSettings('text')).toEqual({ textFont: 'serif' });
});

it('AZW3 (foliate) applies Mono through its stylesheet', async () => {
  await AsyncStorage.setItem(
    'bookkeeprr-reader-settings:text',
    JSON.stringify({ textFont: 'mono' }),
  );
  await renderReader(mobi);
  await act(async () => {
    screen
      .getByTestId('webview')
      .props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'ready' }) } });
  });
  const css = injectLog.filter((s) => s.includes('setStyles')).join('\n');
  expect(css).toContain('font-family:\\"Geist Mono\\"');
});
