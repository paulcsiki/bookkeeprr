import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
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

// Tablet-landscape window: LibraryHome renders the tablet Library.
const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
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

it('tablet, offline: "Show all" replaces "Nothing saved for this filter" with the saved titles', async () => {
  setOnline(false);
  useLibraryFilter.getState().setContentTypes(['comic', 'ebook']);
  mockLibSeries.mockReturnValue([row({ readableKey: 'page_file_42', title: 'Berserk' })]);
  await renderLib();
  await waitFor(() => expect(screen.getByText('Nothing saved for this filter')).toBeTruthy());
  expect(screen.queryByTestId('offline-series-page_file_42')).toBeNull();
  await fireEvent.press(screen.getByText('Show all'));
  await waitFor(() => expect(screen.getByTestId('offline-series-page_file_42')).toBeTruthy());
  expect(screen.queryByText('Nothing saved for this filter')).toBeNull();
});

it('tablet, offline: switching the type filter updates the saved list in place', async () => {
  setOnline(false);
  mockLibSeries.mockReturnValue([
    row({ readableKey: 'k_manga', title: 'Berserk', contentType: 'manga', seriesId: 7 }),
    row({ readableKey: 'k_comic', title: 'Saga', contentType: 'comic', seriesId: 8 }),
  ]);
  await renderLib();
  await waitFor(() => expect(screen.getByTestId('offline-series-k_manga')).toBeTruthy());
  await act(async () => useLibraryFilter.getState().setContentTypes(['comic']));
  await waitFor(() => expect(screen.queryByTestId('offline-series-k_manga')).toBeNull());
  expect(screen.getByTestId('offline-series-k_comic')).toBeTruthy();
});
