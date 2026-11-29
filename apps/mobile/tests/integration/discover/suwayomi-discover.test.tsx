import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { ApiError } from '@/api/client';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { resetDiscoverAdds } from '@/state/discoverAddStore';
import { useDiscoverFilter } from '@/features/discover/filterStore';
import { toDiscoverResultItem } from '@/api/hooks/useDiscoverSearch';
import { SW_SOURCES, swResult } from '../../mocks/suwayomi-discover';

jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));

const mockNavigate = jest.fn();
const mockTabDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: mockTabDispatch }),
      setParams: jest.fn(),
    }),
    useRoute: () => ({ params: undefined }),
  };
});

const mockBrowse = jest.fn();
jest.mock('@/api/hooks/useDiscoverBrowse', () => ({
  useDiscoverBrowse: (...a: unknown[]) => mockBrowse(...a),
}));
const mockSources = jest.fn();
jest.mock('@/api/hooks/useDiscoverSources', () => ({
  useDiscoverSources: () => mockSources(),
}));
const mockSearch = jest.fn();
jest.mock('@/api/hooks/useDiscoverSearch', () => ({
  ...jest.requireActual('@/api/hooks/useDiscoverSearch'),
  useDiscoverSearch: (p: unknown) => mockSearch(p),
}));
jest.mock('@/api/hooks/useMe', () => ({
  useMe: () => ({ data: { role: 'admin' } }),
}));
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({ data: [{ id: 1, name: 'Default', isDefault: true }] }),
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
import { DiscoverScope } from '@/features/search/DiscoverScope';

const SRC = SW_SOURCES[0]!.id;
const META = [
  { id: 'anilist', label: 'AniList', configured: true, enabled: true },
  { id: 'mangadex', label: 'MangaDex', configured: true, enabled: true },
];
const withBlock = (block: unknown = { sources: SW_SOURCES }) => ({
  data: { sources: META, ...(block ? { suwayomi: block } : {}) },
  refetch: jest.fn(),
});
const browse = (data: unknown, extra: Record<string, unknown> = {}) => ({
  data,
  isLoading: false,
  isError: false,
  isRefetching: false,
  refetch: jest.fn(),
  ...extra,
});
const ROWS = {
  rows: [
    {
      id: 'suwayomi-popular',
      label: 'Popular',
      meta: 'MangaDex · EN',
      items: [toDiscoverResultItem(swResult(101, 'Frieren'), 'https://srv')],
    },
  ],
  providerErrors: [],
};

async function renderHome() {
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform="ios">
        <DiscoverHome />
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockTabDispatch.mockClear();
  mockBrowse.mockReset();
  mockSearch.mockReset();
  resetDiscoverAdds();
  useDiscoverFilter.getState().reset();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  mockSources.mockReturnValue(withBlock());
  mockBrowse.mockReturnValue(browse(ROWS));
});

