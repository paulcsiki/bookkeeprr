import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { FlashList } from '@shopify/flash-list';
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

/**
 * Fold / unfold on the Library: the window flips between the 390 wide cover
 * screen (phone class, phone Library) and the inner screen (foldable-unfolded,
 * tablet Library). The two bodies are different trees, so what must survive is
 * the place: the open group, the open filter sheet, the filters and the scroll
 * fraction. The provider above the swap never remounts.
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
const resize = (width: number, height: number) =>
  act(() => {
    mockWin.width = width;
    mockWin.height = height;
    mockWinListeners.forEach((l) => l());
  });
const FOLDED = [390, 844] as const;
const UNFOLDED = [832, 880] as const;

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
const GROUPS = [
  { id: 1, name: 'Shonen', parentId: null, path: 'Shonen', seriesCount: 2, subgroupCount: 1 },
  {
    id: 2,
    name: 'Classics',
    parentId: 1,
    path: 'Shonen / Classics',
    seriesCount: 1,
    subgroupCount: 0,
  },
];
const ROWS = fixtureSeries.map((s) =>
  s.title === 'Vinland Saga'
    ? { ...s, groupId: 1, groupPath: 'Shonen' }
    : s.title === 'Berserk'
      ? { ...s, groupId: 2, groupPath: 'Shonen / Classics' }
      : s,
);

beforeEach(() => {
  mockWin.width = FOLDED[0];
  mockWin.height = FOLDED[1];
  useLibraryFilter.getState().reset();
  useLibraryFilter.getState().setCoverSize('m');
  useShellFabStore.setState({ fab: null });
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: GROUPS })),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows: ROWS, total: ROWS.length, page: 1, limit: 50 }),
    ),
  );
});

function wrap(platform: 'ios' | 'android' = 'ios') {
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
const phoneReady = () =>
  waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), { timeout: 15_000 });
const tabletReady = () =>
  waitFor(() => expect(screen.getByTestId('library-toolbar')).toBeTruthy(), { timeout: 15_000 });
const isPhone = () => screen.queryByTestId('library-toolbar') === null;

describe.each(['ios', 'android'] as const)('Library fold (%s)', (platform) => {
  it('folded renders the phone Library, unfolded the tablet Library', async () => {
    await wrap(platform);
    await phoneReady();
    expect(isPhone()).toBe(true);
    expect(screen.getByTestId('library-scroll')).toBeTruthy();

    await resize(...UNFOLDED);
    await tabletReady();
    expect(screen.getByTestId('library-group-strip')).toBeTruthy();
    expect(screen.getByTestId('group-row-1')).toBeTruthy();

    await resize(...FOLDED);
    await phoneReady();
    expect(isPhone()).toBe(true);
  });

  it('keeps the open group across fold, unfold and fold', async () => {
    await wrap(platform);
    await phoneReady();
    await fireEvent.press(screen.getByTestId('group-row-1'));
    await waitFor(() => expect(screen.getByTestId('group-crumb-library')).toBeTruthy());

    await resize(...UNFOLDED);
    await tabletReady();
    // Inside Shonen on the tablet library: breadcrumbs, not the root strip.
    await waitFor(() => expect(screen.getByTestId('group-crumbs')).toBeTruthy());
    expect(screen.getByTestId('group-row-2')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('group-row-2'));
    await waitFor(() => expect(screen.getByTestId('group-crumb-1')).toBeTruthy());

    await resize(...FOLDED);
    await waitFor(() => expect(screen.getByTestId('group-crumb-library')).toBeTruthy());
    expect(screen.queryByTestId('library-toolbar')).toBeNull();
    // Still inside Classics: Berserk is the only series here.
    await waitFor(() => expect(screen.getByTestId('grid-card-2')).toBeTruthy());
  });

  it('keeps an open filter sheet and the filters across a fold', async () => {
    await wrap(platform);
    await phoneReady();
    useLibraryFilter.getState().toggleContentType('manga');
    await fireEvent.press(screen.getByTestId('btn-filter'));
    await waitFor(() => expect(screen.getByTestId('filter-sheet')).toBeTruthy());

    await resize(...UNFOLDED);
    await tabletReady();
    await waitFor(() => expect(screen.getByTestId('filter-sheet')).toBeTruthy());
    expect(useLibraryFilter.getState().contentTypes).toEqual(['manga']);
    expect(screen.getByTestId('btn-filter-reset')).toBeTruthy();

    await resize(...FOLDED);
    await phoneReady().catch(() => undefined);
    await waitFor(() => expect(screen.getByTestId('filter-sheet')).toBeTruthy());
    expect(screen.queryByTestId('library-toolbar')).toBeNull();
  }, 60_000);

  it('closed filter sheet stays closed across a fold', async () => {
    await wrap(platform);
    await phoneReady();
    await resize(...UNFOLDED);
    await tabletReady();
    expect(screen.queryByTestId('filter-sheet')).toBeNull();
  });
});

describe('Library fold: scroll place', () => {
  it('restores the scroll fraction in the new body once it has measured', async () => {
    await wrap();
    await phoneReady();
    const scroll = screen.getByTestId('library-scroll');
    // Phone body: 2400 high in a 800 viewport, scrolled to 800 (half way).
    await act(async () => {
      scroll.props.onContentSizeChange?.(390, 2400);
      scroll.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } } });
      scroll.props.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y: 800 } } });
    });

    await resize(...UNFOLDED);
    await tabletReady();
    const next = screen.getByTestId('library-scroll');
    // The tablet list is virtualized: the restore goes through its scrollToOffset.
    const calls = (FlashList as unknown as { calls: { fn: string; args: unknown }[] }).calls;
    calls.length = 0;
    await act(async () => {
      next.props.onContentSizeChange?.(832, 1800);
      next.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 832, height: 800 } } });
    });
    // Half way of (1800 - 800) = 500.
    expect(calls).toContainEqual({
      fn: 'scrollToOffset',
      args: { offset: 500, animated: false },
    });
  });
});

describe('Library fold: restore by series', () => {
  type Call = { fn: string; args: Record<string, unknown> };
  const calls = () => (FlashList as unknown as { calls: Call[] }).calls;
  const rowOf = (id: number) => ({
    kind: 'grid',
    key: `row-${id}`,
    items: [{ kind: 'series', series: ROWS.find((r) => r.id === id) ?? { ...ROWS[0], id } }],
  });
  const lastCardId = () => {
    const ids = screen
      .getAllByTestId(/^grid-card-\d+$/)
      .map((n) => Number(/(\d+)$/.exec(n.props.testID)![1]));
    return ids[ids.length - 1]!;
  };
  const firstCardId = () =>
    Number(/(\d+)$/.exec(screen.getAllByTestId(/^grid-card-\d+$/)[0]!.props.testID)![1]);
  const see = async (id: number) => {
    const phone = screen.getByTestId('library-scroll');
    await act(async () => {
      phone.props.onViewableItemsChanged?.({ viewableItems: [{ index: 3, item: rowOf(id) }] });
    });
  };

  it('puts the first visible series back after an unfold, not a fraction of an estimate', async () => {
    await wrap();
    await waitFor(
      () => expect(screen.getAllByTestId(/^grid-card-\d+$/).length).toBeGreaterThan(3),
      {
        timeout: 15_000,
      },
    );
    await see(lastCardId());
    calls().length = 0;
    await resize(...UNFOLDED);
    await tabletReady();
    await waitFor(() =>
      expect(calls().some((c) => c.fn === 'scrollToIndex' && Number(c.args.index) > 0)).toBe(true),
    );
    const c = calls().find((x) => x.fn === 'scrollToIndex')!;
    // Left under the sticky toolbar, not behind it.
    expect(c.args).toMatchObject({ animated: false, viewOffset: -64 });
  });

  it('the first series row is the top: unfolding does not scroll past the chips and strip', async () => {
    await wrap();
    await waitFor(
      () => expect(screen.getAllByTestId(/^grid-card-\d+$/).length).toBeGreaterThan(3),
      {
        timeout: 15_000,
      },
    );
    await see(firstCardId());
    calls().length = 0;
    await resize(...UNFOLDED);
    await tabletReady();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 600));
    });
    expect(calls().some((c) => c.fn === 'scrollToIndex')).toBe(false);
  });

  it('a series the other body cannot place falls back to the fraction and drops the key', async () => {
    await wrap();
    await phoneReady();
    const phone = screen.getByTestId('library-scroll');
    await act(async () => {
      phone.props.onContentSizeChange?.(390, 2400);
      phone.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } } });
      phone.props.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y: 800 } } });
    });
    await see(99999); // a series that is not in the library any more
    calls().length = 0;
    await resize(...UNFOLDED);
    await tabletReady();
    const next = screen.getByTestId('library-scroll');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 600));
      next.props.onContentSizeChange?.(832, 1800);
      next.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 832, height: 800 } } });
    });
    expect(calls().some((c) => c.fn === 'scrollToIndex')).toBe(false);
    expect(calls()).toContainEqual({
      fn: 'scrollToOffset',
      args: { offset: 500, animated: false },
    });
  });
});
