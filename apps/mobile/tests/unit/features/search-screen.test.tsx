import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import SearchScreen from '@/features/search/SearchScreen';
import { useRecentSearches, pushRecent } from '@/state/recentSearchesStore';
import { agoLabel } from '@/features/search/searchParts';
import { providerErrorSummary } from '@/features/search/DiscoverScope';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockParams: Record<string, unknown> = { scope: 'library' };
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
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
const mockCR = jest.fn();
jest.mock('@/api/hooks/useContinueReading', () => ({
  useContinueReading: () => mockCR(),
}));
const mockDiscover = jest.fn();
jest.mock('@/api/hooks/useDiscoverSearch', () => ({
  useDiscoverSearch: (p: { query: string; contentType: string; provider?: string }) =>
    mockDiscover(p),
}));
const mockAdd = jest.fn();
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({
    mutate: mockAdd,
    mutateAsync: (body: unknown) => {
      mockAdd(body);
      return Promise.resolve({ id: 1 });
    },
    isPending: false,
  }),
}));
jest.mock('@/api/hooks/useDiscoverSources', () => ({
  useDiscoverSources: () => ({
    data: {
      sources: [
        { id: 'anilist', label: 'AniList', configured: true, enabled: true },
        { id: 'mangadex', label: 'MangaDex', configured: true, enabled: true },
        { id: 'openlibrary', label: 'OpenLibrary', configured: true, enabled: true },
      ],
    },
  }),
}));
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({ data: [{ id: 7, name: 'Any', isDefault: true }], isLoading: false }),
  defaultProfileId: () => 7,
}));
jest.mock('@/screens/discover/DiscoverDetailSheet', () => ({
  DiscoverDetailSheet: () => null,
}));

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

function renderSearch(platform: KitPlatform = 'ios') {
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <SearchScreen />
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

async function type(text: string) {
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('search-input'), text);
  });
  // Let the 250ms debounce settle.
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  mockNavigate.mockClear();
  mockGoBack.mockClear();
  mockAdd.mockClear();
  mockParams = { scope: 'library' };
  useRecentSearches.setState({ terms: [], hydrated: true });
  mockCR.mockReturnValue({
    data: {
      items: [
        {
          id: 9,
          readableKey: 'k',
          seriesId: 4,
          volumeId: 1,
          libraryFileId: 1,
          contentType: 'light_novel',
          position: 0.42,
          locatorJson: '{}',
          finished: false,
          updatedAt: Date.now() - 2 * 3600_000,
          title: 'Vinland Saga',
          coverUrl: null,
          volumeNumber: 3,
        },
      ],
    },
  });
  mockLibrary.mockReturnValue({ data: undefined, isError: false, refetch: jest.fn() });
  mockDiscover.mockReturnValue({ data: undefined, isLoading: false, isError: false });
});
afterEach(() => jest.useRealTimers());