describe('Discover home with Suwayomi', () => {
  it('offers Suwayomi last, then its source; browse asks that source', async () => {
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-provider'));
    expect(screen.getByTestId('discover-provider-sheet')).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((n) => n.props.testID).at(-1)).toBe('discover-provider-suwayomi');
    await fireEvent.press(screen.getByTestId('discover-provider-suwayomi'));
    // Without a source, browse waits and the page asks for one.
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'suwayomi', null);
    await waitFor(() => expect(screen.getByTestId('suwayomi-source-sheet')).toBeTruthy(), {
      timeout: 2000,
    });
    expect(screen.getByTestId('discover-suwayomi-pick')).toBeTruthy();
    // Preferred first; the NSFW source has its badge.
    expect(screen.getByText('Preferred')).toBeTruthy();
    expect(screen.getByTestId('suwayomi-source-9')).toHaveTextContent(/NSFW/);
    await fireEvent.press(screen.getByTestId(`suwayomi-source-${SRC}`));
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'suwayomi', SRC);
    expect(useDiscoverFilter.getState().suwayomiSources.manga).toBe(SRC);
    expect(useDiscoverFilter.getState().providers.manga).toBe('suwayomi');
    expect(screen.getByTestId('discover-suwayomi-source')).toHaveTextContent(/MangaDex · EN/);
    expect(screen.getByTestId('discover-row-suwayomi-popular')).toBeTruthy();
    // No quick add on Suwayomi titles.
    expect(screen.queryByTestId('discover-quickadd-suwayomi:' + SRC + ':101')).toBeNull();
  });

  it('See all carries the source', async () => {
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    useDiscoverFilter.getState().setSuwayomiSource('manga', SRC);
    await renderHome();
    await fireEvent.press(screen.getByTestId('see-all-suwayomi-popular'));
    expect(mockNavigate).toHaveBeenCalledWith(
      'DiscoverShelf',
      expect.objectContaining({ rowId: 'suwayomi-popular', sourceId: SRC }),
    );
  });

  it('an unreachable Suwayomi shows the banner with settings and retry', async () => {
    const block = withBlock({ sources: [], error: 'connect ECONNREFUSED' });
    mockSources.mockReturnValue(block);
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    await renderHome();
    expect(screen.getByTestId('discover-suwayomi-error')).toHaveTextContent(/ECONNREFUSED/);
    await fireEvent.press(screen.getByTestId('discover-suwayomi-error-banner-action'));
    expect(block.refetch).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('discover-suwayomi-settings'));
    expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"QBittorrent"');
  });

  it('a demoted admin (403) is told, not signed out', async () => {
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    useDiscoverFilter.getState().setSuwayomiSource('manga', SRC);
    mockBrowse.mockReturnValue(
      browse(undefined, {
        isError: true,
        error: new ApiError(403, { message: 'admin only' }, 'x'),
      }),
    );
    await renderHome();
    expect(screen.getByText('Only admins can use Suwayomi')).toBeTruthy();
  });

  it('members (no block), other types and offline get no Suwayomi', async () => {
    mockSources.mockReturnValue(withBlock(null));
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    await renderHome();
    // A saved Suwayomi filter falls back to all sources.
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'all', null);
    await fireEvent.press(screen.getByTestId('discover-provider'));
    expect(screen.queryByTestId('discover-provider-suwayomi')).toBeNull();
  });

  it('offline the saved Suwayomi filter is not used', async () => {
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    useDiscoverFilter.getState().setSuwayomiSource('manga', SRC);
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    await renderHome();
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'all', null);
  });

  it('a cold offline launch (sources never loaded) browses all sources', async () => {
    mockSources.mockReturnValue({ data: undefined, refetch: jest.fn() });
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    useDiscoverFilter.getState().setSuwayomiSource('manga', SRC);
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    await renderHome();
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'all', null);
  });

  it('online, a saved source waits for the sources before browsing', async () => {
    mockSources.mockReturnValue({ data: undefined, refetch: jest.fn() });
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    useDiscoverFilter.getState().setSuwayomiSource('manga', SRC);
    await renderHome();
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'suwayomi', null);
    expect(screen.getByTestId('discover-loading')).toBeTruthy();
    expect(screen.queryByTestId('discover-suwayomi-pick')).toBeNull();
  });

  it('a failed sources request offers Retry and a way back, never an endless loader', async () => {
    const refetch = jest.fn();
    mockSources.mockReturnValue({ data: undefined, isError: true, refetch });
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    useDiscoverFilter.getState().setSuwayomiSource('manga', SRC);
    await renderHome();
    expect(screen.getByTestId('discover-sources-error')).toBeTruthy();
    expect(screen.queryByTestId('discover-loading')).toBeNull();
    await fireEvent.press(screen.getByTestId('discover-sources-retry'));
    expect(refetch).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('discover-sources-all'));
    expect(useDiscoverFilter.getState().providers.manga).toBe('all');
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'all', null);
  });

  it('light novels never list Suwayomi', async () => {
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-type-novel'));
    await fireEvent.press(screen.getByTestId('discover-provider'));
    expect(screen.queryByTestId('discover-provider-suwayomi')).toBeNull();
  });
});

describe('Discover search with Suwayomi', () => {
  const page = (extra: Record<string, unknown> = {}) => ({
    data: {
      results: [toDiscoverResultItem(swResult(5, 'Hit five'), 'https://srv')],
      tookMs: 4,
      providerErrors: [],
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
    hasNextPage: true,
    isFetchingNextPage: false,
    fetchNextPage: jest.fn(),
    ...extra,
  });
  const renderScope = () =>
    render(
      <ThemeProvider>
        <DiscoverScope
          q="hit"
          submitted="hit"
          type="manga"
          provider="suwayomi"
          onOpenSeries={jest.fn()}
        />
      </ThemeProvider>,
    );

  it('asks the chosen source and pages with Load more', async () => {
    useDiscoverFilter.getState().setSuwayomiSource('manga', '7');
    const p = page();
    mockSearch.mockReturnValue(p);
    await renderScope();
    expect(mockSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ provider: 'suwayomi', sourceId: '7', contentType: 'manga' }),
    );
    expect(screen.getByTestId('search-discover-provider')).toHaveTextContent(/Comick · EN/);
    expect(screen.queryByTestId('search-discover-add-suwayomi:' + SRC + ':5')).toBeNull();
    await fireEvent.press(screen.getByTestId('search-discover-more'));
    expect(p.fetchNextPage).toHaveBeenCalled();
  });

  it('without a source it asks the preferred sources; with none preferred it says so', async () => {
    mockSearch.mockReturnValue(page({ hasNextPage: false }));
    await renderScope();
    expect(mockSearch).toHaveBeenLastCalledWith(expect.objectContaining({ sourceId: null }));
    expect(screen.queryByTestId('search-discover-more')).toBeNull();

    mockSources.mockReturnValue(
      withBlock({ sources: SW_SOURCES.map((s) => ({ ...s, preferredRank: null })) }),
    );
    await screen.unmount();
    await renderScope();
    expect(screen.getByTestId('search-discover-suwayomi-preferred')).toBeTruthy();
    expect(mockSearch).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
  });
});
