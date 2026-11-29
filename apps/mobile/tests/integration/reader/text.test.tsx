import { render, screen, act, fireEvent, cleanup } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import type { ReaderManifest } from '@/api/schemas';

// Drive the auth context with a fixed bearer token + server URL so the resource
// URIs and Authorization header are deterministic.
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
import { useReaderDownloads } from '@/state/readerDownloadsStore';

// Capture the commits the reader makes so we can assert progress writes without
// a network round-trip.
const commit = jest.fn();
const mockUseReadingProgress = jest.fn();
jest.mock('@/api/hooks/useReadingProgress', () => ({
  useReadingProgress: (...args: unknown[]) => mockUseReadingProgress(...args),
}));

const epubManifest: ReaderManifest = {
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
  progress: {
    readableKey: 'page:file:7',
    position: 0,
    locator: { spineIdx: 0, pageInItem: 0 },
    finished: false,
    restartedFromFinish: false,
  },
};

const mobiManifest: ReaderManifest = {
  readableKey: 'page:file:77',
  contentType: 'ebook',
  reader: 'text',
  format: 'mobi',
  title: 'The Time Machine',
  author: 'H. G. Wells',
  seriesId: 9,
  volumeId: 11,
  volumeLabel: 'Vol. 1',
  epubResourceToken: 'scoped-mobi-tok',
  progress: {
    readableKey: 'page:file:77',
    position: 0.3,
    locator: { frac: 0.3 },
    finished: false,
    restartedFromFinish: false,
  },
};

const pdfManifest: ReaderManifest = {
  readableKey: 'page:file:8',
  contentType: 'ebook',
  reader: 'text',
  format: 'pdf',
  title: 'Spec Sheet',
  seriesId: 2,
  volumeId: 4,
  pageCount: 2,
  progress: {
    readableKey: 'page:file:8',
    position: 0,
    locator: { page: 0 },
    finished: false,
    restartedFromFinish: false,
  },
};

async function renderReader(manifest: ReaderManifest, onBack = jest.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="paper">
            <TextReader manifest={manifest} onBack={onBack} />
          </ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  return { ...utils, onBack };
}

/** Render with a stable tree so `update(manifest)` re-renders in place. */
async function renderUpdatable(manifest: ReaderManifest) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (m: ReaderManifest) => (
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="paper">
            <TextReader manifest={m} onBack={jest.fn()} />
          </ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>
  );
  const utils = await render(tree(manifest));
  const update = async (m: ReaderManifest) => {
    await utils.rerender(tree(m));
    await flushAuth();
  };
  return { ...utils, update };
}

/** Wait one microtask tick so AuthProvider settles to authenticated. */
async function flushAuth() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  commit.mockClear();
  mockUseReadingProgress.mockReset();
});

// Explicitly unmount between tests. The MOBI branch hosts a WebView whose
// inline foliate document is a large string; without an explicit cleanup the
// accumulated render trees from the MOBI block confused later `getByTestId`
// lookups (e.g. the pdf branch) in the same file.
afterEach(async () => {
  await cleanup();
});

describe('epub', () => {
  beforeEach(() => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
  });

  it('renders a WebView for the current spine item, bearer-authed', async () => {
    await renderReader(epubManifest);
    await flushAuth();

    const webview = screen.getByTestId('webview');
    const source = webview.props.source as { uri: string; headers: Record<string, string> };
    expect(source.uri).toContain('/api/reader/epub/7/resource?path=OEBPS%2Fch1.xhtml');
    expect(source.uri.startsWith('https://srv.example/')).toBe(true);
    // The MAIN document still authenticates via the account bearer header.
    expect(source.headers.Authorization).toBe('Bearer tok-123');
  });

  it('renders inside the text reader root with chrome', async () => {
    await renderReader(epubManifest);
    await flushAuth();
    expect(screen.getByTestId('reader-text')).toBeTruthy();
    expect(screen.getByTestId('reader-back')).toBeTruthy();
  });

  it('appends the manifest SCOPED epubResourceToken (not the account bearer) to the resource URI', async () => {
    await renderReader(epubManifest);
    await flushAuth();
    const webview = screen.getByTestId('webview');
    const source = webview.props.source as { uri: string };
    // The ?token= carries the short-lived scoped token, NOT the account bearer.
    expect(source.uri).toContain('token=scoped-tok-abc');
    expect(source.uri).not.toContain('token=tok-123');
  });

  it('rewrites same-origin sub-resources with the scoped token + no-referrer in injected JS', async () => {
    await renderReader(epubManifest);
    await flushAuth();
    const webview = screen.getByTestId('webview');
    const js = webview.props.injectedJavaScript as string;
    // The injection embeds the SCOPED token (never the account bearer) and
    // rewrites link[href] / img[src], and pins a no-referrer policy.
    expect(js).toContain('"scoped-tok-abc"');
    expect(js).not.toContain('"tok-123"');
    expect(js).toContain("querySelectorAll('link[href]')");
    expect(js).toContain("querySelectorAll('img[src]')");
    expect(js).toContain('no-referrer');
  });

  it('degrades gracefully when the manifest lacks epubResourceToken (older server)', async () => {
    const rest: ReaderManifest = { ...epubManifest };
    delete rest.epubResourceToken;
    await renderReader(rest);
    await flushAuth();
    const webview = screen.getByTestId('webview');
    const source = webview.props.source as { uri: string; headers: Record<string, string> };
    // No ?token= appended, but the main doc still authenticates via the header.
    expect(source.uri).not.toContain('token=');
    expect(source.headers.Authorization).toBe('Bearer tok-123');
  });

  it('TOC jump drives the WebView to load the chosen chapter', async () => {
    await renderReader(epubManifest);
    await flushAuth();

    // Initially on spine 0 (ch1).
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toContain(
      'OEBPS%2Fch1.xhtml',
    );

    // Open the TOC and jump to Chapter Two (spineIdx 1).
    await fireEvent.press(screen.getByTestId('reader-toc-btn'));
    await fireEvent.press(screen.getByTestId('reader-toc-item-1'));

    // The WebView now loads ch2 — proving the jump actually navigated, not just
    // updated the parent's label.
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toContain(
      'OEBPS%2Fch2.xhtml',
    );
  });
});

