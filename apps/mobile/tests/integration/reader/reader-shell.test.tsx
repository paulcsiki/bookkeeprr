import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import type { ReaderManifest } from '@/api/schemas';

// Provide a stable token so ReaderSurface's usePeers (which calls useAuth)
// finds an AuthProvider. DS11d added usePeers to ReaderSurface.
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

// The Reader screen reads route params and calls useReaderManifest. We mock the
// hook module so each case can drive loading / error / success states without a
// network round-trip. (The MSW-backed parse is covered in the hooks test.)
const mockUseReaderManifest = jest.fn();
jest.mock('@/api/hooks/useReaderManifest', () => ({
  useReaderManifest: (...args: unknown[]) => mockUseReaderManifest(...args),
}));

// Offline: the stored manifest of a finished download stands in for the
// server's. Each case drives what the disk lookup returns.
const mockLoadOfflineManifest = jest.fn();
jest.mock('@/state/readerDownloadsStore', () => ({
  ...jest.requireActual('@/state/readerDownloadsStore'),
  loadOfflineManifest: (...args: unknown[]) => mockLoadOfflineManifest(...args),
}));
const mockWriteStored = jest.fn();
jest.mock('@/features/reader/lib/offline-download', () => ({
  ...jest.requireActual('@/features/reader/lib/offline-download'),
  writeStoredReaderManifest: (...args: unknown[]) => mockWriteStored(...args),
}));

// Online unless a case says otherwise: earlier cases' background requests can
// flip the shared connectivity store, so pin what the reader sees.
jest.mock('@/features/system/online', () => ({
  ...jest.requireActual('@/features/system/online'),
  useIsOnline: () => true,
}));

// The shell's job is dispatch, not the comics internals (covered in
// comics.test.tsx). Stub ComicsReader with a lightweight surface carrying the
// contract testIDs so the shell test stays free of the auth/progress wiring the
// real reader needs.
jest.mock('@/features/reader/ComicsReader', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View, Pressable, Text } = require('react-native');
  return {
    ComicsReader: ({ onBack }: { onBack: () => void }) =>
      React.createElement(
        View,
        { testID: 'reader-comics' },
        React.createElement(
          Pressable,
          { testID: 'reader-back', onPress: onBack },
          React.createElement(Text, null, 'back'),
        ),
      ),
  };
});

// Capture goBack so we can assert the back chevron pops the screen.
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ goBack: mockGoBack, navigate: jest.fn() }),
    useRoute: () => ({ params: { fileId: '42' }, key: 'r', name: 'Reader' }),
  };
});

import Reader from '@/screens/reader/Reader';
import { useReaderDownloads } from '@/state/readerDownloadsStore';

async function renderReader() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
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
    position: 0,
    locator: { page: 1 },
    finished: false,
    restartedFromFinish: false,
  },
};

beforeEach(() => {
  mockGoBack.mockClear();
  mockUseReaderManifest.mockReset();
  mockLoadOfflineManifest.mockReset();
  mockLoadOfflineManifest.mockResolvedValue(null);
  mockWriteStored.mockReset();
  useReaderDownloads.setState({ downloads: {} });
});

it('passes the numeric fileId from route params to the hook', async () => {
  mockUseReaderManifest.mockReturnValue({ isLoading: true, isError: false, data: undefined });
  await renderReader();
  expect(mockUseReaderManifest).toHaveBeenCalledWith({ fileId: 42 });
});

it('shows a loading indicator while the manifest loads', async () => {
  mockUseReaderManifest.mockReturnValue({ isLoading: true, isError: false, data: undefined });
  await renderReader();
  expect(screen.getByTestId('reader-loading')).toBeTruthy();
});

it('shows an error message when the manifest fails', async () => {
  mockUseReaderManifest.mockReturnValue({ isLoading: false, isError: true, data: undefined });
  await renderReader();
  expect(screen.getByTestId('reader-error')).toBeTruthy();
});

it('maps the failure to a sentence and never shows the raw request string', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ApiError } = require('@/api/client') as typeof import('@/api/client');
  mockUseReaderManifest.mockReturnValue({
    isLoading: false,
    isError: true,
    data: undefined,
    error: new ApiError(415, null, 'GET /api/reader/manifest?fileId=42 failed: 415'),
  });
  await renderReader();
  expect(screen.getByTestId('reader-error-body')).toHaveTextContent(
    "This format can't be opened in the app.",
  );
  expect(screen.queryByText(/GET \/api\/reader\/manifest/)).toBeNull();
  expect(screen.getByTestId('reader-error-detail')).toHaveTextContent('Error 415');
});

