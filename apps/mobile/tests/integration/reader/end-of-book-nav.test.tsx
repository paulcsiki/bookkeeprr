import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import type { ReaderManifest } from '@/api/schemas';

// Unauthenticated: the end-of-book auto-download block is skipped; these
// tests are about the shell's Finished screen, handoff, loading and error.
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue(null),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const mockUseReaderManifest = jest.fn();
jest.mock('@/api/hooks/useReaderManifest', () => ({
  useReaderManifest: (...args: unknown[]) => mockUseReaderManifest(...args),
}));

const mockUseSeries = jest.fn();
jest.mock('@/api/hooks/useSeries', () => ({
  useSeries: (...args: unknown[]) => mockUseSeries(...args),
}));

const mockPeers = jest.fn();
jest.mock('@/api/hooks/usePeers', () => ({
  usePeers: (...args: unknown[]) => mockPeers(...args),
}));

// Stub ComicsReader: it reports the seed it was opened with and exposes a
// control standing in for "paged past the last page".
const mounts: { page: unknown; position: number }[] = [];
// Every manifest the player renders with (re-renders included), to see
// refetched manifests reach it.
const renders: { token: string | undefined; position: number }[] = [];
jest.mock('@/features/reader/ComicsReader', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View, Pressable, Text } = require('react-native');
  return {
    ComicsReader: ({
      manifest,
      onFinished,
    }: {
      manifest: {
        epubResourceToken?: string;
        progress: { locator: unknown; position: number };
      };
      onFinished: () => void;
    }) => {
      renders.push({ token: manifest.epubResourceToken, position: manifest.progress.position });
      React.useEffect(() => {
        mounts.push({ page: manifest.progress.locator, position: manifest.progress.position });
      }, [manifest]);
      return React.createElement(
        View,
        { testID: 'reader-comics' },
        React.createElement(
          Pressable,
          { testID: 'reach-end', onPress: onFinished },
          React.createElement(Text, null, 'end'),
        ),
      );
    },
  };
});

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      goBack: mockGoBack,
      push: mockPush,
      replace: mockReplace,
      navigate: jest.fn(),
      getParent: () => ({ navigate: jest.fn() }),
    }),
    useRoute: () => ({
      params: { fileId: '42', title: 'Berserk', coverUrl: null, contentType: 'comic' },
      key: 'r',
      name: 'Reader',
    }),
  };
});

import Reader from '@/screens/reader/Reader';

async function renderReader() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Reader />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const comicsManifest: ReaderManifest = {
  readableKey: 'page:file:42',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Berserk',
  seriesId: 1,
  volumeId: 7,
  volumeLabel: 'Vol. 1',
  pageCount: 200,
  progress: {
    readableKey: 'page:file:42',
    position: 0.4,
    locator: { page: 80 },
    finished: false,
    restartedFromFinish: false,
  },
};

beforeEach(() => {
  mounts.length = 0;
  renders.length = 0;
  mockPush.mockClear();
  mockReplace.mockClear();
  mockGoBack.mockClear();
  mockUseReaderManifest.mockReset();
  mockUseSeries.mockReset();
  mockPeers.mockReset();
  mockPeers.mockReturnValue({ peers: [], isLoading: false });
  mockUseReaderManifest.mockReturnValue({ isLoading: false, isError: false, data: comicsManifest });
  mockUseSeries.mockReturnValue({
    data: {
      volumesList: [
        { id: 7, number: 1, libraryFileId: 42, title: 'Vol. 1' },
        { id: 8, number: 2, libraryFileId: 43, title: 'Vol. 2' },
      ],
    },
  });
});

// Regression (bug: the Finished screen never showed). The shell only showed
// it for `finished && !restartedFromFinish`, which the server never sends;
// reaching the end now swaps in the Finished screen.
it('shows the Finished screen when the reader moves past the end', async () => {
  await renderReader();
  expect(screen.queryByTestId('reader-finished')).toBeNull();
  await fireEvent.press(screen.getByTestId('reach-end'));
  expect(screen.getByTestId('reader-finished')).toBeTruthy();
});

it('a reopened finished book (as the server sends it) opens the reader, not Finished', async () => {
  mockUseReaderManifest.mockReturnValue({
    isLoading: false,
    isError: false,
    data: {
      ...comicsManifest,
      progress: { ...comicsManifest.progress, finished: true, restartedFromFinish: true },
    },
  });
  await renderReader();
  expect(screen.getByTestId('reader-comics')).toBeTruthy();
  expect(screen.queryByTestId('reader-finished')).toBeNull();
});