describe('Search screen (iOS)', () => {
  it('starts in the scope it was opened with and docks the scope switch + close', async () => {
    mockParams = { scope: 'discover' };
    await renderSearch();
    expect(screen.getByTestId('screen-search')).toBeTruthy();
    expect(screen.getByTestId('search-scope-discover').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('search-type-all')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-close'));
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('library idle: recently opened (Continue Reading) and recent searches', async () => {
    useRecentSearches.setState({ terms: ['berserk'], hydrated: true });
    await renderSearch();
    expect(screen.getByText('Recently opened')).toBeTruthy();
    expect(screen.getByTestId('search-recent-4')).toBeTruthy();
    expect(screen.getByText('2h ago')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-recent-term-berserk'));
    expect(screen.getByTestId('search-input').props.value).toBe('berserk');
  });

  it('typing searches the library; picking a series opens it in the Library tab', async () => {
    mockLibrary.mockImplementation((q: string) => ({
      data: q ? { query: q, series: [series], collections: [], groups: [] } : undefined,
      isError: false,
      refetch: jest.fn(),
    }));
    await renderSearch();
    await type('solo');
    expect(mockLibrary).toHaveBeenLastCalledWith('solo');
    await fireEvent.press(screen.getByTestId('search-hit-series-1'));
    expect(mockGoBack).toHaveBeenCalled();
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

  it('no library hits: "Find in Discover" switches to provider search', async () => {
    mockLibrary.mockReturnValue({
      data: { query: 'x', series: [], collections: [], groups: [] },
      isError: false,
      refetch: jest.fn(),
    });
    mockDiscover.mockImplementation(({ query }: { query: string }) => ({
      data: query
        ? {
            results: [
              {
                contentType: 'manga',
                sourceId: 'anilist:1',
                title: 'Vagabond',
                year: 1998,
                author: 'Inoue',
                isbn: null,
                coverUrl: null,
                source: 'anilist',
                detail: null,
                inLib: false,
              },
            ],
            tookMs: 3,
            providerErrors: [{ provider: 'mangadex', contentType: null, message: 'down' }],
          }
        : undefined,
      isLoading: false,
      isError: false,
    }));
    await renderSearch();
    await type('vagabond');
    expect(screen.getByText('Not in your library')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-find-discover'));
    expect(screen.getByTestId('search-scope-discover').props.accessibilityState.checked).toBe(true);
    expect(mockDiscover).toHaveBeenLastCalledWith({ query: 'vagabond', contentType: 'all' });
    expect(screen.getByTestId('search-provider-errors')).toBeTruthy();
    expect(screen.getByText("MangaDex didn't answer")).toBeTruthy();
    expect(screen.getByTestId('search-discover-provider-mangadex')).toHaveTextContent(/failed/);
    expect(screen.getByTestId('search-discover-provider-anilist')).toHaveTextContent(/1/);
    expect(screen.getByText('1 result')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-discover-add-anilist:1'));
    expect(mockAdd).toHaveBeenCalledTimes(1);
  });

  it('Discover idle names the sources it asks; no results offers all types', async () => {
    mockParams = { scope: 'discover', type: 'manga' };
    mockDiscover.mockImplementation(({ query }: { query: string }) => ({
      data: query ? { results: [], tookMs: 5, providerErrors: [] } : undefined,
      isLoading: false,
      isError: false,
    }));
    await renderSearch();
    expect(screen.getByText('Asks 2 sources')).toBeTruthy();
    expect(screen.getByText('AniList, MangaDex')).toBeTruthy();
    await type('zzz');
    await act(async () => {
      await fireEvent(screen.getByTestId('search-input'), 'submitEditing');
    });
    expect(screen.getByText('Nothing found for "zzz"')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-discover-all-types'));
    expect(mockDiscover).toHaveBeenLastCalledWith({ query: 'zzz', contentType: 'all' });
  });

  it('a pre-filled query (collection missing book) searches Discover right away', async () => {
    mockParams = { scope: 'discover', type: 'ebook', q: 'The Dragon Reborn' };
    mockDiscover.mockImplementation(() => ({ data: undefined, isLoading: true, isError: false }));
    await renderSearch();
    expect(screen.getByTestId('search-input').props.value).toBe('The Dragon Reborn');
    expect(mockDiscover).toHaveBeenLastCalledWith({
      query: 'The Dragon Reborn',
      contentType: 'ebook',
    });
  });

  it('a collection’s missing-book search says adds join it, and can be cleared', async () => {
    mockParams = {
      scope: 'discover',
      type: 'ebook',
      q: 'Oathbringer',
      collection: { id: 3, name: 'Stormlight', contentType: 'ebook' },
    };
    mockDiscover.mockImplementation(() => ({ data: undefined, isLoading: true, isError: false }));
    await renderSearch();
    expect(screen.getByTestId('search-discover-collection')).toHaveTextContent(
      /Books you add join Stormlight/,
    );
    await fireEvent.press(screen.getByTestId('search-discover-collection-clear'));
    expect(screen.queryByTestId('search-discover-collection')).toBeNull();
  });

  it('the join note hides while the type filter cannot hold the collection’s books', async () => {
    mockParams = {
      scope: 'discover',
      type: 'manga',
      q: 'Oathbringer',
      collection: { id: 3, name: 'Stormlight', contentType: 'ebook' },
    };
    mockDiscover.mockImplementation(() => ({ data: undefined, isLoading: true, isError: false }));
    await renderSearch();
    expect(screen.queryByTestId('search-discover-collection')).toBeNull();
  });

  it("Discover's source filter carries into search and can be cleared", async () => {
    mockParams = { scope: 'discover', type: 'manga', q: 'frieren', provider: 'mangadex' };
    mockDiscover.mockImplementation(() => ({ data: undefined, isLoading: true, isError: false }));
    await renderSearch();
    expect(mockDiscover).toHaveBeenLastCalledWith({
      query: 'frieren',
      contentType: 'manga',
      provider: 'mangadex',
    });
    expect(screen.getByTestId('search-discover-provider')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-discover-provider-clear'));
    expect(mockDiscover).toHaveBeenLastCalledWith({ query: 'frieren', contentType: 'manga' });
    expect(screen.queryByTestId('search-discover-provider')).toBeNull();
  });

  it('Discover searching shows the riffle', async () => {
    mockParams = { scope: 'discover' };
    mockDiscover.mockImplementation(({ query }: { query: string }) => ({
      data: undefined,
      isLoading: !!query,
      isError: false,
    }));
    await renderSearch();
    await type('frieren');
    await act(async () => {
      await fireEvent(screen.getByTestId('search-input'), 'submitEditing');
    });
    expect(screen.getByTestId('search-discover-loading')).toBeTruthy();
    expect(screen.getByText('Searching for "frieren"')).toBeTruthy();
  });

  it('type chips set the Discover content type', async () => {
    mockParams = { scope: 'discover' };
    await renderSearch();
    await fireEvent.press(screen.getByTestId('search-type-novel'));
    await type('vinland');
    await act(async () => {
      await fireEvent(screen.getByTestId('search-input'), 'submitEditing');
    });
    expect(mockDiscover).toHaveBeenLastCalledWith({ query: 'vinland', contentType: 'novel' });
  });
});

describe('Search screen (Android)', () => {
  it('M3 search view: back arrow at the top, no scope switch', async () => {
    mockParams = { scope: 'discover', type: 'comic' };
    await renderSearch('android');
    expect(screen.queryByTestId('search-scope-library')).toBeNull();
    expect(screen.getByTestId('search-input').props.placeholder).toBe(
      'Search comic by title or author',
    );
    await fireEvent.press(screen.getByTestId('search-back'));
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('Discover scope has type chips under the field', async () => {
    mockParams = { scope: 'discover', type: 'comic' };
    await renderSearch('android');
    await fireEvent.press(screen.getByTestId('search-type-ebook'));
    expect(screen.getByTestId('search-input').props.placeholder).toBe(
      'Search ebook by title or author',
    );
  });
});

describe('search helpers', () => {
  it('recent searches dedupe, newest first, max four', () => {
    expect(pushRecent(['a', 'b', 'c', 'd'], ' B ')).toEqual(['b', 'a', 'c', 'd']);
    expect(pushRecent(['a', 'b', 'c', 'd'], 'e')).toEqual(['e', 'a', 'b', 'c']);
  });

  it('relative labels', () => {
    const now = Date.parse('2026-11-21T12:00:00Z');
    expect(agoLabel(now - 2 * 3600_000, now)).toBe('2h ago');
    expect(agoLabel(now - 26 * 3600_000, now)).toBe('Yesterday');
    expect(agoLabel(now - 3 * 86400_000, now)).toBe('3d ago');
    expect(agoLabel(now - 8 * 86400_000, now)).toBe('1w ago');
  });

  it('provider error summary names each failing provider once', () => {
    expect(
      providerErrorSummary([
        { provider: 'anilist', contentType: null, message: 'x' },
        { provider: 'anilist', contentType: 'manga', message: 'y' },
        { provider: 'openlibrary', contentType: null, message: 'z' },
      ]),
    ).toBe("AniList and Open Library didn't answer");
  });
});
