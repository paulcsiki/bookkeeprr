import { render, screen, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import Library from '@/screens/library/LibraryHome';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useShellFabStore } from '@/state/shellFabStore';
import { server } from '../../mocks/server';
import { fixtureSeries } from '../../mocks/fixtures';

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
    useIsFocused: () => true,
    useNavigation: () => ({
      navigate: jest.fn(),
      setParams: jest.fn(),
      getParent: () => ({ navigate: jest.fn() }),
    }),
    useRoute: () => ({ key: 'LibraryHome', name: 'LibraryHome', params: undefined }),
  };
});

const BASE = 'https://srv';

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

const ROWS = fixtureSeries;

beforeEach(() => {
  useLibraryFilter.getState().reset();
  useLibraryFilter.getState().setCoverSize('m');
  useShellFabStore.setState({ fab: null });
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: [] })),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows: ROWS, total: ROWS.length, page: 1, limit: 50 }),
    ),
  );
});

function wrap(platform: 'ios' | 'android') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <Library />
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

const scrollEvent = (y: number) => ({
  nativeEvent: {
    contentOffset: { x: 0, y },
    contentSize: { width: 390, height: 6000 },
    layoutMeasurement: { width: 390, height: 800 },
  },
});

describe.each(['ios', 'android'] as const)('Library scrolling (%s)', (platform) => {
  it('a fling does not re-render the rows', async () => {
    await wrap(platform);
    await waitFor(
      () => expect(screen.getAllByTestId(/^grid-card-\d+$/).length).toBeGreaterThan(0),
      {
        timeout: 15_000,
      },
    );
    const scroll = screen.getByTestId('library-scroll');
    // Let the first layout-driven renders settle, then count.
    await act(async () => {
      scroll.props.onScroll?.(scrollEvent(0));
    });
    const before = mockGridCardRenders.n;
    expect(before).toBeGreaterThan(0);
    await act(async () => {
      for (let y = 1; y <= 40; y += 1) scroll.props.onScroll?.(scrollEvent(y));
    });
    expect(mockGridCardRenders.n).toBe(before);
  });
});