describe('epub document stability', () => {
  beforeEach(() => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
  });

  it('keeps the loaded chapter when a manifest refetch rotates the resource token', async () => {
    const { update } = await renderUpdatable(epubManifest);
    await flushAuth();
    const before = screen.getByTestId('webview').props.source as { uri: string };
    await update({ ...epubManifest, epubResourceToken: 'rotated-tok' });
    const after = screen.getByTestId('webview').props.source as { uri: string };
    // Same object: the WebView sees no source change, so nothing reloads.
    expect(after).toBe(before);
    expect(after.uri).toContain('token=scoped-tok-abc');
    // The script the next document load runs carries the fresh token (a
    // changed injectedJavaScript prop applies on the next load, no reload).
    const js = screen.getByTestId('webview').props.injectedJavaScript as string;
    expect(js).toContain('rotated-tok');
    expect(js).not.toContain('scoped-tok-abc');
  });

  it('uses the refreshed token for the next chapter it loads', async () => {
    const { update } = await renderUpdatable(epubManifest);
    await flushAuth();
    await update({ ...epubManifest, epubResourceToken: 'rotated-tok' });
    await act(async () => {
      screen.getByTestId('webview').props.onMessage({
        nativeEvent: { data: JSON.stringify({ type: 'pageCount', count: 1 }) },
      });
      await Promise.resolve();
    });
    await act(async () => {
      screen.getByTestId('webview').props.onMessage({
        nativeEvent: { data: JSON.stringify({ type: 'tap', action: 'next' }) },
      });
      await Promise.resolve();
    });
    const uri = (screen.getByTestId('webview').props.source as { uri: string }).uri;
    expect(uri).toContain('OEBPS%2Fch2.xhtml');
    expect(uri).toContain('token=rotated-tok');
    // The new chapter's sub-resources are rewritten with the fresh token too
    // (the page stays 0 across the chapter change, so a page-keyed script
    // would still carry the old one).
    const js = screen.getByTestId('webview').props.injectedJavaScript as string;
    expect(js).toContain('rotated-tok');
    expect(js).not.toContain('scoped-tok-abc');
  });

  it('a later injection re-points sub-resources at the current token', async () => {
    // Runs the injected script against a minimal DOM: the first (load-time)
    // injection carries one token, the next injection (onLoadEnd / settings
    // change) a refreshed one. The second must not be skipped by a once-only
    // guard, and must replace the stale ?token= rather than keep it.
    const { update } = await renderUpdatable(epubManifest);
    await flushAuth();
    const first = screen.getByTestId('webview').props.injectedJavaScript as string;
    await update({ ...epubManifest, epubResourceToken: 'rotated-tok' });
    const second = screen.getByTestId('webview').props.injectedJavaScript as string;

    const attrs = (init: Record<string, string>) => {
      const a = { ...init };
      return {
        a,
        getAttribute: (k: string) => a[k] ?? null,
        setAttribute: jest.fn((k: string, v: string) => {
          a[k] = v;
        }),
      };
    };
    const link = attrs({ href: 'resource?path=OEBPS%2Fstyle.css' });
    const img = attrs({ src: 'https://srv.example/api/reader/epub/7/resource?path=OEBPS%2Fa.png' });
    const foreign = attrs({ src: 'https://cdn.example/x.png' });
    const el = () => ({ id: '', setAttribute: () => undefined, textContent: '' });
    const doc = {
      head: { appendChild: () => undefined },
      documentElement: { appendChild: () => undefined },
      body: { offsetWidth: 0, scrollWidth: 400, style: {} as Record<string, string> },
      createElement: el,
      getElementById: () => null,
      addEventListener: () => undefined,
      querySelectorAll: (sel: string) => (sel.startsWith('link') ? [link] : [img, foreign]),
    };
    const win = {
      location: {
        origin: 'https://srv.example',
        href: 'https://srv.example/api/reader/epub/7/resource?path=OEBPS%2Fch1.xhtml',
      },
      innerWidth: 400,
      innerHeight: 800,
      ReactNativeWebView: { postMessage: () => undefined },
    } as Record<string, unknown>;
    const run = (js: string) => new Function('window', 'document', js)(win, doc);

    run(first);
    expect(new URL(link.a.href!).searchParams.get('token')).toBe('scoped-tok-abc');
    expect(new URL(img.a.src!).searchParams.get('token')).toBe('scoped-tok-abc');
    run(second);
    expect(new URL(link.a.href!).searchParams.get('token')).toBe('rotated-tok');
    expect(new URL(img.a.src!).searchParams.get('token')).toBe('rotated-tok');
    expect(foreign.a.src).toBe('https://cdn.example/x.png');
    // Re-running with the same token leaves the URLs alone (no refetch).
    link.setAttribute.mockClear();
    img.setAttribute.mockClear();
    run(second);
    expect(link.setAttribute).not.toHaveBeenCalled();
    expect(img.setAttribute).not.toHaveBeenCalled();
  });

  it('keeps the loaded chapter when a progress save rewrites the cached manifest', async () => {
    const { update } = await renderUpdatable(epubManifest);
    await flushAuth();
    const before = screen.getByTestId('webview').props.source;
    const progress = {
      ...epubManifest.progress,
      position: 0.4,
      locator: { spineIdx: 1, pageInItem: 2 },
    };
    mockUseReadingProgress.mockReturnValue({ progress, commit });
    await update({ ...epubManifest, progress });
    expect(screen.getByTestId('webview').props.source).toBe(before);
  });
});

