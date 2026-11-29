import { BackHandler } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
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
import { isTabletDevice } from '@/responsive/deviceKind';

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
const mockNavigate = jest.fn();
let mockFocused = true;
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      setParams: jest.fn(),
      getParent: () => ({ navigate: jest.fn() }),
    }),
    useIsFocused: () => mockFocused,
    useRoute: () => ({ key: 'LibraryHome', name: 'LibraryHome', params: undefined }),
  };
});

const BASE = 'https://srv';

// Shonen (root) contains Classics. Vinland Saga sits in Shonen, Berserk in
// Classics, everything else stays ungrouped.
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
const ungrouped = ROWS.find((r) => r.groupId === null)!;

function useRole(role: 'admin' | 'member') {
  server.use(
    http.get(`${BASE}/api/mobile/me`, () =>
      HttpResponse.json({ id: 1, username: 'u', email: null, displayName: null, role }),
    ),
    http.get(`${BASE}/api/auth/me`, () =>
      HttpResponse.json({
        user: {
          id: 1,
          username: 'u',
          role,
          mustChangePassword: false,
          email: 'u@example.com',
          displayName: null,
          avatarUrl: null,
          authSource: 'local',
          totpEnabledAt: null,
          soleAdmin: false,
        },
      }),
    ),
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockFocused = true;
  mockWin.width = 1180;
  mockWin.height = 820;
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

const sharedQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function tree(platform: 'ios' | 'android', qc: QueryClient) {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <Library />
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>
  );
}
function wrap(platform: 'ios' | 'android' = 'ios') {
  return render(tree(platform, sharedQc()));
}
const ready = () =>
  waitFor(() => expect(screen.getByTestId('library-toolbar')).toBeTruthy(), { timeout: 15_000 });
const settle = (ms = 450) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

describe('tablet Library', () => {
  it('browse: toolbar, groups strip, status cards and crumbs inside a group', async () => {
    await wrap();
    await ready();
    expect(screen.getByTestId('library-group-strip')).toBeTruthy();
    expect(screen.getByTestId('group-row-1')).toBeTruthy();
    expect(screen.getByTestId('grid-card-3')).toBeTruthy(); // ungrouped
    expect(screen.queryByTestId('grid-card-1')).toBeNull(); // inside Shonen
    // Card status rule: the long availability wording and the NEW chip on tablets.
    expect(screen.getByTestId('library-stats-series')).toBeTruthy();
    expect(screen.getByText('Press and hold a title for more actions')).toBeTruthy();
    expect(screen.getByTestId('btn-new-group')).toBeTruthy();
    expect(screen.queryByTestId('library-letter-rail')).toBeNull(); // not a title sort

    await fireEvent.press(screen.getByTestId('group-row-1'));
    await waitFor(() => expect(screen.getByTestId('group-crumbs')).toBeTruthy());
    expect(screen.getByTestId('group-back-chip')).toBeTruthy();
    expect(screen.getByTestId('group-crumb-root')).toBeTruthy();
    expect(screen.getByTestId('group-row-2')).toBeTruthy(); // Classics tile
    expect(screen.getByTestId('grid-card-1')).toBeTruthy();
    expect(screen.getByText('1 series in this group')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('group-row-2'));
    await waitFor(() => expect(screen.getByTestId('grid-card-2')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('group-crumb-root'));
    await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy());
    expect(screen.queryByTestId('group-crumbs')).toBeNull();
  }, 40_000);

  it('New group on the toolbar opens the name dialog at the root', async () => {
    await wrap();
    await ready();
    await fireEvent.press(screen.getByTestId('btn-new-group'));
    await waitFor(() => expect(screen.getByTestId('create-group-input')).toBeTruthy());
    expect(screen.getByText('In Library root')).toBeTruthy();
    expect(screen.getByTestId('create-group')).toBeTruthy(); // a dialog, not a sheet
  }, 40_000);

  it('long-press on a group opens a press-point menu; Rename opens its dialog', async () => {
    await wrap();
    await ready();
    await fireEvent(screen.getByTestId('group-row-1'), 'longPress', {
      nativeEvent: { pageX: 300, pageY: 400 },
    });
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());
    expect(screen.getByTestId('ctx-rename')).toBeTruthy();
    expect(screen.getByTestId('ctx-new-subgroup')).toBeTruthy();
    expect(screen.getByTestId('ctx-delete')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ctx-rename'));
    await settle();
    await waitFor(() => expect(screen.getByTestId('rename-group-input')).toBeTruthy());
    expect(screen.getByTestId('rename-group-input').props.value).toBe('Shonen');
  }, 40_000);

  it('long-press on a series opens its menu (admin: move, monitor); Move opens the sheet', async () => {
    await wrap();
    await ready();
    await fireEvent(screen.getByTestId(`grid-card-${ungrouped.id}`), 'longPress', {
      nativeEvent: { pageX: 300, pageY: 400 },
    });
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());
    expect(screen.getByTestId('ctx-open')).toBeTruthy();
    expect(screen.getByTestId('ctx-monitor')).toBeTruthy();
    expect(screen.getByTestId('ctx-download')).toBeTruthy();
    expect(screen.getByText('Download to this iPad')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ctx-move'));
    await settle();
    await waitFor(() => expect(screen.getByTestId('move-sheet')).toBeTruthy());
    expect(screen.getByTestId('move-sheet-panel')).toBeTruthy();
  }, 40_000);

  it('members get no move / monitor / group actions', async () => {
    useRole('member');
    await wrap();
    await ready();
    await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy());
    expect(screen.queryByTestId('group-menu-1')).toBeNull();
    expect(screen.queryByTestId('btn-new-group')).toBeNull();
    expect(screen.queryByTestId('library-more')).toBeNull();
    await fireEvent(screen.getByTestId('group-row-1'), 'longPress', {
      nativeEvent: { pageX: 300, pageY: 400 },
    });
    expect(screen.queryByTestId('ctx-menu')).toBeNull();
    await fireEvent(screen.getByTestId(`grid-card-${ungrouped.id}`), 'longPress', {
      nativeEvent: { pageX: 300, pageY: 400 },
    });
    await waitFor(() => expect(screen.getByTestId('ctx-open')).toBeTruthy());
    expect(screen.queryByTestId('ctx-move')).toBeNull();
    expect(screen.queryByTestId('ctx-monitor')).toBeNull();
  }, 40_000);

  it('Sort opens a menu of the sort options and applies the pick', async () => {
    await wrap();
    await ready();
    await fireEvent.press(screen.getByTestId('library-sort'));
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('ctx-sort-title:asc'));
    expect(useLibraryFilter.getState().sort).toBe('title:asc');
  }, 40_000);

  it('cover size and view switches write the shared filter store', async () => {
    await wrap();
    await ready();
    await fireEvent.press(screen.getByTestId('library-cover-l'));
    expect(useLibraryFilter.getState().coverSize).toBe('l');
    await fireEvent.press(screen.getByTestId('library-view-list'));
    await waitFor(() => expect(screen.getByTestId('screen-library-list')).toBeTruthy());
    expect(screen.getByTestId('library-list-header')).toBeTruthy(); // lanes at 1180
    expect(screen.getByTestId(`list-row-${ungrouped.id}`)).toBeTruthy();
    expect(screen.queryByTestId('library-cover-l')).toBeNull(); // grid only
  }, 40_000);

  it('portrait width drops the list lanes', async () => {
    mockWin.width = 820;
    mockWin.height = 1180;
    await wrap();
    await ready();
    await fireEvent.press(screen.getByTestId('library-view-list'));
    await waitFor(() => expect(screen.getByTestId(`list-row-${ungrouped.id}`)).toBeTruthy());
    expect(screen.queryByTestId('library-list-header')).toBeNull();
  }, 40_000);

  it('Filters opens the tablet sheet and a facet narrows the library', async () => {
    await wrap();
    await ready();
    await fireEvent.press(screen.getByTestId('btn-filter'));
    await waitFor(() => expect(screen.getByTestId('filter-sheet')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('filter-mon-unmonitored'));
    expect(useLibraryFilter.getState().mon).toBe('unmonitored');
    expect(screen.getByTestId('filter-match-count')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('btn-filter-reset'));
    expect(useLibraryFilter.getState().mon).toBe('all');
  }, 40_000);

  it('A-Z rail shows for a title sort with more than 12 items', async () => {
    const many = Array.from({ length: 14 }, (_, i) => ({
      ...ungrouped,
      id: 100 + i,
      title: `${String.fromCharCode(65 + i)} Title`,
    }));
    server.use(
      http.get(`${BASE}/api/series`, () =>
        HttpResponse.json({ rows: many, total: many.length, page: 1, limit: 50 }),
      ),
      http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: [] })),
    );
    useLibraryFilter.getState().setSort('title:asc');
    await wrap();
    await ready();
    await waitFor(() => expect(screen.getByTestId('library-letter-rail')).toBeTruthy());
  }, 40_000);

  it('iPad has the Add series pill; Android relies on the rail FAB and the docked search', async () => {
    const ios = await wrap('ios');
    await ready();
    expect(screen.getByTestId('library-add')).toBeTruthy();
    expect(screen.queryByTestId('docked-search')).toBeNull();
    expect(useShellFabStore.getState().fab).toBeNull();
    await ios.unmount();

    await wrap('android');
    await ready();
    expect(screen.queryByTestId('library-add')).toBeNull();
    expect(screen.getByTestId('docked-search')).toBeTruthy();
    await waitFor(() => expect(useShellFabStore.getState().fab?.label).toBe('Add series'));
  }, 40_000);

  describe('focus guards, empty groups and accessibility actions', () => {
    let handlers: Array<() => boolean> = [];
    let spy: jest.SpyInstance;
    beforeEach(() => {
      handlers = [];
      spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((
        _e: string,
        h: () => boolean,
      ) => {
        handlers.push(h);
        return {
          remove: () => {
            handlers = handlers.filter((x) => x !== h);
          },
        };
      }) as never);
    });
    afterEach(() => spy.mockRestore());

    it('Back pops a group level only while Library is the focused screen', async () => {
      const qc = sharedQc();
      const view = await render(tree('android', qc));
      await ready();
      await fireEvent.press(screen.getByTestId('group-row-1'));
      await waitFor(() => expect(screen.getByTestId('group-crumbs')).toBeTruthy());
      expect(handlers.length).toBe(1);

      // A series page is pushed over Library (or another tab is opened): the
      // screen stays mounted but unfocused, so Back must reach the navigator.
      mockFocused = false;
      await view.rerender(tree('android', qc));
      expect(handlers.length).toBe(0);

      // Back on Library again pops the group level.
      mockFocused = true;
      await view.rerender(tree('android', qc));
      expect(handlers.length).toBe(1);
      await act(async () => {
        expect(handlers[0]!()).toBe(true);
      });
      await waitFor(() => expect(screen.queryByTestId('group-crumbs')).toBeNull());
    }, 40_000);

    it('the rail FAB is offered only while Library is focused', async () => {
      const qc = sharedQc();
      const view = await render(tree('android', qc));
      await ready();
      await waitFor(() => expect(useShellFabStore.getState().fab?.label).toBe('Add series'));
      mockFocused = false;
      await view.rerender(tree('android', qc));
      expect(useShellFabStore.getState().fab).toBeNull();
      mockFocused = true;
      await view.rerender(tree('android', qc));
      expect(useShellFabStore.getState().fab?.label).toBe('Add series');
    }, 40_000);

    const emptyGroup = () =>
      server.use(
        http.get(`${BASE}/api/library/groups`, () =>
          HttpResponse.json({
            groups: [
              ...GROUPS,
              {
                id: 9,
                name: 'Empty',
                parentId: null,
                path: 'Empty',
                seriesCount: 0,
                subgroupCount: 0,
              },
            ],
          }),
        ),
      );

    it('an empty group tells admins how to fill it', async () => {
      useRole('admin');
      emptyGroup();
      await wrap();
      await ready();
      await fireEvent.press(await screen.findByTestId('group-row-9'));
      await waitFor(() => expect(screen.getByTestId('library-group-empty')).toBeTruthy());
      expect(screen.getByText(/choose Move to group/)).toBeTruthy();
    }, 40_000);

    it('an empty group tells members only that it is empty', async () => {
      useRole('member');
      emptyGroup();
      await wrap();
      await ready();
      await fireEvent.press(await screen.findByTestId('group-row-9'));
      await waitFor(() => expect(screen.getByTestId('library-group-empty')).toBeTruthy());
      expect(screen.getByText('This group is empty')).toBeTruthy();
      expect(screen.queryByText(/Move to group/)).toBeNull();
    }, 40_000);

    it('cards and rows mirror the long-press menu as accessibility actions', async () => {
      useRole('admin');
      await wrap();
      await ready();
      const card = screen.getByTestId(`grid-card-${ungrouped.id}`);
      const names = (card.props.accessibilityActions as { name: string }[]).map((a) => a.name);
      expect(names).toEqual(expect.arrayContaining(['open', 'move', 'monitor']));
      const move = (card.props.accessibilityActions as { name: string; label: string }[]).find(
        (a) => a.name === 'move',
      );
      expect(move?.label).toBe('Move to group');
      await act(async () => {
        card.props.onAccessibilityAction({ nativeEvent: { actionName: 'open' } });
      });
      expect(mockNavigate).toHaveBeenCalledWith(
        'SeriesOverview',
        expect.objectContaining({ seriesId: String(ungrouped.id) }),
      );
    }, 40_000);

    it('the page scrolls its last row clear of the mini player', async () => {
      const qc = sharedQc();
      const pad = () =>
        (
          screen.getByTestId('library-scroll').props.contentContainerStyle as {
            paddingBottom: number;
          }
        ).paddingBottom;
      const view = await render(tree('ios', qc));
      await ready();
      expect(pad()).toBe(96);
      // iPad capsule: 24 + 74 reserved, so the base 96 is not enough.
      await view.rerender(
        <TabBarInsetProvider value={{ overlay: 98 }}>{tree('ios', qc)}</TabBarInsetProvider>,
      );
      expect(pad()).toBe(98 + 16);
    }, 40_000);

    it('members get only the actions they can use', async () => {
      useRole('member');
      await wrap();
      await ready();
      const card = screen.getByTestId(`grid-card-${ungrouped.id}`);
      const names = (card.props.accessibilityActions as { name: string }[]).map((a) => a.name);
      expect(names).toContain('open');
      expect(names).not.toContain('move');
      expect(names).not.toContain('monitor');
    }, 40_000);
  });
});

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
