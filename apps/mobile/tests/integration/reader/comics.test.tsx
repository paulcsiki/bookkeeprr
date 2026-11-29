import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { flushReaderSettings } from '@/features/reader/lib/reader-settings';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import type { ReaderManifest } from '@/api/schemas';

// Drive the auth context with a fixed bearer token + server URL so the page
// image URIs and Authorization header are deterministic.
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
import { useReaderDownloads } from '@/state/readerDownloadsStore';
import { refreshSession } from '@/auth/session-refresh';
import { getLiveCreds } from '@/auth/live-session';

// Capture the readableKey + commits the reader makes so we can assert the
// page→position write happens on a turn, without a network round-trip.
const commit = jest.fn();
const mockUseReadingProgress = jest.fn();
jest.mock('@/api/hooks/useReadingProgress', () => ({
  useReadingProgress: (...args: unknown[]) => mockUseReadingProgress(...args),
}));

const manifest: ReaderManifest = {
  readableKey: 'page:file:42',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Berserk',
  seriesId: 1,
  volumeId: 7,
  volumeLabel: 'Vol. 1',
  pageCount: 3,
  progress: {
    readableKey: 'page:file:42',
    position: 0,
    locator: { page: 0 },
    finished: false,
    restartedFromFinish: false,
  },
};

async function renderReader(onBack = jest.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="oled">
            <ComicsReader manifest={manifest} onBack={onBack} />
          </ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  return { ...utils, onBack };
}

/** Wait one microtask tick so AuthProvider settles to authenticated. */
async function flushAuth() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(async () => {
  // Reader settings persist across tests in AsyncStorage (e.g. a test that
  // switches to webtoon); start every test from defaults.
  await flushReaderSettings();
  await AsyncStorage.clear();
  commit.mockClear();
  mockUseReadingProgress.mockReset();
  mockUseReadingProgress.mockReturnValue({ progress: manifest.progress, commit });
  // Default: no offline download — the reader streams from the network.
  useReaderDownloads.setState({ downloads: {} });
});

it('renders the active comic page from the bearer-authed serving route', async () => {
  await renderReader();
  await flushAuth();

  const page = screen.getByTestId('reader-comic-page');
  const source = page.props.source as { uri: string; headers: Record<string, string> };
  expect(source.uri).toBe('https://srv.example/api/reader/comics/42/page/0');
  expect(source.headers.Authorization).toBe('Bearer tok-123');
});

it('loads the local file:// page when an offline download is done', async () => {
  // Seed a completed offline download for this readable.
  // localPaths are now RELATIVE to DocumentDir (the mock is '/mock/Documents').
  useReaderDownloads.setState({
    downloads: {
      'page:file:42': {
        state: 'done',
        pct: 100,
        bytes: 0,
        localPath: 'reader/page_file_42/page-0',
        localPaths: [
          'reader/page_file_42/page-0',
          'reader/page_file_42/page-1',
          'reader/page_file_42/page-2',
        ],
      },
    },
  });

  await renderReader();
  await flushAuth();

  const page = screen.getByTestId('reader-comic-page');
  const source = page.props.source as { uri: string; headers?: Record<string, string> };
  // resolveOffline() prepends the mock DocumentDir before toFileUri().
  expect(source.uri).toBe('file:///mock/Documents/reader/page_file_42/page-0');
  // A local file carries no Authorization header.
  expect(source.headers).toBeUndefined();
});

it('passes the manifest readableKey to useReadingProgress', async () => {
  await renderReader();
  await flushAuth();
  expect(mockUseReadingProgress).toHaveBeenCalledWith(
    'page:file:42',
    expect.objectContaining({ seriesId: 1, contentType: 'comic' }),
    manifest.progress,
  );
});

it('a forward tap advances the rendered page and commits the new position', async () => {
  await renderReader();
  await flushAuth();

  // Tap the right edge of a 400px-wide overlay (relX ~0.875 → forward in LTR).
  const overlay = screen.getByTestId('reader-tap-overlay');
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  await fireEvent(overlay, 'press', { nativeEvent: { locationX: 350, locationY: 400 } });

  const page = screen.getByTestId('reader-comic-page');
  const source = page.props.source as { uri: string };
  expect(source.uri).toBe('https://srv.example/api/reader/comics/42/page/1');
  // page 1 of 3 → position 0.5
  expect(commit).toHaveBeenLastCalledWith(0.5, { page: 1 });
});