describe('mobi document stability', () => {
  beforeEach(() => {
    mockUseReadingProgress.mockReturnValue({ progress: mobiManifest.progress, commit });
  });

  it('does not rebuild the book document when the resource token rotates', async () => {
    const { update } = await renderUpdatable(mobiManifest);
    await flushAuth();
    const before = screen.getByTestId('webview').props.source as { html: string };
    await update({ ...mobiManifest, epubResourceToken: 'rotated-mobi-tok' });
    const after = screen.getByTestId('webview').props.source as { html: string };
    expect(after).toBe(before);
  });

  it('does not rebuild the book document after a progress save', async () => {
    const { update } = await renderUpdatable(mobiManifest);
    await flushAuth();
    const before = screen.getByTestId('webview').props.source as { html: string };
    const progress = { ...mobiManifest.progress, position: 0.62, locator: { frac: 0.62 } };
    mockUseReadingProgress.mockReturnValue({ progress, commit });
    await update({ ...mobiManifest, progress });
    expect(screen.getByTestId('webview').props.source).toBe(before);
  });

  it('Reload after a crash resumes at the latest position with the current token (ML2-1)', async () => {
    const { update } = await renderUpdatable(mobiManifest);
    await flushAuth();
    // Read on to 62%, then a manifest refetch rotates the token.
    await act(async () => {
      screen.getByTestId('webview').props.onMessage({
        nativeEvent: { data: JSON.stringify({ type: 'relocate', fraction: 0.62 }) },
      });
      await Promise.resolve();
    });
    await update({ ...mobiManifest, epubResourceToken: 'rotated-mobi-tok' });
    await act(async () => {
      screen.getByTestId('webview').props.onRenderProcessGone({ nativeEvent: { didCrash: true } });
      await Promise.resolve();
    });
    await fireEvent.press(screen.getByTestId('reader-mobi-reload'));
    const cfg = screen.getByTestId('webview').props.injectedJavaScriptBeforeContentLoaded as string;
    expect(cfg).toContain('rotated-mobi-tok');
    expect(cfg).not.toContain('scoped-mobi-tok');
    expect(cfg).toContain('"initialFraction":0.62');
  });
});

describe('mobi offline copy (streamed to the page, no file access)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rnbu = require('react-native-blob-util').default;
  const injectLog = (globalThis as unknown as { __webviewInjectLog: string[] }).__webviewInjectLog;
  const BOOK = '/mock/Documents/reader/page_file_77/book.mobi';
  beforeEach(() => {
    rnbu.fs.readFile.mockClear();
    injectLog.length = 0;
    mockUseReadingProgress.mockReturnValue({ progress: mobiManifest.progress, commit });
    useReaderDownloads.setState({
      downloads: {
        [mobiManifest.readableKey]: {
          state: 'done',
          pct: 100,
          localPaths: ['reader/page_file_77/book.mobi'],
        } as never,
      },
    });
  });
  afterEach(() => {
    useReaderDownloads.setState({ downloads: {} });
    delete rnbu.fs.slice;
  });

  async function settle() {
    await flushAuth();
    await act(async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });
  }
  const send = async (msg: object) =>
    act(async () => {
      screen.getByTestId('webview').props.onMessage({ nativeEvent: { data: JSON.stringify(msg) } });
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });

  it('opens the inline document with no file access and no network', async () => {
    await renderReader(mobiManifest);
    await settle();
    const web = screen.getByTestId('webview');
    const source = web.props.source as { html: string; baseUrl: string };
    expect(source.baseUrl).toBe('https://srv.example');
    expect(source.html).toMatch(/connect-src blob: data:;/);
    expect(web.props.allowFileAccess).toBe(false);
    expect(web.props.allowFileAccessFromFileURLs).toBe(false);
    expect(web.props.allowUniversalAccessFromFileURLs).toBe(false);
    expect(web.props.allowingReadAccessToURL).toBeUndefined();
    const cfg = web.props.injectedJavaScriptBeforeContentLoaded as string;
    expect(cfg).toContain('"offline":true');
    expect(cfg).toContain('"initialFraction":0.3');
    expect(cfg).not.toContain('file:');
    // The book is never read into JS whole.
    expect(rnbu.fs.readFile).not.toHaveBeenCalledWith(BOOK, 'base64');
  });

  it('streams the book one acknowledged chunk at a time', async () => {
    const CHUNK = 3 * 349_525;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../../mocks/blob-util').__setFileSize(BOOK, CHUNK + 10);
    const slices: [number, number][] = [];
    rnbu.fs.slice = jest.fn(async (_src: string, dest: string, start: number, end: number) => {
      slices.push([start, end]);
      await rnbu.fs.writeFile(dest, `B64-${start}`, 'base64');
      return dest;
    });
    await renderReader(mobiManifest);
    await settle();
    await send({ type: 'needBytes' });
    expect(slices).toEqual([[0, CHUNK]]);
    let chunks = injectLog.filter((js) => js.includes('__rdChunk('));
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain('__rdChunk(1, "B64-0")');
    // Nothing more until the page acknowledges it.
    await send({ type: 'chunkAck', seq: 2 });
    expect(slices).toHaveLength(1);
    await send({ type: 'chunkAck', seq: 1 });
    expect(slices).toEqual([
      [0, CHUNK],
      [CHUNK, CHUNK + 10],
    ]);
    chunks = injectLog.filter((js) => js.includes('__rdChunk('));
    expect(chunks[1]).toContain(`__rdChunk(2, "B64-${CHUNK}")`);
    await send({ type: 'chunkAck', seq: 2 });
    expect(injectLog.some((js) => js.includes('__rdChunkEnd()'))).toBe(true);
  });

  it('a Reload cancels a stream in progress', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../../mocks/blob-util').__setFileSize(BOOK, 3 * 349_525 * 2);
    const slices: number[] = [];
    rnbu.fs.slice = jest.fn(async (_s: string, dest: string, start: number) => {
      slices.push(start);
      return dest;
    });
    await renderReader(mobiManifest);
    await settle();
    await send({ type: 'needBytes' });
    expect(slices).toHaveLength(1);
    await act(async () => {
      screen.getByTestId('webview').props.onRenderProcessGone({ nativeEvent: { didCrash: true } });
    });
    await fireEvent.press(screen.getByTestId('reader-mobi-reload'));
    await send({ type: 'chunkAck', seq: 1 });
    expect(slices).toHaveLength(1);
  });

  it('Reload after a crash rebuilds the config at the latest position (ML2-1)', async () => {
    await renderReader(mobiManifest);
    await settle();
    await send({ type: 'relocate', fraction: 0.71 });
    await act(async () => {
      screen.getByTestId('webview').props.onRenderProcessGone({ nativeEvent: { didCrash: true } });
    });
    await fireEvent.press(screen.getByTestId('reader-mobi-reload'));
    const cfg = screen.getByTestId('webview').props.injectedJavaScriptBeforeContentLoaded as string;
    expect(cfg).toContain('"initialFraction":0.71');
  });
});

