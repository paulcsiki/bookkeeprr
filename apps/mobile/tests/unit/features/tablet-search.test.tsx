import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import TabletSearchScreen from '@/features/search/TabletSearchScreen';
import { DockedSearch } from '@/features/search/DockedSearch';
import { useRecentSearches } from '@/state/recentSearchesStore';

const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

const mockNavigate = jest.fn();
let mockParams: Record<string, unknown> | undefined = undefined;
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
    useRoute: () => ({ key: 'search', name: 'Search', params: mockParams }),
  };
});
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));
const mockLibrary = jest.fn();
jest.mock('@/api/hooks/useLibrarySearch', () => ({
  useLibrarySearch: (q: string) => mockLibrary(q),
}));
jest.mock('@/api/hooks/useContinueReading', () => ({
  useContinueReading: () => ({ data: { items: [] } }),
}));
const mockDiscover = jest.fn();
jest.mock('@/api/hooks/useDiscoverSearch', () => ({
  useDiscoverSearch: (p: { query: string; contentType: string }) => mockDiscover(p),
}));
jest.mock('@/api/hooks/useDiscoverSources', () => ({
  useDiscoverSources: () => ({
    data: { sources: [{ id: 'anilist', label: 'AniList', configured: true, enabled: true }] },
  }),
}));
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutate: jest.fn(), mutateAsync: jest.fn(), isPending: false }),
}));
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({ data: [], isLoading: false }),
  defaultProfileId: () => null,
}));
jest.mock('@/screens/discover/DiscoverDetailSheet', () => ({ DiscoverDetailSheet: () => null }));

const series = {
  id: 1,
  title: 'Solo Leveling',
  contentType: 'manga',
  coverUrl: null,
  author: 'Chugong',
  matchedField: 'title',
  matchedText: 'Solo Leveling',
  owned: 18,
  total: 18,
};

function wrap(ui: React.ReactElement, platform: 'ios' | 'android' = 'ios') {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>{ui}</KitPlatformProvider>
    </ThemeProvider>
  );
}

const hit = () =>
  mockLibrary.mockImplementation((q: string) => ({
    data: q ? { query: q, series: [series], collections: [], groups: [] } : undefined,
    isError: false,
    refetch: jest.fn(),
  }));

beforeEach(() => {
  jest.useFakeTimers();
  mockNavigate.mockClear();
  mockParams = undefined;
  useRecentSearches.setState({ terms: [], hydrated: true });
  mockLibrary.mockReturnValue({ data: undefined, isError: false, refetch: jest.fn() });
  mockDiscover.mockReturnValue({ data: undefined, isLoading: false, isError: false });
});
afterEach(() => jest.useRealTimers());

const settle = () =>
  act(async () => {
    jest.advanceTimersByTime(300);
  });

describe('TabletSearchScreen (iPad Search tab)', () => {
  it('is a page with a title, the field and a Library | Discover scope switch', async () => {
    await render(wrap(<TabletSearchScreen />));
    expect(screen.getByTestId('screen-search')).toBeTruthy();
    expect(screen.getByText('Search')).toBeTruthy();
    expect(screen.getByTestId('search-input')).toBeTruthy();
    expect(screen.getByTestId('search-scope-library').props.accessibilityState.checked).toBe(true);
    expect(screen.queryByTestId('search-type-all')).toBeNull();
    expect(screen.getByTestId('search-library-idle')).toBeTruthy();
  });

  it('library results open the series in the Library stack', async () => {
    hit();
    await render(wrap(<TabletSearchScreen />));
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('search-input'), 'solo');
    });
    await settle();
    await fireEvent.press(screen.getByTestId('search-hit-series-1'));
    expect(mockNavigate).toHaveBeenCalledWith('App', {
      screen: 'Library',
      params: {
        state: {
          index: 1,
          routes: [{ name: 'LibraryHome' }, { name: 'SeriesOverview', params: { seriesId: '1' } }],
        },
      },
    });
    expect(useRecentSearches.getState().terms).toEqual(['solo']);
  });

  it('opens in the scope the route asks for and shows the type chips', async () => {
    mockParams = { scope: 'discover', type: 'manga' };
    await render(wrap(<TabletSearchScreen />));
    expect(screen.getByTestId('search-scope-discover').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('search-type-manga')).toBeTruthy();
    expect(screen.getByTestId('search-discover-idle')).toBeTruthy();
  });

  it('the scope switch moves between library and discover search', async () => {
    await render(wrap(<TabletSearchScreen />));
    await fireEvent.press(screen.getByTestId('search-scope-discover'));
    expect(screen.getByTestId('search-type-all')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-type-comic'));
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('search-input'), 'saga');
    });
    await act(async () => {
      await fireEvent(screen.getByTestId('search-input'), 'submitEditing');
    });
    expect(mockDiscover).toHaveBeenLastCalledWith({ query: 'saga', contentType: 'comic' });
    await fireEvent.press(screen.getByTestId('search-scope-library'));
    expect(screen.getByTestId('search-scope-library').props.accessibilityState.checked).toBe(true);
    expect(screen.queryByTestId('search-type-all')).toBeNull();
  });

  it('"Find in Discover" with no hits switches scope and searches the term', async () => {
    mockLibrary.mockReturnValue({
      data: { query: 'x', series: [], collections: [], groups: [] },
      isError: false,
      refetch: jest.fn(),
    });
    await render(wrap(<TabletSearchScreen />));
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('search-input'), 'vagabond');
    });
    await settle();
    await fireEvent.press(screen.getByTestId('search-find-discover'));
    expect(screen.getByTestId('search-scope-discover').props.accessibilityState.checked).toBe(true);
    expect(mockDiscover).toHaveBeenLastCalledWith({ query: 'vagabond', contentType: 'all' });
  });
});

