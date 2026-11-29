import { render, screen, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import Library from '@/screens/library/LibraryHome';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, TabBarInsetProvider } from '@/components/kit';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useShellFabStore } from '@/state/shellFabStore';
import { server } from '../../mocks/server';
import { fixtureSeries } from '../../mocks/fixtures';

// Tablet-landscape window: LibraryHome renders the tablet Library.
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
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      setParams: jest.fn(),
      getParent: () => ({ navigate: jest.fn() }),
    }),
    useIsFocused: () => true,
    useRoute: () => ({ key: 'LibraryHome', name: 'LibraryHome', params: undefined }),
  };
});

const mockGridCardRenders = { n: 0 };
jest.mock('@/features/library/GridCard', () => {
  const actual = jest.requireActual('@/features/library/GridCard');
  return {
    ...actual,
    GridCard: (props: Record<string, unknown>) => {
      mockGridCardRenders.n += 1;
      return actual.GridCard(props);
    },
  };
});

const BASE = 'https://srv';

beforeEach(() => {
  useLibraryFilter.getState().reset();
  useShellFabStore.setState({ fab: null });
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: [] })),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({
        rows: fixtureSeries,
        total: fixtureSeries.length,
        page: 1,
        limit: 50,
      }),
    ),
  );
});

function wrap(platform: 'ios' | 'android') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <TabBarInsetProvider value={null}>
          <AuthProvider>
            <QueryClientProvider client={qc}>
              <Library />
            </QueryClientProvider>
          </AuthProvider>
        </TabBarInsetProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

const scrollEvent = (y: number) => ({
  nativeEvent: {
    contentOffset: { x: 0, y },
    contentSize: { width: 1180, height: 9000 },
    layoutMeasurement: { width: 1180, height: 820 },
  },
});

describe.each(['ios', 'android'] as const)('Tablet Library scrolling (%s)', (platform) => {
  it('is a virtualized list with the toolbar as its sticky first row', async () => {
    await wrap(platform);
    await waitFor(
      () => expect(screen.getAllByTestId(/^grid-card-\d+$/).length).toBeGreaterThan(0),
      {
        timeout: 15_000,
      },
    );
    const list = screen.getByTestId('library-scroll');
    expect(list.props.stickyHeaderIndices).toEqual([0]);
    expect(screen.getByTestId('library-toolbar')).toBeTruthy();
    expect(screen.getAllByTestId('library-grid').length).toBeGreaterThan(0);
  });

  it('a fling does not re-render the rows', async () => {
    await wrap(platform);
    await waitFor(
      () => expect(screen.getAllByTestId(/^grid-card-\d+$/).length).toBeGreaterThan(0),
      {
        timeout: 15_000,
      },
    );
    const scroll = screen.getByTestId('library-scroll');
    await act(async () => {
      scroll.props.onScroll?.(scrollEvent(0));
    });
    const before = mockGridCardRenders.n;
    expect(before).toBeGreaterThan(0);
    // Offsets below the toolbar's "scrolled" threshold (120) and then past it once:
    // crossing it re-renders the toolbar row only, never the cards.
    await act(async () => {
      for (let y = 1; y <= 60; y += 1) scroll.props.onScroll?.(scrollEvent(y));
    });
    expect(mockGridCardRenders.n).toBe(before);
    await act(async () => {
      for (let y = 100; y <= 400; y += 10) scroll.props.onScroll?.(scrollEvent(y));
    });
    expect(mockGridCardRenders.n).toBe(before);
  });
});