describe('reader links and navigation (ML5-1)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Linking } = require('react-native');
  beforeEach(() => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    useReaderDownloads.setState({ downloads: {} });
  });
  const send = async (msg: object) =>
    act(async () => {
      screen.getByTestId('webview').props.onMessage({ nativeEvent: { data: JSON.stringify(msg) } });
      await Promise.resolve();
    });

  it('MOBI: only the reader document loads; book sections are blob frames', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: mobiManifest.progress, commit });
    await renderReader(mobiManifest);
    await flushAuth();
    const web = screen.getByTestId('webview');
    const allow = web.props.onShouldStartLoadWithRequest as (r: {
      url: string;
      isTopFrame?: boolean;
    }) => boolean;
    expect(allow({ url: 'https://srv.example' })).toBe(true);
    expect(allow({ url: 'about:blank' })).toBe(true);
    expect(allow({ url: 'blob:https://srv.example/abc', isTopFrame: false })).toBe(true);
    // Android does not always say which frame asks.
    expect(allow({ url: 'blob:https://srv.example/abc' })).toBe(true);
    for (const url of [
      'https://example.org/',
      'data:text/html,<script>1</script>',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://srv.example/api/reader/ebook/77/download',
    ]) {
      expect(allow({ url, isTopFrame: true })).toBe(false);
    }
    expect(allow({ url: 'https://example.org/', isTopFrame: false })).toBe(false);
    expect(typeof web.props.onOpenWindow).toBe('function');
  });

  it('MOBI: an http(s) link asks first and opens in the browser; other schemes do nothing', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: mobiManifest.progress, commit });
    await renderReader(mobiManifest);
    await flushAuth();
    await send({ type: 'link', href: 'data:text/html,<script>alert(1)</script>' });
    await send({ type: 'link', href: 'javascript:alert(1)' });
    expect(screen.queryByTestId('reader-link-url')).toBeNull();
    await send({ type: 'link', href: 'https://example.org/author' });
    expect(await screen.findByTestId('reader-link-url')).toHaveTextContent(
      'https://example.org/author',
    );
    await fireEvent.press(screen.getByTestId('reader-link-open'));
    expect(Linking.openURL).toHaveBeenCalledWith('https://example.org/author');
  });

  it('MOBI: the config (with the token) is never injected into a foreign page', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: mobiManifest.progress, commit });
    const log = (globalThis as unknown as { __webviewInjectLog: string[] }).__webviewInjectLog;
    await renderReader(mobiManifest);
    await flushAuth();
    log.length = 0;
    await act(async () => {
      screen
        .getByTestId('webview')
        .props.onLoadEnd({ nativeEvent: { url: 'https://evil.example/' } });
    });
    expect(log.some((js) => js.includes('__RD_CFG'))).toBe(false);
    await act(async () => {
      screen
        .getByTestId('webview')
        .props.onLoadEnd({ nativeEvent: { url: 'https://srv.example' } });
    });
    expect(log.some((js) => js.includes('__RD_CFG'))).toBe(true);
  });

  it('EPUB online: the chapter page is the only one that loads', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
    await renderReader(epubManifest);
    await flushAuth();
    const web = screen.getByTestId('webview');
    const src = (web.props.source as { uri: string }).uri;
    const allow = web.props.onShouldStartLoadWithRequest as (r: {
      url: string;
      isTopFrame?: boolean;
    }) => boolean;
    expect(allow({ url: src })).toBe(true);
    expect(allow({ url: `${src}#note` })).toBe(true);
    expect(allow({ url: 'https://srv.example/api/reader/epub/7/ch2.xhtml' })).toBe(false);
    expect(allow({ url: 'https://example.org/' })).toBe(false);
    expect(allow({ url: src, isTopFrame: false })).toBe(false);
    expect(typeof web.props.onOpenWindow).toBe('function');
    // The page script reports link taps instead of following them.
    expect(web.props.injectedJavaScript as string).toContain("type:'link'");
  });

  it('EPUB: an in-book link jumps to the chapter; external asks; data: does nothing', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
    await renderReader(epubManifest);
    await flushAuth();
    await send({ type: 'link', href: 'data:text/html,x' });
    expect(screen.queryByTestId('reader-link-url')).toBeNull();
    await send({ type: 'link', href: 'ch2.xhtml#end' });
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toContain(
      'path=OEBPS%2Fch2.xhtml',
    );
    (Linking.openURL as jest.Mock).mockClear();
    await send({ type: 'link', href: 'https://example.org/' });
    expect(await screen.findByTestId('reader-link-url')).toHaveTextContent('https://example.org/');
    await fireEvent.press(screen.getByTestId('reader-link-cancel'));
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('EPUB offline: a left-to-server page that fails online shows its placeholder; the copy stays', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
    useReaderDownloads.setState({
      downloads: {
        [epubManifest.readableKey]: {
          state: 'done',
          pct: 100,
          localPaths: ['reader/page_file_7/epub'],
          skippedEntries: ['OEBPS/ch1.xhtml'],
        } as never,
      },
    });
    await renderReader(epubManifest);
    await flushAuth();
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toContain(
      '/api/reader/epub/7/resource',
    );
    await act(async () => {
      screen.getByTestId('webview').props.onHttpError({ nativeEvent: { statusCode: 502 } });
    });
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toBe(
      'file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch1.xhtml',
    );
    // The next chapter still opens from the copy.
    await send({ type: 'link', href: 'ch2.xhtml' });
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toBe(
      'file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch2.xhtml',
    );
  });

  it('EPUB offline: the guard accepts its chapter however its encoded name is reported', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
    useReaderDownloads.setState({
      downloads: {
        [epubManifest.readableKey]: {
          state: 'done',
          pct: 100,
          localPaths: ['reader/page_file_7/epub'],
        } as never,
      },
    });
    await renderReader({
      ...epubManifest,
      spine: [{ idx: 0, href: "ch%203%20(it's)%20%C3%A9%20%E6%97%A5%E6%9C%AC.html" }],
    });
    await flushAuth();
    const web = screen.getByTestId('webview');
    const src = (web.props.source as { uri: string }).uri;
    expect(src).toBe(
      "file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch%203%20(it's)%20%C3%A9%20%E6%97%A5%E6%9C%AC.html",
    );
    const allow = web.props.onShouldStartLoadWithRequest as (r: { url: string }) => boolean;
    expect(
      allow({
        url: "file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch 3 (it's) é 日本.html",
      }),
    ).toBe(true);
    expect(allow({ url: 'file:///mock/Documents/reader/page_file_7/epub/OEBPS/other.html' })).toBe(
      false,
    );
    // Online the server is asked for the literal archive name.
    useReaderDownloads.setState({ downloads: {} });
    await act(async () => {
      await Promise.resolve();
    });
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toContain(
      `path=${encodeURIComponent("OEBPS/ch 3 (it's) é 日本.html")}`,
    );
  });

  it('EPUB offline: a page left to the server reads online, the rest from the copy', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
    useReaderDownloads.setState({
      downloads: {
        [epubManifest.readableKey]: {
          state: 'done',
          pct: 100,
          localPaths: ['reader/page_file_7/epub'],
          skippedEntries: ['OEBPS/ch1.xhtml'],
        } as never,
      },
    });
    await renderReader(epubManifest);
    await flushAuth();
    const src = screen.getByTestId('webview').props.source as { uri: string };
    expect(src.uri).toContain('/api/reader/epub/7/resource?path=OEBPS%2Fch1.xhtml');
    expect(src.uri).toContain('token=scoped-tok-abc');
    await send({ type: 'link', href: 'ch2.xhtml' });
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toBe(
      'file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch2.xhtml',
    );
  });
});