describe('DockedSearch (Android)', () => {
  it('is a closed bar with a trailing slot; focusing opens the dropdown with recents', async () => {
    useRecentSearches.setState({ terms: ['berserk'], hydrated: true });
    const { Text } = jest.requireActual('react-native');
    await render(wrap(<DockedSearch trailing={<Text>avatar</Text>} />, 'android'));
    expect(screen.getByText('avatar')).toBeTruthy();
    expect(screen.queryByTestId('docked-search-results')).toBeNull();
    await fireEvent(screen.getByTestId('docked-search-input'), 'focus');
    expect(screen.getByTestId('docked-search-results')).toBeTruthy();
    expect(screen.getByTestId('docked-search-back')).toBeTruthy();
    expect(screen.getByTestId('search-recent-term-berserk')).toBeTruthy();
  });

  it('typing drops library results beneath the bar; a pick navigates and closes', async () => {
    hit();
    await render(wrap(<DockedSearch />, 'android'));
    await fireEvent(screen.getByTestId('docked-search-input'), 'focus');
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('docked-search-input'), 'solo');
    });
    await settle();
    expect(screen.getByTestId('docked-search-clear')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-hit-series-1'));
    expect(mockNavigate).toHaveBeenCalledWith(
      'App',
      expect.objectContaining({ screen: 'Library' }),
    );
    expect(screen.queryByTestId('docked-search-results')).toBeNull();
    expect(screen.getByTestId('docked-search-input').props.value).toBe('');
  });

  it('back closes and clears; clear empties the field', async () => {
    await render(wrap(<DockedSearch />, 'android'));
    await fireEvent(screen.getByTestId('docked-search-input'), 'focus');
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('docked-search-input'), 'abc');
    });
    await fireEvent.press(screen.getByTestId('docked-search-clear'));
    expect(screen.getByTestId('docked-search-input').props.value).toBe('');
    await fireEvent.press(screen.getByTestId('docked-search-back'));
    expect(screen.queryByTestId('docked-search-results')).toBeNull();
  });

  it('"Find in Discover" reports the term', async () => {
    mockLibrary.mockReturnValue({
      data: { query: 'x', series: [], collections: [], groups: [] },
      isError: false,
      refetch: jest.fn(),
    });
    const onFind = jest.fn();
    await render(wrap(<DockedSearch onFindInDiscover={onFind} />, 'android'));
    await fireEvent(screen.getByTestId('docked-search-input'), 'focus');
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('docked-search-input'), 'vagabond');
    });
    await settle();
    await fireEvent.press(screen.getByTestId('search-find-discover'));
    expect(onFind).toHaveBeenCalledWith('vagabond');
  });

  it('discover scope has no dropdown: the page gets the term', async () => {
    const onChange = jest.fn();
    const onSubmit = jest.fn();
    await render(
      wrap(
        <DockedSearch scope="discover" onChangeText={onChange} onSubmit={onSubmit} />,
        'android',
      ),
    );
    await fireEvent(screen.getByTestId('docked-search-input'), 'focus');
    expect(screen.queryByTestId('docked-search-results')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('docked-search-input'), 'saga');
    expect(onChange).toHaveBeenCalledWith('saga');
    await fireEvent(screen.getByTestId('docked-search-input'), 'submitEditing');
    expect(onSubmit).toHaveBeenCalledWith('saga');
  });
});
