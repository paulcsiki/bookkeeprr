import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import type { OfflineSeriesRow } from '@/features/system/offlineContent';
import { useLibraryFilter } from '@/state/libraryFilterStore';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue(null),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: mockNavigate, getParent: () => ({ navigate: jest.fn() }) }),
    useRoute: () => ({ key: 'LibraryHome', name: 'LibraryHome', params: undefined }),
  };
});

const mockLibrary = jest.fn();
jest.mock('@/api/hooks', () => ({
  useFetchSeriesDetail: () => jest.fn(),
  useLibrary: () => mockLibrary(),
  useLibrarySummary: () => ({ data: undefined }),
  useUpdateAvailable: () => ({ available: false, latest: null, mobile: null }),
  useDownloads: () => ({ data: { downloads: [] } }),
  useLibraryGroups: () => ({ data: { groups: [] }, refetch: jest.fn() }),
  useMe: () => ({ data: { role: 'admin' } }),
  useSetSeriesMonitoring: () => ({ mutate: jest.fn() }),
  useSeries: () => ({ data: undefined }),
  useMoveSeriesToGroup: () => ({ mutate: jest.fn(), mutateAsync: jest.fn() }),
  useGroupMutations: () => ({
    createGroup: { mutate: jest.fn(), isPending: false },
    renameGroup: { mutate: jest.fn(), isPending: false },
    deleteGroup: { mutate: jest.fn(), isPending: false },
  }),
}));

// The Read action fetches chapters for chapter-file series; no QueryClient here.
jest.mock('@/api/hooks/useSeriesDetail', () => ({
  useSeriesChapters: () => ({ data: undefined, isError: false }),
  useFetchSeriesChapters: () => jest.fn(),
}));

jest.mock('@/features/updates/ChangelogTrigger', () => ({ ChangelogTrigger: () => null }));

jest.mock('@/features/reader/lib/useOfflineDownloads', () => ({
  useOfflineDownloads: () => ({ items: [], removeMany: jest.fn() }),
}));

const mockLibSeries = jest.fn();
jest.mock('@/features/system/offlineContent', () => {
  const actual = jest.requireActual('@/features/system/offlineContent');
  return { ...actual, useOfflineLibrarySeries: () => mockLibSeries() };
});

// LibraryHome calls useBookSeriesMemberMap to collapse book-series members into
// a single card. These offline tests focus on offline state display — mock the
// hook so it doesn't require a QueryClientProvider in the test wrapper.
jest.mock('@/api/hooks/useBookSeries', () => ({
  useBookSeriesMemberMap: () => ({
    memberMap: new Map<number, number>(),
    isLoading: false,
    bookSeriesList: [],
  }),
  useBookSeriesList: jest.fn(),
  useBookSeries: jest.fn(),
  useAssignToBookSeries: jest.fn(),
  useRemoveFromBookSeries: jest.fn(),
  useRefreshBookSeries: jest.fn(),
}));

import Library from '@/screens/library/LibraryHome';

function row(o: Partial<OfflineSeriesRow> = {}): OfflineSeriesRow {
  return {
    readableKey: 'page_file_42',
    title: 'Berserk',
    coverUrl: 'file:///c.img',
    contentType: 'manga',
    hue: 12,
    volumeCount: 3,
    seriesId: 7,
    items: [],
    ...o,
  };
}
function setOnline(v: boolean) {
  useConnectivity.setState({ deviceOnline: v, serverReachable: v });
}
function renderLib() {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <Library />
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  useLibraryFilter.getState().reset();
  mockNavigate.mockClear();
  useToasts.setState({ toasts: [] });
  mockLibrary.mockReturnValue({
    isLoading: false,
    isError: false,
    isFetching: false,
    data: undefined,
    refetch: jest.fn(),
  });
  mockLibSeries.mockReturnValue([]);
  setOnline(true);
});

it('offline + library error + no cache: no NetworkErrorScreen; downloaded grid renders', async () => {
  setOnline(false);
  mockLibrary.mockReturnValue({
    isLoading: false,
    isError: true,
    isFetching: false,
    data: undefined,
    refetch: jest.fn(),
  });
  mockLibSeries.mockReturnValue([row({ readableKey: 'page_file_42', title: 'Berserk' })]);
  await renderLib();
  await waitFor(() => expect(screen.getByTestId('offline-series-page_file_42')).toBeTruthy());
  expect(screen.queryByTestId('btn-net-retry')).toBeNull();
  expect(screen.getAllByText('Berserk').length).toBeGreaterThan(0);
  expect(screen.getByTestId('library-offline-banner')).toBeTruthy();
  expect(screen.getByText(/Showing the 1 title saved on this iPhone/)).toBeTruthy();
  // Online-only header actions are gone offline.
  expect(screen.queryByTestId('library-add')).toBeNull();
});

it('offline: the type chips still filter the saved titles', async () => {
  setOnline(false);
  mockLibSeries.mockReturnValue([
    row({ readableKey: 'a', title: 'Berserk', contentType: 'manga' }),
    row({ readableKey: 'b', title: 'Dune', contentType: 'audio' }),
  ]);
  await renderLib();
  await waitFor(() => expect(screen.getByTestId('offline-series-a')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('chip-audio'));
  await waitFor(() => expect(screen.queryByTestId('offline-series-a')).toBeNull());
  expect(screen.getByTestId('offline-series-b')).toBeTruthy();
});

it('online + library error + no cache: NetworkErrorScreen still shows', async () => {
  setOnline(true);
  mockLibrary.mockReturnValue({
    isLoading: false,
    isError: true,
    isFetching: false,
    data: undefined,
    refetch: jest.fn(),
  });
  await renderLib();
  await waitFor(() => expect(screen.getByTestId('btn-net-retry')).toBeTruthy());
});

it('offline: tapping a downloaded series tile navigates to SeriesOverview', async () => {
  setOnline(false);
  mockLibrary.mockReturnValue({
    isLoading: false,
    isError: true,
    isFetching: false,
    data: undefined,
    refetch: jest.fn(),
  });
  mockLibSeries.mockReturnValue([row({ readableKey: 'page_file_42', seriesId: 7 })]);
  await renderLib();
  await waitFor(() => expect(screen.getByTestId('offline-series-page_file_42')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('offline-series-page_file_42'));
  expect(mockNavigate).toHaveBeenCalledWith('SeriesOverview', { seriesId: '7' });
});

it('offline + no downloads: empty state, not a spinner', async () => {
  setOnline(false);
  mockLibrary.mockReturnValue({
    isLoading: true,
    isError: false,
    isFetching: false,
    data: undefined,
    refetch: jest.fn(),
  });
  mockLibSeries.mockReturnValue([]);
  await renderLib();
  await waitFor(() => expect(screen.getByText('No downloaded series')).toBeTruthy());
  expect(screen.queryByTestId('btn-net-retry')).toBeNull();
});

it('offline: Filter is gated → toast', async () => {
  setOnline(false);
  mockLibrary.mockReturnValue({
    isLoading: false,
    isError: true,
    isFetching: false,
    data: undefined,
    refetch: jest.fn(),
  });
  mockLibSeries.mockReturnValue([row()]);
  await renderLib();
  await waitFor(() => expect(screen.getByTestId('btn-filter')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-filter'));
  expect(useToasts.getState().toasts.at(-1)?.message).toBe('Unavailable offline');
});