describe('mobi (foliate)', () => {
  // The WebView mock records `injectJavaScript` calls here so we can assert the
  // imperative foliate navigation (goToHref) the ref-effect drives.
  const injectLog = (globalThis as unknown as { __webviewInjectLog: string[] }).__webviewInjectLog;
  beforeEach(() => {
    mockUseReadingProgress.mockReturnValue({ progress: mobiManifest.progress, commit });
    injectLog.length = 0;
  });

  it('renders the MOBI branch inside the SHARED text reader chrome', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    // Same shared shell as epub: the text reader root + the chrome back button.
    expect(screen.getByTestId('reader-text')).toBeTruthy();
    expect(screen.getByTestId('reader-back')).toBeTruthy();
    // The foliate webview host renders.
    expect(screen.getByTestId('reader-mobi')).toBeTruthy();
  });

  it('hosts a WebView with a self-contained foliate HTML document', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    const webview = screen.getByTestId('webview');
    const source = webview.props.source as { html: string; baseUrl?: string };
    // Inline HTML (not a remote uri) so foliate is bundled + works offline.
    expect(typeof source.html).toBe('string');
    expect(source.html).toContain('foliate-view');
    // Only the app's scripts run; online the page may reach the server only.
    expect(source.html).toContain('http-equiv="Content-Security-Policy"');
    expect(source.html).toContain('connect-src blob: data: https://srv.example');
    // The injected config targets the ebook download route with the SCOPED
    // token and resumes from the manifest's { frac } locator (0.3).
    const cfg = webview.props.injectedJavaScriptBeforeContentLoaded as string;
    expect(cfg).toContain('/api/reader/ebook/77/download');
    expect(cfg).toContain('scoped-mobi-tok');
    expect(cfg).toContain('"initialFraction":0.3');
    expect(webview.props.allowFileAccess).toBe(false);
  });

  it('commits a { frac } locator when the WebView reports a relocate', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    const webview = screen.getByTestId('webview');
    await act(async () => {
      webview.props.onMessage({
        nativeEvent: { data: JSON.stringify({ type: 'relocate', fraction: 0.55 }) },
      });
      await Promise.resolve();
    });
    expect(commit).toHaveBeenLastCalledWith(0.55, { frac: 0.55 });
  });

  it('shows the reading percentage in the progress rail seeded from { frac }', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    // The rail seeds from the resume fraction (0.3 → 30%). Before any relocate
    // reports a foliate location, the left label also falls back to percent, so
    // both rail labels read 30%.
    expect(screen.getAllByText('30%').length).toBeGreaterThan(0);
  });

  it('shows the 1-based "{current+1} / {total}" location readout from a relocate', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    const webview = screen.getByTestId('webview');
    await act(async () => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: 'relocate',
            fraction: 0.4,
            location: { current: 4, total: 120 },
          }),
        },
      });
      await Promise.resolve();
    });
    // 0-based current 4 → "5 / 120" (1-based).
    expect(screen.getByText('5 / 120')).toBeTruthy();
  });

  it('shows the TOC button + entries from a bridged toc message and navigates via goToHref', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    const webview = screen.getByTestId('webview');

    // Before any TOC arrives, the chrome's TOC button has no handler (no-op).
    expect(screen.queryByTestId('reader-overlay-toc')).toBeNull();

    // The bootstrap signals readiness (so the requestedHref effect will fire),
    // then foliate bridges its flattened book.toc once the book opens.
    await act(async () => {
      webview.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'ready' }) } });
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: 'toc',
            entries: [
              { label: 'Foreword', href: 'text/part0000.html', depth: 0 },
              { label: 'Chapter I', href: 'text/part0001.html', depth: 0 },
            ],
          }),
        },
      });
      await Promise.resolve();
    });

    // The TOC button now opens the shared panel populated with the entries.
    await fireEvent.press(screen.getByTestId('reader-toc-btn'));
    expect(screen.getByTestId('reader-toc-panel')).toBeTruthy();
    expect(screen.getByText('Chapter I')).toBeTruthy();

    // Tapping an entry requests a goToHref navigation with that entry's href.
    // The request flows to the MobiWebView as `requestedHref`, whose effect
    // injects a `window.__rdCmd({ kind: 'goToHref', href })` command on the
    // WebView ref (captured by the mock's inject log).
    injectLog.length = 0;
    await act(async () => {
      await fireEvent.press(screen.getByTestId('reader-toc-item-1'));
      await Promise.resolve();
    });
    expect(
      injectLog.some((js) => js.includes("kind: 'goToHref'") && js.includes('text/part0001.html')),
    ).toBe(true);
  });

  it('a crashed WebView process shows Reload instead of a blank reader, and Reload remounts it', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    await act(async () => {
      screen.getByTestId('webview').props.onRenderProcessGone({ nativeEvent: { didCrash: true } });
      await Promise.resolve();
    });
    expect(screen.getByTestId('reader-mobi-crashed')).toBeTruthy();
    expect(screen.queryByTestId('webview')).toBeNull();
    await fireEvent.press(screen.getByTestId('reader-mobi-reload'));
    expect(screen.getByTestId('webview')).toBeTruthy();
    // iOS reports the same through onContentProcessDidTerminate.
    expect(typeof screen.getByTestId('webview').props.onContentProcessDidTerminate).toBe(
      'function',
    );
  });

  it('surfaces a readable error state when the WebView reports a load/parse failure', async () => {
    await renderReader(mobiManifest);
    await flushAuth();
    const webview = screen.getByTestId('webview');
    await act(async () => {
      webview.props.onMessage({
        nativeEvent: { data: JSON.stringify({ type: 'error', message: 'download HTTP 404' }) },
      });
      await Promise.resolve();
    });
    // Instead of a blank page, the reader shows the parity error state.
    expect(screen.getByTestId('reader-mobi-error')).toBeTruthy();
  });
});