it('a left-swipe advances the page (LTR), without a competing tap', async () => {
  await renderReader();
  await flushAuth();

  const overlay = screen.getByTestId('reader-tap-overlay');
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  // Press starts on the right, releases far to the left → a leftward swipe.
  await fireEvent(overlay, 'pressIn', { nativeEvent: { locationX: 320, locationY: 400 } });
  await fireEvent(overlay, 'press', { nativeEvent: { locationX: 60, locationY: 400 } });

  const page = screen.getByTestId('reader-comic-page');
  const source = page.props.source as { uri: string };
  expect(source.uri).toBe('https://srv.example/api/reader/comics/42/page/1');
  // Swiped forward exactly one page (no tap-zone "back" firing on release).
  expect(commit).toHaveBeenLastCalledWith(0.5, { page: 1 });
});

it('a center tap toggles the chrome', async () => {
  await renderReader();
  await flushAuth();
  expect(screen.getByTestId('reader-chrome-top').props.pointerEvents).toBe('auto');

  const overlay = screen.getByTestId('reader-tap-overlay');
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  await fireEvent(overlay, 'press', { nativeEvent: { locationX: 200, locationY: 400 } });

  // The bars slide away and stop taking touches.
  expect(screen.getByTestId('reader-chrome-top').props.pointerEvents).toBe('none');
  expect(screen.getByTestId('reader-chrome-bottom').props.pointerEvents).toBe('none');
});

it('renders the back affordance and forwards onBack', async () => {
  const { onBack } = await renderReader();
  await flushAuth();
  await fireEvent.press(screen.getByTestId('reader-back'));
  expect(onBack).toHaveBeenCalled();
});

it('switches webtoon pages to the offline copy when a download completes mid-session', async () => {
  // Start with no offline copy — the reader is streaming.
  await renderReader();
  await flushAuth();

  // Switch to webtoon (continuous-scroll) layout.
  await fireEvent.press(screen.getByTestId('reader-settings-btn'));
  await fireEvent.press(screen.getByTestId('reader-layout-scroll'));
  await fireEvent.press(screen.getByTestId('sheet-close'));

  // No download yet: the list has no offline re-render trigger.
  expect(screen.getByTestId('reader-webtoon').props.extraData ?? null).toBeNull();

  // The background download for THIS readable finishes while the reader is open.
  // localPaths are now RELATIVE to DocumentDir (the mock is '/mock/Documents').
  const localPaths = [
    'reader/page_file_42/page-0',
    'reader/page_file_42/page-1',
    'reader/page_file_42/page-2',
  ];
  await act(async () => {
    useReaderDownloads.setState({
      downloads: { 'page:file:42': { state: 'done', pct: 100, bytes: 0, localPaths } },
    });
    await Promise.resolve();
  });

  // The webtoon list must be told its item content changed (FlashList only
  // re-renders materialized cells on a data/extraData change), so already-shown
  // pages flip to the local file:// copy instead of streaming until remount.
  expect(screen.getByTestId('reader-webtoon').props.extraData).toEqual(localPaths);
});

it('webtoon scroll commits progress for the first visible page', async () => {
  await renderReader();
  await flushAuth();

  // Switch to webtoon layout via settings.
  await fireEvent.press(screen.getByTestId('reader-settings-btn'));
  await fireEvent.press(screen.getByTestId('reader-layout-scroll'));
  // Dismiss the settings overlay so the webtoon list is interactable.
  await fireEvent.press(screen.getByTestId('sheet-close'));

  const list = screen.getByTestId('reader-webtoon');
  // The mock surfaces `onViewableItemsChanged`; simulate page 2 scrolling in.
  await act(() => {
    list.props.onViewableItemsChanged({
      viewableItems: [{ index: 2, isViewable: true }],
    });
  });

  // page 2 of 3 → position 1
  expect(commit).toHaveBeenLastCalledWith(1, { page: 2 });
});

