import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { resetDiscoverAdds } from '@/state/discoverAddStore';

jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));

const mockNavigate = jest.fn();
const mockRootNavigate = jest.fn();
const mockTabDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: (...a: unknown[]) => {
        // useOpenSearch navigates 'Search' through the same object.
        if (a[0] === 'Search') mockRootNavigate(...a);
        else mockNavigate(...a);
      },
      goBack: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: mockTabDispatch }),
      setParams: jest.fn(),
    }),
    useRoute: () => ({ params: undefined }),
  };
});

const mockBrowse = jest.fn();
jest.mock('@/api/hooks/useDiscoverBrowse', () => ({
  useDiscoverBrowse: (type: string, provider: string) => mockBrowse(type, provider),
}));
const mockSources = jest.fn();
jest.mock('@/api/hooks/useDiscoverSources', () => ({
  useDiscoverSources: () => mockSources(),
}));
let mockRole: 'admin' | 'user' = 'admin';
jest.mock('@/api/hooks/useMe', () => ({
  useMe: () => ({ data: { role: mockRole } }),
}));
const mockMutateAsync = jest.fn();
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutateAsync: mockMutateAsync }),
}));
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({
    data: [{ id: 1, name: 'Default', isDefault: true }],
    isLoading: false,
  }),
  defaultProfileId: (p: { id: number }[] | undefined) => p?.[0]?.id,
}));
jest.mock('@/screens/discover/DiscoverDetailSheet', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    DiscoverDetailSheet: ({ result }: { result: { title: string } | null }) =>
      result ? <Text testID="detail-open">{result.title}</Text> : null,
  };
});

import DiscoverHome from '@/screens/discover/DiscoverHome';

const item = (sourceId: string, title: string, extra: Record<string, unknown> = {}) => ({
  contentType: 'manga',
  sourceId,
  title,
  year: 2018,
  author: 'A',
  isbn: null,
  coverUrl: null,
  source: 'anilist',
  detail: '19 vols',
  inLib: false,
  inLibSeriesId: null,
  ...extra,
});

const SOURCES = {
  sources: [
    { id: 'anilist', label: 'AniList', configured: true, enabled: true },
    { id: 'mal', label: 'MyAnimeList', configured: false, enabled: true },
    { id: 'mangadex', label: 'MangaDex', configured: true, enabled: true },
    { id: 'comicvine', label: 'ComicVine', configured: false, enabled: true },
  ],
};

function browse(data: unknown, extra: Record<string, unknown> = {}) {
  return {
    data,
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
    ...extra,
  };
}

function renderHome(platform: KitPlatform = 'ios') {
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <DiscoverHome />
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockRootNavigate.mockClear();
  mockTabDispatch.mockClear();
  mockMutateAsync.mockReset();
  resetDiscoverAdds();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  mockRole = 'admin';
  mockSources.mockReturnValue({ data: SOURCES, refetch: jest.fn() });
  mockBrowse.mockReturnValue(
    browse({
      rows: [
        {
          id: 'trending',
          label: 'Trending now',
          meta: 'AniList · trending',
          items: [item('1', 'Chainsaw Man'), item('2', 'Vinland Saga', { inLib: true })],
        },
        { id: 'popular', label: 'Popular', meta: 'AniList · popular', items: [] },
        { id: 'suwayomi-latest', label: 'Latest', meta: 'Suwayomi', items: [] },
      ],
      providerErrors: [
        { provider: 'anilist', contentType: 'manga', message: '429 Too Many Requests' },
      ],
    }),
  );
});

it('renders shelves, a failed row, and hides an empty row without an error', async () => {
  await renderHome();
  expect(screen.getByText('Discover')).toBeTruthy();
  expect(screen.getByTestId('discover-row-trending')).toBeTruthy();
  expect(screen.getByTestId('discover-row-failed-popular')).toBeTruthy();
  expect(screen.getByText('AniList: 429 Too Many Requests')).toBeTruthy();
  // Empty, but its provider did not fail: hidden.
  expect(screen.queryByTestId('discover-row-suwayomi-latest')).toBeNull();
  expect(screen.getByTestId('discover-inlib-2')).toBeTruthy();
  // The failure is on the rows, so no separate banner for AniList.
  expect(screen.queryByTestId('discover-provider-errors')).toBeNull();
  expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'all');
});

it('Globe badge counts sources needing attention; the sheet lists them with Fix', async () => {
  await renderHome();
  // mal + comicvine need keys, anilist failed.
  expect(screen.getByTestId('discover-sources-badge')).toHaveTextContent('3');
  await fireEvent.press(screen.getByTestId('discover-sources'));
  expect(screen.getByTestId('discover-sources-sheet')).toBeTruthy();
  expect(screen.getByTestId('discover-source-anilist')).toHaveTextContent(/Down/);
  expect(screen.getByTestId('discover-source-mangadex')).toHaveTextContent(/Ready/);
  await fireEvent.press(screen.getByTestId('discover-source-fix-comicvine'));
  expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"MetadataSources"');
  expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"provider":"comicvine"');
});