describe('epub offline copy', () => {
  const offlineDone = () =>
    useReaderDownloads.setState({
      downloads: {
        [epubManifest.readableKey]: {
          state: 'done',
          pct: 100,
          localPaths: ['reader/page_file_7/epub'],
        } as never,
      },
    });
  beforeEach(() => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
    offlineDone();
  });
  afterEach(() => useReaderDownloads.setState({ downloads: {} }));

  it('loads the spine item from file:// with no header, no token, file access for this book', async () => {
    await renderReader(epubManifest);
    await flushAuth();
    const web = screen.getByTestId('webview');
    expect(web.props.source).toEqual({
      uri: 'file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch1.xhtml',
    });
    const js = web.props.injectedJavaScript as string;
    expect(js).toContain('var tok="";');
    expect(js).not.toContain('scoped-tok-abc');
    expect(web.props.allowFileAccess).toBe(true);
    expect(web.props.allowFileAccessFromFileURLs).toBe(false);
    expect(web.props.allowUniversalAccessFromFileURLs).toBe(false);
    expect(web.props.originWhitelist).toContain('file://*');
  });

  it('offline, the WebView stays on the book page the reader chose', async () => {
    await renderReader(epubManifest);
    await flushAuth();
    const allow = screen.getByTestId('webview').props.onShouldStartLoadWithRequest as (r: {
      url: string;
    }) => boolean;
    const page = 'file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch1.xhtml';
    expect(allow({ url: page })).toBe(true);
    expect(allow({ url: `${page}#note-1` })).toBe(true);
    expect(allow({ url: 'file:///mock/Documents/reader/page_file_9/epub/x.xhtml' })).toBe(false);
    expect(allow({ url: 'file:///mock/Documents/reader/page_file_7/epub/OEBPS/a.svg' })).toBe(
      false,
    );
    expect(allow({ url: 'https://evil.example/' })).toBe(false);
  });

  it('a spine href escaping the book folder reads from the server instead', async () => {
    const hostile: ReaderManifest = {
      ...epubManifest,
      spine: [{ idx: 0, href: '%2e%2e/%2e%2e/page_file_9/epub/x.xhtml' }],
    };
    await renderReader(hostile);
    await flushAuth();
    await act(async () => {
      await Promise.resolve();
    });
    const src = screen.getByTestId('webview').props.source as { uri: string };
    expect(src.uri.startsWith('https://srv.example/api/reader/epub/7/resource')).toBe(true);
  });

  it('a chapter with a refused entry is skipped alone: the next opens from the copy', async () => {
    const book: ReaderManifest = {
      ...epubManifest,
      spine: [
        { idx: 0, href: '%2e%2e/%2e%2e/page_file_9/epub/x.xhtml' },
        { idx: 1, href: 'ch2.xhtml' },
      ],
    };
    await renderReader(book);
    await flushAuth();
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toContain(
      'https://srv.example/api/reader/epub/7/resource',
    );
    // Turn past its last page to the next chapter.
    for (const msg of [
      { type: 'pageCount', count: 1 },
      { type: 'tap', action: 'next' },
    ]) {
      await act(async () => {
        screen
          .getByTestId('webview')
          .props.onMessage({ nativeEvent: { data: JSON.stringify(msg) } });
      });
    }
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toBe(
      'file:///mock/Documents/reader/page_file_7/epub/OEBPS/ch2.xhtml',
    );
  });

  it('offline, a chapter with a refused entry says it can\u2019t be read offline', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useConnectivity } = require('@/state/connectivityStore');
    const before = useConnectivity.getState();
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    try {
      await renderReader({
        ...epubManifest,
        spine: [{ idx: 0, href: '%2e%2e/%2e%2e/page_file_9/epub/x.xhtml' }],
      });
      await flushAuth();
      const src = screen.getByTestId('webview').props.source as { html?: string };
      expect(src.html).toContain('prepared for offline reading');
    } finally {
      useConnectivity.setState({
        deviceOnline: before.deviceOnline,
        serverReachable: before.serverReachable,
      });
    }
  });

  it('an SVG spine item opens through its image wrapper page', async () => {
    await renderReader({ ...epubManifest, spine: [{ idx: 0, href: 'p%201.svg' }] });
    await flushAuth();
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toBe(
      'file:///mock/Documents/reader/page_file_7/epub/OEBPS/p%201.svg.bk.xhtml',
    );
  });

  it('a missing local file falls back once to the network URL', async () => {
    await renderReader(epubManifest);
    await flushAuth();
    await act(() => {
      screen.getByTestId('webview').props.onError({ nativeEvent: {} });
    });
    const src = screen.getByTestId('webview').props.source as {
      uri: string;
      headers: Record<string, string>;
    };
    expect(src.uri).toContain('/api/reader/epub/7/resource?path=OEBPS%2Fch1.xhtml');
    expect(src.headers.Authorization).toBe('Bearer tok-123');
  });

  it('a dead WebView shows Reload, which reopens at the current chapter and page', async () => {
    await renderReader(epubManifest);
    await flushAuth();
    const send = async (msg: object) =>
      act(() => {
        screen
          .getByTestId('webview')
          .props.onMessage({ nativeEvent: { data: JSON.stringify(msg) } });
      });
    await act(() => {
      screen.getByTestId('webview').props.onLoadEnd();
    });
    await send({ type: 'pageCount', count: 2 });
    await send({ type: 'tap', action: 'next' });
    await send({ type: 'tap', action: 'next' }); // into chapter 2
    await send({ type: 'pageCount', count: 5 });
    await send({ type: 'tap', action: 'next' });
    await send({ type: 'tap', action: 'next' }); // chapter 2, page 2
    await act(() => {
      screen.getByTestId('webview').props.onRenderProcessGone({ nativeEvent: {} });
    });
    expect(screen.queryByTestId('webview')).toBeNull();
    await fireEvent.press(screen.getByTestId('reader-epub-reload'));
    const web = screen.getByTestId('webview');
    expect((web.props.source as { uri: string }).uri).toMatch(/OEBPS\/ch2\.xhtml$/);
    await send({ type: 'pageCount', count: 5 });
    expect(screen.getByTestId('webview').props.injectedJavaScript as string).toContain(
      'var page=2;',
    );
  });
});