// Regression (bug: the Finished screen never showed): Next on the last page
// must commit position 1 and report the end instead of clamping.
it('Next on the last page commits position 1 and reports onFinished', async () => {
  const onFinished = jest.fn();
  mockUseReadingProgress.mockReturnValue({
    progress: { ...manifest.progress, locator: { page: 2 } },
    commit,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="oled">
            <ComicsReader manifest={manifest} onBack={jest.fn()} onFinished={onFinished} />
          </ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await flushAuth();
  const overlay = screen.getByTestId('reader-tap-overlay');
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  // Berserk is a comic (LTR): the right edge is Next.
  await fireEvent(overlay, 'press', { nativeEvent: { locationX: 380, locationY: 400 } });
  expect(commit).toHaveBeenLastCalledWith(1, { page: 2 });
  expect(onFinished).toHaveBeenCalledTimes(1);
});

// Regression (bug: bookmarks were not saved): the bookmark button posts the
// page to the server and the button then shows it as bookmarked.
it('the bookmark button saves the current page on the server', async () => {
  const posted: unknown[] = [];
  const saved: unknown[] = [];
  server.use(
    http.get('https://srv.example/api/reader/bookmarks/:key', () =>
      HttpResponse.json({ bookmarks: saved }),
    ),
    http.post('https://srv.example/api/reader/bookmarks/:key', async ({ request }) => {
      const body = (await request.json()) as { position: number; locator: unknown; label: string };
      posted.push(body);
      const created = {
        id: 5,
        readableKey: 'page:file:42',
        position: body.position,
        locator: body.locator,
        label: body.label,
        excerpt: null,
        note: null,
        deviceName: null,
        createdAt: '2026-11-21T10:00:00.000Z',
      };
      saved.push(created);
      return HttpResponse.json(
        {
          id: 5,
          readableKey: 'page:file:42',
          position: body.position,
          locator: body.locator,
          label: body.label,
          excerpt: null,
          note: null,
          deviceName: null,
          createdAt: '2026-11-21T10:00:00.000Z',
        },
        { status: 201 },
      );
    }),
  );
  await renderReader();
  await flushAuth();
  await fireEvent.press(screen.getByTestId('reader-bookmark-btn'));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({ locator: { page: 0 }, label: 'Page 1' });
  await waitFor(() =>
    expect(screen.getByTestId('reader-bookmark-btn').props.accessibilityLabel).toBe(
      'Remove bookmark',
    ),
  );
});

it('a page that fails to load shows in place with Retry', async () => {
  await renderReader();
  await flushAuth();
  await fireEvent(screen.getByTestId('reader-comic-page'), 'error');
  expect(screen.getByTestId('reader-page-failed')).toBeTruthy();
  expect(screen.getByText('Page 1 didn’t load')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('reader-page-retry'));
  const uri = (screen.getByTestId('reader-comic-page').props.source as { uri: string }).uri;
  expect(uri).toContain('__retry=1');
});

// MR-5: after a token refresh, pages fetched from then on send the new bearer.
it('pages loaded after a token refresh send the new bearer', async () => {
  server.use(
    http.post('https://srv.example/api/mobile/auth/refresh', () =>
      HttpResponse.json({
        token: 'tok-456',
        refreshToken: 'r2',
        expiresAt: '2099-06-01T00:00:00Z',
      }),
    ),
  );
  await renderReader();
  await flushAuth();
  await act(async () => {
    await refreshSession(getLiveCreds()!);
  });
  const overlay = screen.getByTestId('reader-tap-overlay');
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } });
  await fireEvent(overlay, 'press', { nativeEvent: { locationX: 350, locationY: 400 } });
  const source = screen.getByTestId('reader-comic-page').props.source as {
    uri: string;
    headers: Record<string, string>;
  };
  expect(source.uri).toBe('https://srv.example/api/reader/comics/42/page/1');
  expect(source.headers.Authorization).toBe('Bearer tok-456');
});
