import { View } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { resetDiscoverAdds } from '@/state/discoverAddStore';
import { useDiscoverFilter } from '@/features/discover/filterStore';
import { SW_SOURCES } from '../../mocks/suwayomi-discover';

/**
 * Discover across a fold: the cover screen (390x844, phone class) keeps the
 * phone page (Globe button, chips with a provider button, provider sheet), the
 * inner screen (foldable-unfolded) the tablet page (sources pill, source menu,
 * shelf arrows). Type, source, the open detail and an open sheet survive a
 * fold in either direction, and the page is not remounted.
 */
const mockWin = { width: 390, height: 844 };
const mockWinListeners = new Set<() => void>();
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect, useReducer } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    __esModule: true,
    default: () => {
      const [, force] = useReducer((n: number) => n + 1, 0);
      useEffect(() => {
        mockWinListeners.add(force as () => void);
        return () => {
          mockWinListeners.delete(force as () => void);
        };
      }, []);
      return { ...mockWin };
    },
  };
});
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      setParams: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: jest.fn() }),
    }),
    useRoute: () => ({ params: undefined }),
  };
});
const mockBrowse = jest.fn();
jest.mock('@/api/hooks/useDiscoverBrowse', () => ({
  useDiscoverBrowse: (type: string, provider: string) => mockBrowse(type, provider),
}));
let mockSwBlock: unknown = null;
jest.mock('@/api/hooks/useDiscoverSources', () => ({
  useDiscoverSources: () => ({
    data: {
      sources: [
        { id: 'anilist', label: 'AniList', configured: true, enabled: true },
        { id: 'mal', label: 'MyAnimeList', configured: false, enabled: true },
      ],
      ...(mockSwBlock ? { suwayomi: mockSwBlock } : {}),
    },
    refetch: jest.fn(),
  }),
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
const mockDetail = { mounts: 0, unmounts: 0 };
jest.mock('@/screens/discover/DiscoverDetailSheet', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect } = require('react');
  const { Text } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    DiscoverDetailSheet: ({ result }: { result: { title: string } | null }) => {
      useEffect(() => {
        mockDetail.mounts += 1;
        return () => {
          mockDetail.unmounts += 1;
        };
      }, []);
      return result ? <Text testID="detail-open">{result.title}</Text> : null;
    },
  };
});
jest.mock('@/features/search/DiscoverScope', () => ({ DiscoverScope: () => null }));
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

/** Window resize as the OS does it on a fold: consumers re-render, the tree stays. */
async function resize(width: number, height: number) {
  mockWin.width = width;
  mockWin.height = height;
  await act(async () => {
    mockWinListeners.forEach((f) => f());
  });
}
const unfold = () => resize(832, 880);
const fold = () => resize(390, 844);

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
  mockWin.width = 390;
  mockWin.height = 844;
  mockWinListeners.clear();
  mockSwBlock = null;
  useDiscoverFilter.getState().reset();
  mockDetail.mounts = 0;
  mockDetail.unmounts = 0;
  mockBrowse.mockReset();
  resetDiscoverAdds();
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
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

afterEach(() => jest.restoreAllMocks());

describe('Discover across a fold', () => {
  it('folded is the phone page: Globe button, no subtitle, no shelf arrows', async () => {
    await renderHome();
    expect(screen.getByTestId('discover-sources')).toBeTruthy();
    expect(
      screen.queryByText('Find something new to read or listen to, and add it in a tap.'),
    ).toBeNull();
    expect(screen.queryByTestId('discover-row-back-trending')).toBeNull();
  });

  it('unfolded is the tablet page: subtitle, sources pill, shelf arrows', async () => {
    await unfold();
    await renderHome();
    expect(
      screen.getByText('Find something new to read or listen to, and add it in a tap.'),
    ).toBeTruthy();
    expect(screen.getByText('1 need attention')).toBeTruthy();
    expect(screen.getByTestId('discover-row-back-trending')).toBeTruthy();
  });

  it('the page and its scroll view are not remounted by a fold', async () => {
    await renderHome();
    const before = screen.getByTestId('screen-discover-scroll');
    await unfold();
    expect(screen.getByTestId('discover-row-back-trending')).toBeTruthy();
    expect(screen.getByTestId('screen-discover-scroll')).toBe(before);
    await fold();
    expect(screen.queryByTestId('discover-row-back-trending')).toBeNull();
    expect(screen.getByTestId('screen-discover-scroll')).toBe(before);
  });

  it('keeps the type and the source filter in both directions', async () => {
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-type-ebook'));
    expect(mockBrowse).toHaveBeenLastCalledWith('ebook', 'all');
    await unfold();
    expect(screen.getByTestId('discover-type-ebook').props.accessibilityState.selected).toBe(true);
    expect(mockBrowse).toHaveBeenLastCalledWith('ebook', 'all');
    await fireEvent.press(screen.getByTestId('discover-type-manga'));
    // The source menu anchors to a measured window rect; the host mock has no layout.
    jest
      .spyOn(View.prototype, 'measureInWindow')
      .mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) =>
        cb(600, 120, 150, 40),
      );
    await fireEvent.press(screen.getByTestId('discover-provider'));
    await fireEvent.press(await screen.findByTestId('ctx-provider-anilist'));
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'anilist');
    await fold();
    expect(mockBrowse).toHaveBeenLastCalledWith('manga', 'anilist');
    expect(screen.getByTestId('discover-provider-clear')).toBeTruthy();
    expect(screen.getByTestId('discover-type-manga').props.accessibilityState.selected).toBe(true);
  });

  it('keeps the open detail sheet mounted across fold and unfold', async () => {
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-add-1'));
    expect(screen.getByTestId('detail-open')).toHaveTextContent('Chainsaw Man');
    expect(mockDetail.mounts).toBe(1);
    await unfold();
    expect(screen.getByTestId('detail-open')).toHaveTextContent('Chainsaw Man');
    await fold();
    expect(screen.getByTestId('detail-open')).toHaveTextContent('Chainsaw Man');
    expect(mockDetail.mounts).toBe(1);
    expect(mockDetail.unmounts).toBe(0);
  });

  it('keeps the Metadata sources sheet open across a fold', async () => {
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-sources'));
    await waitFor(() => expect(screen.getByTestId('discover-sources-sheet')).toBeTruthy());
    await unfold();
    await waitFor(() => expect(screen.getByTestId('discover-sources-sheet')).toBeTruthy());
    expect(screen.getByTestId('discover-source-mal')).toBeTruthy();
  });

  it('the phone provider sheet closes on unfold and does not return when folded again', async () => {
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-provider'));
    await waitFor(() => expect(screen.getByTestId('discover-provider-sheet')).toBeTruthy());
    await unfold();
    await waitFor(() => expect(screen.queryByTestId('discover-provider-sheet')).toBeNull());
    await fold();
    expect(screen.queryByTestId('discover-provider-sheet')).toBeNull();
  });

  it('the Suwayomi source picker closes on unfold and does not return when folded again', async () => {
    mockSwBlock = { sources: SW_SOURCES };
    useDiscoverFilter.getState().setProvider('manga', 'suwayomi');
    await renderHome();
    await fireEvent.press(screen.getByTestId('discover-suwayomi-source'));
    await waitFor(() => expect(screen.getByTestId('suwayomi-source-sheet')).toBeTruthy());
    await unfold();
    await waitFor(() => expect(screen.queryByTestId('suwayomi-source-sheet')).toBeNull());
    await fold();
    expect(screen.queryByTestId('suwayomi-source-sheet')).toBeNull();
  });
});
