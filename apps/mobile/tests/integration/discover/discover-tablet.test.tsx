import { StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, TabBarInsetProvider, type KitPlatform } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { resetDiscoverAdds } from '@/state/discoverAddStore';

const mockWin = { width: 1194, height: 834 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));

let mockRouteParams: { q?: string } | undefined;
const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      setParams: mockSetParams,
      getParent: () => ({ navigate: jest.fn(), dispatch: jest.fn() }),
    }),
    useRoute: () => ({ params: mockRouteParams }),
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
jest.mock('@/api/hooks/useMe', () => ({ useMe: () => ({ data: { role: 'admin' } }) }));
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutateAsync: jest.fn() }),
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
// The results grid has its own tests; here only what the page hands it.
jest.mock('@/features/search/DiscoverScope', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    DiscoverScope: (p: { submitted: string; type: string }) => (
      <Text testID="scope-stub">{`${p.submitted}|${p.type}`}</Text>
    ),
  };
});
jest.mock('@/features/search/LibraryScope', () => ({ LibraryScope: () => null }));

import DiscoverHome from '@/screens/discover/DiscoverHome';

const item = (sourceId: string, title: string) => ({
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
});
const SOURCES = {
  sources: [
    { id: 'anilist', label: 'AniList', configured: true, enabled: true },
    { id: 'mal', label: 'MyAnimeList', configured: false, enabled: true },
    { id: 'comicvine', label: 'ComicVine', configured: false, enabled: true },
  ],
};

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
  mockWin.width = 1194;
  mockWin.height = 834;
  mockRouteParams = undefined;
  mockNavigate.mockClear();
  mockSetParams.mockClear();
  resetDiscoverAdds();
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  mockSources.mockReturnValue({ data: SOURCES, refetch: jest.fn() });
  mockBrowse.mockReturnValue({
    data: {
      rows: [
        {
          id: 'trending',
          label: 'Trending now',
          meta: 'AniList · trending',
          items: [item('1', 'Chainsaw Man'), item('2', 'Vinland Saga')],
        },
      ],
      providerErrors: [],
    },
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  });
});

describe('Discover on a tablet', () => {
  it('iPad: title, subtitle, sources pill and the chip bar; no page search', async () => {
    await renderHome('ios');
    expect(screen.getByTestId('screen-discover')).toBeTruthy();
    expect(screen.getByText('Discover')).toBeTruthy();
    expect(
      screen.getByText('Find something new to read or listen to, and add it in a tap.'),
    ).toBeTruthy();
    expect(screen.getByTestId('discover-sources')).toBeTruthy();
    expect(screen.getByText('2 need attention')).toBeTruthy();
    expect(screen.getByTestId('discover-type-manga')).toBeTruthy();
    expect(screen.getByTestId('discover-provider')).toBeTruthy();
    expect(screen.queryByTestId('docked-search')).toBeNull();
    expect(screen.queryByTestId('discover-search-bar')).toBeNull();
    expect(screen.queryByTestId('discover-sticky-bar')).toBeNull();
  });

  it('the page scrolls its last shelf clear of the mini player', async () => {
    const pad = () =>
      StyleSheet.flatten(screen.getByTestId('screen-discover-scroll').props.contentContainerStyle)
        ?.paddingBottom as number;
    const view = await render(
      <ThemeProvider>
        <KitPlatformProvider platform="ios">
          <DiscoverHome />
        </KitPlatformProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(typeof pad()).toBe('number'));
    const plain = pad();
    await view.unmount();
    await render(
      <ThemeProvider>
        <KitPlatformProvider platform="ios">
          <TabBarInsetProvider value={{ overlay: 98 }}>
            <DiscoverHome />
          </TabBarInsetProvider>
        </KitPlatformProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(typeof pad()).toBe('number'));
    expect(pad()).toBeGreaterThanOrEqual(98 + 16);
    expect(pad()).toBeGreaterThan(plain);
  });

  it('shelves carry scroll arrows and the larger cards', async () => {
    await renderHome('ios');
    expect(screen.getByText('Trending now')).toBeTruthy();
    expect(screen.getByTestId('discover-row-back-trending')).toBeTruthy();
    expect(screen.getByTestId('discover-row-forward-trending')).toBeTruthy();
    expect(screen.getByTestId('discover-quickadd-1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('see-all-trending'));
    expect(mockNavigate).toHaveBeenCalledWith(
      'DiscoverShelf',
      expect.objectContaining({ rowId: 'trending', type: 'manga' }),
    );
  });

  it('the sources pill opens the sources sheet as a tablet sheet', async () => {
    await renderHome('ios');
    await fireEvent.press(screen.getByTestId('discover-sources'));
    await waitFor(() => expect(screen.getByTestId('discover-sources-sheet')).toBeTruthy());
    expect(screen.getByTestId('discover-sources-sheet-panel')).toBeTruthy();
    expect(screen.getByTestId('discover-source-mal')).toBeTruthy();
  });

  it('opening a title opens the detail sheet', async () => {
    await renderHome('ios');
    await fireEvent.press(screen.getByTestId('discover-add-1'));
    expect(screen.getByTestId('detail-open')).toHaveTextContent('Chainsaw Man');
  });

  it('Android: a docked search bar; submitting shows the results in the page, back returns', async () => {
    await renderHome('android');
    expect(screen.getByTestId('docked-search')).toBeTruthy();
    expect(screen.queryByTestId('discover-search-bar')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('docked-search-input'), 'berserk');
    await fireEvent(screen.getByTestId('docked-search-input'), 'submitEditing');
    await waitFor(() => expect(screen.getByTestId('discover-search-results')).toBeTruthy());
    expect(screen.getByTestId('scope-stub')).toHaveTextContent('berserk|manga');
    // Results replace the shelves and the title.
    expect(screen.queryByText('Trending now')).toBeNull();
    expect(screen.queryByTestId('discover-type-manga')).toBeNull();
    await fireEvent.press(screen.getByTestId('discover-scope-all'));
    expect(screen.getByTestId('scope-stub')).toHaveTextContent('berserk|all');
    await fireEvent.press(screen.getByTestId('docked-search-back'));
    await waitFor(() => expect(screen.getByText('Trending now')).toBeTruthy());
    expect(screen.queryByTestId('discover-search-results')).toBeNull();
  });

  it('Android: a term handed over from another page is searched straight away', async () => {
    mockRouteParams = { q: 'monstress' };
    await renderHome('android');
    await waitFor(() => expect(screen.getByTestId('discover-search-results')).toBeTruthy());
    expect(screen.getByTestId('scope-stub')).toHaveTextContent('monstress|manga');
    expect(screen.getByTestId('docked-search-input').props.value).toBe('monstress');
    expect(mockSetParams).toHaveBeenCalledWith({ q: undefined });
  });

  it('the phone keeps its own layout (sticky chips, Globe button)', async () => {
    mockWin.width = 402;
    mockWin.height = 874;
    await renderHome('ios');
    expect(screen.getByTestId('discover-sources')).toBeTruthy();
    expect(
      screen.queryByText('Find something new to read or listen to, and add it in a tap.'),
    ).toBeNull();
    expect(screen.queryByTestId('discover-row-back-trending')).toBeNull();
  });
});