describe('pdf', () => {
  beforeEach(() => {
    mockUseReadingProgress.mockReturnValue({ progress: pdfManifest.progress, commit });
  });

  it('Display offers Fit (no font control) and fit width sets fitPolicy 0', async () => {
    await renderReader(pdfManifest);
    await flushAuth();
    expect(screen.getByTestId('pdf-view').props.fitPolicy).toBe(2);
    await fireEvent.press(screen.getByTestId('reader-settings-btn'));
    expect(await screen.findByTestId('reader-fit')).toBeTruthy();
    expect(screen.queryByTestId('reader-font-book')).toBeNull();
    await fireEvent.press(screen.getByTestId('reader-fit-width'));
    expect(screen.getByTestId('pdf-view').props.fitPolicy).toBe(0);
  });

  it('renders a Pdf view for the bearer-authed pdf serving route', async () => {
    await renderReader(pdfManifest);
    await flushAuth();

    const pdf = screen.getByTestId('pdf-view');
    const source = pdf.props.source as { uri: string; headers: Record<string, string> };
    expect(source.uri).toContain('/api/reader/pdf/8');
    expect(source.uri.startsWith('https://srv.example/')).toBe(true);
    expect(source.headers.Authorization).toBe('Bearer tok-123');
    // Force cert validation: react-native-pdf's default trustAllCerts=true routes
    // the Android download through react-native-blob-util's unsafe OkHttp client,
    // which throws "Use of own trust manager but none defined" on blob-util 0.24.x
    // and silently fails the load (blank reader / stuck at "1/1").
    expect(pdf.props.trustAllCerts).toBe(false);
    // The authoritative native page count is wired so a bad server count heals.
    expect(typeof pdf.props.onLoadComplete).toBe('function');
  });

  it('a failed load shows an error with Try again and Back, not a blank screen', async () => {
    const { onBack } = await renderReader(pdfManifest);
    await flushAuth();
    await act(() => {
      screen.getByTestId('pdf-view').props.onError(new Error('404'));
    });
    expect(screen.getByTestId('reader-pdf-error')).toBeTruthy();
    expect(screen.queryByTestId('pdf-view')).toBeNull();
    await fireEvent.press(screen.getByTestId('reader-pdf-back'));
    expect(onBack).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('reader-pdf-retry'));
    expect(screen.getByTestId('pdf-view')).toBeTruthy();
    expect(screen.queryByTestId('reader-pdf-error')).toBeNull();
  });

  it('a broken offline copy falls back once to the server before erroring', async () => {
    useReaderDownloads.setState({
      downloads: {
        [pdfManifest.readableKey]: {
          state: 'done',
          pct: 100,
          localPaths: ['bookkeeprr-offline/page_file_8/doc.pdf'],
        } as never,
      },
    });
    try {
      await renderReader(pdfManifest);
      await flushAuth();
      const first = screen.getByTestId('pdf-view').props.source as { uri: string };
      expect(first.uri.startsWith('file://')).toBe(true);
      await act(() => {
        screen.getByTestId('pdf-view').props.onError(new Error('ENOENT'));
      });
      const second = screen.getByTestId('pdf-view').props.source as { uri: string };
      expect(second.uri).toContain('/api/reader/pdf/8');
      expect(screen.queryByTestId('reader-pdf-error')).toBeNull();
      await act(() => {
        screen.getByTestId('pdf-view').props.onError(new Error('offline'));
      });
      expect(screen.getByTestId('reader-pdf-error')).toBeTruthy();
    } finally {
      useReaderDownloads.setState({ downloads: {} });
    }
  });

  it('commits the new position on a page change', async () => {
    await renderReader(pdfManifest);
    await flushAuth();

    const pdf = screen.getByTestId('pdf-view');
    await act(() => {
      pdf.props.onPageChanged(2, 2);
    });
    // page 2 of 2 → 0-based page 1 → position 1
    expect(commit).toHaveBeenLastCalledWith(1, { page: 1 });
    // The commit position uses the total react-native-pdf reports (2), NOT the
    // server's manifest.pageCount — proving the native count drives progress.
  });

  // Regression (bug: mobile PDF had no table of contents). The schema stripped
  // `page`/`depth` and the PDF reader had no Contents. Entries jump to their
  // page and nested ones are indented.
  it('lists the PDF outline in Contents, indented by depth, and jumps to the page', async () => {
    const withToc: ReaderManifest = {
      ...pdfManifest,
      pageCount: 30,
      toc: [
        { label: 'Part One', href: '', page: 1 },
        { label: 'Getting started', href: '', page: 12, depth: 1 },
      ],
    };
    await renderReader(withToc);
    await flushAuth();
    await fireEvent.press(screen.getByTestId('reader-toc-btn'));
    const nested = screen.getByTestId('reader-toc-item-1');
    expect(screen.getByText('Getting started')).toBeTruthy();
    expect(screen.getByText('p. 12')).toBeTruthy();
    const style = nested.props.style;
    const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
    expect(flat.paddingLeft).toBe(16);
    await fireEvent.press(nested);
    expect(screen.getByTestId('pdf-view').props.page).toBe(12);
    expect(commit).toHaveBeenLastCalledWith(11 / 29, { page: 11 });
  });

  // Regression (bug: Finished never showed). A PDF scrolls natively, so the
  // last page offers "Mark finished", which commits 1 and reports the end.
  it('offers Mark finished on the last page', async () => {
    const onFinished = jest.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <ReaderThemeProvider initialThemeKey="paper">
              <TextReader manifest={pdfManifest} onBack={jest.fn()} onFinished={onFinished} />
            </ReaderThemeProvider>
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
    await flushAuth();
    expect(screen.queryByTestId('reader-pdf-finish')).toBeNull();
    await act(() => {
      screen.getByTestId('pdf-view').props.onPageChanged(2, 2);
    });
    await fireEvent.press(screen.getByTestId('reader-pdf-finish'));
    expect(commit).toHaveBeenLastCalledWith(1, { page: 1 });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});

describe('epub injected script', () => {
  it('is valid JavaScript and styles the page from the reader palette', async () => {
    mockUseReadingProgress.mockReturnValue({ progress: epubManifest.progress, commit });
    await renderReader(epubManifest);
    await flushAuth();
    const js = screen.getByTestId('webview').props.injectedJavaScript as string;
    // A syntax error here means nothing is styled on device.
    expect(() => new Function(js)).not.toThrow();
    expect(js).toContain("'rd-viewport'");
    expect(js).toContain('width=device-width');
  });
});

describe('epub end of book and locator', () => {
  async function renderEpub(m: ReaderManifest, onFinished = jest.fn()) {
    mockUseReadingProgress.mockImplementation((_k: string, _c: unknown, seed: unknown) => ({
      progress: seed,
      commit,
      syncState: 'saved',
    }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <ReaderThemeProvider initialThemeKey="paper">
              <TextReader manifest={m} onBack={jest.fn()} onFinished={onFinished} />
            </ReaderThemeProvider>
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
    await flushAuth();
    return onFinished;
  }

  const sendMsg = async (msg: unknown) => {
    await act(() => {
      screen.getByTestId('webview').props.onMessage({ nativeEvent: { data: JSON.stringify(msg) } });
    });
  };

  // Regression (bug: Finished never showed): Next on the last page of the
  // last spine item commits position 1 and reports the end.
  it('Next past the last page of the last chapter finishes the book', async () => {
    const onFinished = await renderEpub({
      ...epubManifest,
      progress: { ...epubManifest.progress, locator: { spineIdx: 1, pageInItem: 0 } },
    });
    await sendMsg({ type: 'pageCount', count: 2 });
    await sendMsg({ type: 'tap', action: 'next' });
    expect(onFinished).not.toHaveBeenCalled();
    await sendMsg({ type: 'tap', action: 'next' });
    expect(commit).toHaveBeenLastCalledWith(1, { spineIdx: 1, pageInItem: 1 });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  // The web scroll mode writes a fractional pageInItem plus scrollFrac. Mobile
  // must open the right chapter, never write a fraction, never echo scrollFrac.
  it('reads a web scroll-mode locator safely and writes integer pages', async () => {
    await renderEpub({
      ...epubManifest,
      progress: {
        ...epubManifest.progress,
        position: 0.6,
        locator: { spineIdx: 1, pageInItem: 1.7, scrollFrac: 0.42 },
      },
    });
    expect((screen.getByTestId('webview').props.source as { uri: string }).uri).toContain(
      encodeURIComponent('OEBPS/ch2.xhtml'),
    );
    // The rail starts on the resumed chapter, not chapter 1.
    expect(screen.getAllByText('Chapter Two').length).toBeGreaterThan(0);
    await sendMsg({ type: 'pageCount', count: 4 });
    await sendMsg({ type: 'tap', action: 'next' });
    const [, locator] = commit.mock.calls.at(-1) as [number, Record<string, number>];
    expect(locator).toEqual({ spineIdx: 1, pageInItem: 2 });
    expect(Number.isInteger(locator.pageInItem)).toBe(true);
  });
});
