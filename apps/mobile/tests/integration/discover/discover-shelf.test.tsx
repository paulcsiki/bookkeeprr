import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { resetDiscoverAdds } from '@/state/discoverAddStore';

jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack, getParent: () => undefined }),
    useRoute: () => ({
      key: 'shelf',
      name: 'DiscoverShelf',
      params: { type: 'manga', rowId: 'trending', title: 'Trending now', source: 'AniList · trending' },
    }),
  };
});
const mockCategory = jest.fn();
jest.mock('@/api/hooks/useDiscoverCategory', () => ({
  useDiscoverCategory: (...a: unknown[]) => mockCategory(...a),
}));
const mockMutateAsync = jest.fn();
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutateAsync: mockMutateAsync }),
}));
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({ data: [{ id: 1, name: 'Default' }], isLoading: false }),
  defaultProfileId: () => 1,
}));
jest.mock('@/screens/discover/DiscoverDetailSheet', () => ({ DiscoverDetailSheet: () => null }));

import DiscoverShelf from '@/screens/discover/DiscoverShelf';

const items = [1, 2, 3, 4].map((n) => ({
  contentType: 'manga',
  sourceId: String(n),
  title: `Title ${n}`,
  year: 2020,
  author: null,
  isbn: null,
  coverUrl: null,
  detail: null,
  inLib: false,
  source: 'anilist',
}));

function category(extra: Record<string, unknown>) {
  return {
    data: { pages: [{ items, hasMore: true }] },
    isLoading: false,
    isError: false,
    hasNextPage: true,
    isFetchingNextPage: false,
    fetchNextPage: jest.fn(),
    refetch: jest.fn(),
    ...extra,
  };
}

function renderShelf() {
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform="ios">
        <DiscoverShelf />
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  resetDiscoverAdds();
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  mockMutateAsync.mockReset();
});

it('shows the shelf title, eyebrow and a card per item; back pops', async () => {
  mockCategory.mockReturnValue(category({}));
  await renderShelf();
  expect(mockCategory).toHaveBeenCalledWith('manga', 'trending', true, null);
  expect(screen.getByTestId('screen-discover-shelf')).toBeTruthy();
  expect(screen.getAllByText('Trending now').length).toBeGreaterThan(0);
  expect(screen.getByText('Manga · AniList · trending')).toBeTruthy();
  expect(screen.getByTestId('discover-add-4')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('back-button'));
  expect(mockGoBack).toHaveBeenCalled();
});

it('loads the next page near the end and says when everything is shown', async () => {
  const fetchNextPage = jest.fn();
  mockCategory.mockReturnValue(category({ fetchNextPage }));
  await renderShelf();
  await fireEvent(screen.getByTestId('discover-shelf-grid'), 'endReached');
  expect(fetchNextPage).toHaveBeenCalled();

  mockCategory.mockReturnValue(category({ hasNextPage: false }));
  await renderShelf();
  expect(screen.getByText("That's everything in this list")).toBeTruthy();
});

it('quick add from the grid', async () => {
  mockMutateAsync.mockResolvedValue({ id: 1 });
  mockCategory.mockReturnValue(category({}));
  await renderShelf();
  await fireEvent.press(screen.getByTestId('discover-quickadd-2'));
  expect(mockMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ anilistId: 2 }));
});