// Up next replaces (not pushes) the reader, so back still exits the reader.
it('Up next from the manifest replaces the reader with the next volume', async () => {
  mockUseReaderManifest.mockReturnValue({
    isLoading: false,
    isError: false,
    data: {
      ...comicsManifest,
      upNext: { volumeId: 9, title: 'Vol. 3', reader: 'comics', fileId: 55, coverUrl: null },
    },
  });
  await renderReader();
  await fireEvent.press(screen.getByTestId('reach-end'));
  expect(screen.getByText('Berserk, Vol. 3')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('reader-finished-next'));
  expect(mockReplace).toHaveBeenCalledWith('Reader', { fileId: '55' });
  expect(mockPush).not.toHaveBeenCalled();
});

it('falls back to the series volume list for Up next', async () => {
  await renderReader();
  await fireEvent.press(screen.getByTestId('reach-end'));
  await fireEvent.press(screen.getByTestId('reader-finished-next'));
  expect(mockReplace).toHaveBeenCalledWith('Reader', { fileId: '43' });
});

it('without a next volume offers Start over, which reopens at the start', async () => {
  mockUseSeries.mockReturnValue({
    data: { volumesList: [{ id: 7, number: 1, libraryFileId: 42 }] },
  });
  await renderReader();
  await fireEvent.press(screen.getByTestId('reach-end'));
  expect(screen.queryByTestId('reader-finished-next')).toBeNull();
  await fireEvent.press(screen.getByTestId('reader-finished-start-over'));
  expect(screen.getByTestId('reader-comics')).toBeTruthy();
  expect(mounts.at(-1)).toEqual({ page: { page: 0 }, position: 0 });
});

it('Back to series leaves the reader', async () => {
  await renderReader();
  await fireEvent.press(screen.getByTestId('reach-end'));
  await fireEvent.press(screen.getByTestId('reader-finished-back'));
  expect(mockGoBack).toHaveBeenCalled();
});

// Regression (bug: handoff Resume did nothing). The shell stored the peer's
// position but never handed it to the player; Jump must reopen it there.
it('handoff Jump reopens the player at the peer position', async () => {
  mockPeers.mockReturnValue({
    peers: [
      {
        deviceId: 'web',
        deviceName: 'the web',
        position: 0.7,
        updatedAt: new Date().toISOString(),
      },
    ],
    isLoading: false,
  });
  await renderReader();
  expect(screen.getByTestId('reader-handoff')).toBeTruthy();
  expect(screen.getByText('You’re further ahead on the web')).toBeTruthy();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reader-handoff-jump'));
  });
  expect(screen.queryByTestId('reader-handoff')).toBeNull();
  // 0.7 of 200 pages → page index 139.
  expect(mounts.at(-1)).toEqual({ page: { page: 139 }, position: 0.7 });
});

// Regression (bug: after a jump the reader kept a frozen manifest copy, so a
// token refresh never reached it and EPUB resources 401'd an hour later).
it('a refetched manifest still reaches the player after a handoff Jump', async () => {
  mockPeers.mockReturnValue({
    peers: [
      {
        deviceId: 'web',
        deviceName: 'the web',
        position: 0.7,
        updatedAt: new Date().toISOString(),
      },
    ],
    isLoading: false,
  });
  mockUseReaderManifest.mockReturnValue({
    isLoading: false,
    isError: false,
    data: { ...comicsManifest, epubResourceToken: 'tok-1' },
  });
  const view = await renderReader();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reader-handoff-jump'));
  });
  expect(renders.at(-1)).toEqual({ token: 'tok-1', position: 0.7 });

  // The periodic refresh lands: a new token, and the server's (older) progress.
  mockUseReaderManifest.mockReturnValue({
    isLoading: false,
    isError: false,
    data: { ...comicsManifest, epubResourceToken: 'tok-2' },
  });
  await view.rerender(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={new QueryClient()}>
          <Reader />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  // The new token reaches the player, the jump position stays.
  expect(renders.at(-1)).toEqual({ token: 'tok-2', position: 0.7 });
  expect(screen.getByTestId('reader-comics')).toBeTruthy();
});

it('loading shows the title and a Cancel that leaves the reader', async () => {
  mockUseReaderManifest.mockReturnValue({ isLoading: true, isError: false, data: undefined });
  await renderReader();
  expect(screen.getByTestId('reader-loading')).toBeTruthy();
  expect(screen.getAllByText('Berserk').length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByTestId('reader-loading-cancel'));
  expect(mockGoBack).toHaveBeenCalled();
});

it('error offers Try again and Back, without the raw error text', async () => {
  const refetch = jest.fn();
  mockUseReaderManifest.mockReturnValue({
    isLoading: false,
    isError: true,
    data: undefined,
    error: new Error('ENOENT /media/x.cbz'),
    refetch,
  });
  await renderReader();
  expect(screen.queryByText('ENOENT /media/x.cbz')).toBeNull();
  await fireEvent.press(screen.getByTestId('reader-error-retry'));
  expect(refetch).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('reader-error-back'));
  expect(mockGoBack).toHaveBeenCalled();
});