it('dispatches a comics manifest to the comics reader', async () => {
  mockUseReaderManifest.mockReturnValue({ isLoading: false, isError: false, data: comicsManifest });
  await renderReader();
  expect(screen.getByTestId('reader-comics')).toBeTruthy();
});

it('pressing the back chevron pops the screen', async () => {
  mockUseReaderManifest.mockReturnValue({ isLoading: false, isError: false, data: comicsManifest });
  await renderReader();
  await fireEvent.press(screen.getByTestId('reader-back'));
  expect(mockGoBack).toHaveBeenCalled();
});

it('shows the restart toast when a finished readable reopens from the beginning', async () => {
  mockUseReaderManifest.mockReturnValue({
    isLoading: false,
    isError: false,
    data: {
      ...comicsManifest,
      progress: {
        ...comicsManifest.progress,
        position: 0,
        locator: null,
        finished: true,
        restartedFromFinish: true,
      },
    },
  });
  await renderReader();
  expect(screen.getByTestId('reader-restart-toast')).toBeTruthy();
});

it('shows no restart toast for an ordinary resume', async () => {
  mockUseReaderManifest.mockReturnValue({ isLoading: false, isError: false, data: comicsManifest });
  await renderReader();
  expect(screen.queryByTestId('reader-restart-toast')).toBeNull();
});

describe('offline', () => {
  const paused = { isLoading: false, isError: false, data: undefined, fetchStatus: 'paused' };

  it('opens a downloaded copy from its stored manifest while the query is paused', async () => {
    mockUseReaderManifest.mockReturnValue(paused);
    mockLoadOfflineManifest.mockResolvedValue(comicsManifest);
    await renderReader();
    expect(await screen.findByTestId('reader-comics')).toBeTruthy();
    expect(mockLoadOfflineManifest).toHaveBeenCalledWith({ fileId: 42 });
  });

  it('a paused query with nothing stored says it is offline instead of spinning', async () => {
    mockUseReaderManifest.mockReturnValue(paused);
    await renderReader();
    expect(await screen.findByTestId('reader-error')).toBeTruthy();
    expect(screen.getByText(/offline and this file isn/)).toBeTruthy();
  });

  it('falls back to the stored manifest when the server request fails', async () => {
    mockUseReaderManifest.mockReturnValue({ isLoading: false, isError: true, data: undefined });
    mockLoadOfflineManifest.mockResolvedValue(comicsManifest);
    await renderReader();
    expect(await screen.findByTestId('reader-comics')).toBeTruthy();
  });

  it('a slow server falls back to the stored manifest after a few seconds', async () => {
    jest.useFakeTimers();
    try {
      mockUseReaderManifest.mockReturnValue({
        isLoading: true,
        isError: false,
        data: undefined,
        fetchStatus: 'fetching',
      });
      mockLoadOfflineManifest.mockResolvedValue(comicsManifest);
      await renderReader();
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByTestId('reader-loading')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(8_000);
      });
      expect(screen.getByTestId('reader-comics')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('a slow server with nothing stored keeps loading', async () => {
    jest.useFakeTimers();
    try {
      mockUseReaderManifest.mockReturnValue({
        isLoading: true,
        isError: false,
        data: undefined,
        fetchStatus: 'fetching',
      });
      await renderReader();
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(screen.getByTestId('reader-loading')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stores the fresh manifest of an already-downloaded readable when opened online', async () => {
    useReaderDownloads.setState({
      downloads: {
        'page:file:42': { state: 'done', pct: 100, bytes: 1, localPaths: ['reader/p/page-0'] },
      },
    });
    mockUseReaderManifest.mockReturnValue({
      isLoading: false,
      isError: false,
      data: comicsManifest,
    });
    await renderReader();
    expect(mockWriteStored).toHaveBeenCalledWith(comicsManifest);
  });

  it('does not store a manifest for a readable that is not downloaded', async () => {
    mockUseReaderManifest.mockReturnValue({
      isLoading: false,
      isError: false,
      data: comicsManifest,
    });
    await renderReader();
    expect(mockWriteStored).not.toHaveBeenCalled();
  });
});