it('members see no Fix links', async () => {
  mockRole = 'user';
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-sources'));
  expect(screen.queryByTestId('discover-source-fix-comicvine')).toBeNull();
  expect(screen.getByText('An admin can fix sources in Settings.')).toBeTruthy();
});

it('a provider error with no row card shows the banner', async () => {
  mockBrowse.mockReturnValue(
    browse({
      rows: [
        {
          id: 'ebook-trending',
          label: 'Trending now',
          meta: 'Open Library',
          items: [item('e', 'Dune')],
        },
      ],
      providerErrors: [{ provider: 'googlebooks', contentType: 'ebook', message: '429' }],
    }),
  );
  await renderHome();
  expect(screen.getByTestId('discover-provider-errors')).toBeTruthy();
  expect(screen.getByText("Google Books didn't answer")).toBeTruthy();
});

it('loading shows the riffle', async () => {
  mockBrowse.mockReturnValue(browse(undefined, { isLoading: true }));
  await renderHome();
  expect(screen.getByTestId('discover-loading')).toBeTruthy();
  expect(screen.getByText('Loading manga')).toBeTruthy();
});

it('a failed browse offers Try again', async () => {
  const refetch = jest.fn();
  mockBrowse.mockReturnValue(browse(undefined, { isError: true, refetch }));
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-retry'));
  expect(refetch).toHaveBeenCalled();
});

it('type chips switch the shelves and reset the provider', async () => {
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-type-novel'));
  expect(mockBrowse).toHaveBeenLastCalledWith('novel', 'all');
});

it('provider sheet filters browse; unavailable providers are disabled', async () => {
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-provider'));
  expect(screen.getByTestId('discover-provider-mal').props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByTestId('discover-provider-mangadex'));
  expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'mangadex');
  expect(screen.getByText(/only/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('discover-provider-clear'));
  expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'all');
});

it('Comics without ComicVine: admins get Add API key, everyone can search instead', async () => {
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-type-comic'));
  expect(screen.getByTestId('discover-comicvine-locked')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('discover-comicvine-search'));
  expect(mockRootNavigate).toHaveBeenCalledWith('Search', { scope: 'discover', type: 'comic' });
  await fireEvent.press(screen.getByTestId('discover-comicvine-key'));
  expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"MetadataSources"');
  expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"provider":"comicvine"');
});

it('Comics without ComicVine: members are told to ask an admin', async () => {
  mockRole = 'user';
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-type-comic'));
  expect(screen.queryByTestId('discover-comicvine-key')).toBeNull();
  expect(screen.getByText(/Ask an admin to add a ComicVine key/)).toBeTruthy();
});

it('quick add posts and flips the card to In library', async () => {
  mockMutateAsync.mockResolvedValue({ id: 5 });
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-quickadd-1'));
  await waitFor(() => expect(screen.getByTestId('discover-inlib-1')).toBeTruthy());
  expect(mockMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ anilistId: 1 }));
  expect(useToasts.getState().toasts.at(-1)?.message).toBe('Added "Chainsaw Man"');
});

it('a failed quick add turns the + into retry', async () => {
  mockMutateAsync.mockRejectedValue(new Error('x'));
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-quickadd-1'));
  await waitFor(() => expect(screen.getByLabelText('Retry adding Chainsaw Man')).toBeTruthy());
});

it('tapping a card opens the detail sheet; See all pushes the shelf', async () => {
  await renderHome();
  await fireEvent.press(screen.getByTestId('discover-add-1'));
  expect(screen.getByTestId('detail-open')).toHaveTextContent('Chainsaw Man');
  await fireEvent.press(screen.getByTestId('see-all-trending'));
  expect(mockNavigate).toHaveBeenCalledWith('DiscoverShelf', {
    type: 'manga',
    rowId: 'trending',
    title: 'Trending now',
    source: 'AniList · trending',
  });
});

it('Android: the M3 search bar opens provider search for the type', async () => {
  await renderHome('android');
  await fireEvent.press(screen.getByTestId('discover-search-bar'));
  expect(mockRootNavigate).toHaveBeenCalledWith('Search', { scope: 'discover', type: 'manga' });
});

it('iOS has no page-level search field', async () => {
  await renderHome('ios');
  expect(screen.queryByTestId('discover-search-bar')).toBeNull();
});

describe('offline', () => {
  beforeEach(() => {
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  });

  it('no cached browse: the offline card', async () => {
    mockBrowse.mockReturnValue(browse(undefined, { isLoading: true }));
    await renderHome();
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(screen.queryByTestId('discover-loading')).toBeNull();
  });

  it('cached browse: quick add and See all are gated', async () => {
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-quickadd-1'));
    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(useToasts.getState().toasts.at(-1)?.message).toBe('Unavailable offline');
    useToasts.setState({ toasts: [] });
    await fireEvent.press(screen.getByTestId('see-all-trending'));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(useToasts.getState().toasts.at(-1)?.message).toBe('Unavailable offline');
  });
});
