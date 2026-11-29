/**
 * Integration tests for the BookSeriesDetail screen.
 *
 * Two things are proven here:
 *
 *  1. Missing-books rendering (the #3 PROOF): the detail response carries books
 *     that are NOT in the library. Books in the library render as tiles that
 *     open the title (testID `owned-book-${seriesId}`); books not in the
 *     library render an "Add" tile (testID `missing-book-add`); the hero says
 *     "X of N on disk".
 *
 *  2. The hero renders on tablet as the stacked-covers block (`bs-hero`).
 *
 * The screen is forced into tablet mode for the whole file (1180×820) — the books
 * list renders identically in both form factors, so the owned/Add/MISSING
 * assertions hold here too while also exercising the constrained-poster path.
 */
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TabBarInsetProvider } from '@/components/kit';
import BookSeriesDetail from '@/screens/library/BookSeriesDetail';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import type { BookSeriesDetailResponse } from '@/api/schemas/book-series';
import { server } from '../../mocks/server';

const BASE = 'https://srv';

const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
    useRoute: () => ({ params: { bookSeriesId: '1' } }),
  };
});

// Detail with 2 owned + 1 unowned book. The unowned (position 3) is the
// missing book the screen surfaces with an "Add" affordance.
const detail: BookSeriesDetailResponse = {
  id: 1,
  name: 'The Wheel of Time',
  contentType: 'ebook',
  coverUrl: 'https://srv/api/img/wot.webp',
  totalBooks: 3,
  memberCount: 2,
  source: 'googlebooks',
  description: 'An epic fantasy series.',
  books: [
    {
      position: 1,
      title: 'The Eye of the World',
      externalRef: 'wot-1',
      coverUrl: null,
      owned: true,
      seriesId: 101,
    },
    {
      position: 2,
      title: 'The Great Hunt',
      externalRef: 'wot-2',
      coverUrl: null,
      owned: true,
      seriesId: 102,
    },
    {
      position: 3,
      title: 'The Dragon Reborn',
      externalRef: 'wot-3',
      coverUrl: null,
      owned: false,
      seriesId: null,
    },
  ],
};

function useDetail(d: BookSeriesDetailResponse = detail) {
  server.use(http.get(`${BASE}/api/book-series/1`, () => HttpResponse.json(d)));
}

async function wrap(mini = 0) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <TabBarInsetProvider value={mini > 0 ? { overlay: mini } : null}>
            <BookSeriesDetail />
          </TabBarInsetProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('BookSeriesDetail — missing-books proof', () => {
  it('renders a tile for each book in the library', async () => {
    useDetail();
    await wrap();
    await waitFor(() => expect(screen.getByTestId('owned-book-101')).toBeTruthy());
    expect(screen.getByTestId('owned-book-102')).toBeTruthy();
  });

  it('renders the "Add" control for an unowned (missing) book', async () => {
    useDetail();
    await wrap();
    await waitFor(() => expect(screen.getByTestId('missing-book-add')).toBeTruthy());
  });

  it('does not render an owned tile for the book not in the library', async () => {
    useDetail();
    await wrap();
    await waitFor(() => expect(screen.getByTestId('missing-book-add')).toBeTruthy());
    // Only the two owned books have an owned-book-* control; the unowned book
    // (seriesId null) must not produce one.
    expect(screen.queryByTestId('owned-book-null')).toBeNull();
  });

  it('tapping a missing book searches Discover for it, filtered to the collection type', async () => {
    useDetail();
    await wrap();
    await waitFor(() => expect(screen.getByTestId('missing-book-add')).toBeTruthy());
    mockNavigate.mockClear();
    await fireEvent.press(screen.getByTestId('missing-book-add'));
    // An admin's search carries the collection, so the add joins it directly.
    expect(mockNavigate).toHaveBeenCalledWith('Search', {
      scope: 'discover',
      type: 'ebook',
      q: 'The Dragon Reborn',
      collection: { id: 1, name: 'The Wheel of Time', contentType: 'ebook' },
    });
  });

  it('says how many of the books are on disk', async () => {
    useDetail();
    await wrap();
    await waitFor(() => expect(screen.getByTestId('missing-book-add')).toBeTruthy());
    // Members 101/102 have no detail in the mock server, so "in the library"
    // stands in for "on disk": 2 of the 3 books.
    expect(screen.getByTestId('bs-ondisk')).toHaveTextContent('2 of 3 on disk');
  });
});

describe('BookSeriesDetail — tablet', () => {
  beforeEach(() => {
    mockWin.width = 1180;
    mockWin.height = 820;
  });

  it('landscape: the identity beside the books in two panes', async () => {
    useDetail();
    await wrap();
    const split = await screen.findByTestId('bs-split');
    expect(within(split).getByTestId('bs-hero')).toBeTruthy();
    expect(within(split).getByTestId('owned-book-101')).toBeTruthy();
    expect(screen.getByText('Collection · 3 books')).toBeTruthy();
  });

  it('landscape: both panes end clear of the audiobook mini player', async () => {
    useDetail();
    await wrap(98);
    await screen.findByTestId('bs-split');
    const pad = (id: string) =>
      StyleSheet.flatten(screen.getByTestId(id).props.contentContainerStyle).paddingBottom;
    expect(pad('bs-identity-scroll')).toBe(98 + 16);
    expect(pad('bs-books-scroll')).toBe(98 + 16);
  });

  it('portrait: one column with the hero left-aligned', async () => {
    mockWin.width = 820;
    mockWin.height = 1180;
    useDetail();
    await wrap();
    const hero = await screen.findByTestId('bs-hero');
    expect(screen.queryByTestId('bs-split')).toBeNull();
    const style = Array.isArray(hero.props.style)
      ? Object.assign({}, ...hero.props.style)
      : hero.props.style;
    expect(style.alignSelf).toBe('flex-start');
    expect(screen.getByText('Collection · 3 books')).toBeTruthy();
  });
});
