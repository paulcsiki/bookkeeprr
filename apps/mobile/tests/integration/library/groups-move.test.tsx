import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import Library from '@/screens/library/LibraryHome';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { KitPlatformProvider } from '@/components/kit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';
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

// The global setup mock returns empty route params; SeriesOverview needs a
// seriesId, so override per-suite (same idiom as series-cta-labels.test.tsx).
let mockRouteParams: Record<string, unknown> = { seriesId: '1' };
const mockSetParams = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), setParams: mockSetParams }),
    useRoute: () => ({ params: mockRouteParams }),
    useFocusEffect: () => {},
  };
});

const BASE = 'https://srv';

const GROUPS = [
  { id: 1, name: 'Shonen', parentId: null, path: 'Shonen', seriesCount: 0, subgroupCount: 0 },
];

beforeEach(() => {
  mockRouteParams = { seriesId: '1' };
  mockSetParams.mockClear();
  useLibraryFilter.getState().reset();
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: GROUPS })),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows: fixtureSeries, total: fixtureSeries.length, page: 1, limit: 50 }),
    ),
  );
});

function wrap(ui: React.ReactElement, platform: 'ios' | 'android' = 'ios') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>{ui}</KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

function capturePatches() {
  const received: Array<{ id: string; body: unknown }> = [];
  server.use(
    http.patch(`${BASE}/api/series/:id`, async ({ request, params }) => {
      received.push({ id: String(params.id), body: await request.json() });
      return HttpResponse.json({ ok: true });
    }),
  );
  return received;
}

it('iOS: long-press opens the series actions; Move to group PATCHes the move', async () => {
  const received = capturePatches();
  await wrap(<Library />);
  const first = fixtureSeries[0]!;
  await waitFor(() => expect(screen.getByTestId(`grid-card-${first.id}`)).toBeTruthy(), {
    timeout: 15_000,
  });

  await fireEvent(screen.getByTestId(`grid-card-${first.id}`), 'longPress');
  await waitFor(() => expect(screen.getByTestId('series-action-move')).toBeTruthy());
  expect(screen.getByTestId('series-action-open')).toBeTruthy();
  expect(screen.getByText('Stop monitoring')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('series-action-move'));

  await waitFor(() => expect(screen.getByTestId('move-row-1')).toBeTruthy());
  expect(screen.getByText(`${first.title} · now in Library`)).toBeTruthy();
  expect(screen.getByTestId('move-confirm')).toBeDisabled(); // "Already here"
  await fireEvent.press(screen.getByTestId('move-row-1'));
  expect(screen.getByText('Move to Shonen')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('move-confirm'));

  await waitFor(() => expect(received).toEqual([{ id: String(first.id), body: { groupId: 1 } }]));
}, 30_000);

it('iOS: the series actions toggle monitoring', async () => {
  const received = capturePatches();
  await wrap(<Library />);
  const first = fixtureSeries[0]!;
  await waitFor(() => expect(screen.getByTestId(`grid-card-${first.id}`)).toBeTruthy(), {
    timeout: 15_000,
  });
  await fireEvent(screen.getByTestId(`grid-card-${first.id}`), 'longPress');
  await waitFor(() => expect(screen.getByTestId('series-action-monitor')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('series-action-monitor'));
  await waitFor(() =>
    expect(received).toEqual([{ id: String(first.id), body: { monitoring: 'none' } }]),
  );
}, 30_000);

it('Android: long-press enters selection; bulk move PATCHes every selected series', async () => {
  const received = capturePatches();
  await wrap(<Library />, 'android');
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  expect(screen.getByTestId('library-add-fab')).toBeTruthy();
  // Selection mode is for admins (its bulk actions are admin-only); wait for
  // the role to load.
  await waitFor(() => expect(screen.getByTestId('library-more')).toBeTruthy());

  await fireEvent(screen.getByTestId('grid-card-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('selection-bar')).toBeTruthy());
  expect(screen.getByText('1 selected')).toBeTruthy();
  expect(screen.queryByTestId('library-add-fab')).toBeNull();
  // Taps toggle selection while selecting.
  await fireEvent.press(screen.getByTestId('grid-card-2'));
  expect(screen.getByText('2 selected')).toBeTruthy();
  expect(screen.queryByTestId('selection-more')).toBeNull(); // single-only overflow

  expect(screen.getByTestId('selection-move')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('selection-move'));
  await waitFor(() => expect(screen.getByTestId('move-row-1')).toBeTruthy());
  expect(screen.getByText('2 series selected')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('move-row-1'));
  await fireEvent.press(screen.getByTestId('move-confirm'));
  await waitFor(() => expect(received).toHaveLength(2));
  expect(received.map((r) => r.body)).toEqual([{ groupId: 1 }, { groupId: 1 }]);
  await waitFor(() => expect(screen.queryByTestId('selection-bar')).toBeNull());
}, 30_000);

it('Android: the selection bar X leaves selection', async () => {
  await wrap(<Library />, 'android');
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  await waitFor(() => expect(screen.getByTestId('library-more')).toBeTruthy());
  await fireEvent(screen.getByTestId('grid-card-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('selection-bar')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('selection-bar-close'));
  expect(screen.queryByTestId('selection-bar')).toBeNull();
}, 30_000);

function asMember() {
  server.use(
    http.get(`${BASE}/api/mobile/me`, () =>
      HttpResponse.json({
        id: 2,
        username: 'reader',
        email: null,
        displayName: null,
        role: 'user',
      }),
    ),
  );
}

it('iOS member: the series actions offer no Move to group or monitoring (admin-only)', async () => {
  asMember();
  await wrap(<Library />);
  const first = fixtureSeries[0]!;
  await waitFor(() => expect(screen.getByTestId(`grid-card-${first.id}`)).toBeTruthy(), {
    timeout: 15_000,
  });
  await fireEvent(screen.getByTestId(`grid-card-${first.id}`), 'longPress');
  await waitFor(() => expect(screen.getByTestId('series-action-open')).toBeTruthy());
  expect(screen.queryByTestId('series-action-move')).toBeNull();
  expect(screen.queryByTestId('series-action-monitor')).toBeNull();
}, 30_000);

it('Android member: long-press opens the series actions, not an empty selection bar', async () => {
  // Every bulk action (Move, Monitor) is admin-only, so selection mode would
  // leave members an empty bar: they get the single-series actions instead.
  asMember();
  await wrap(<Library />, 'android');
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  await fireEvent(screen.getByTestId('grid-card-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('series-action-open')).toBeTruthy());
  expect(screen.queryByTestId('selection-bar')).toBeNull();
  expect(screen.queryByTestId('series-action-move')).toBeNull();
  expect(screen.queryByTestId('series-action-monitor')).toBeNull();
}, 30_000);

it('series detail Settings tab renders the Group row and opens the same sheet', async () => {
  await wrap(<SeriesOverview />); // global nav mock routes to seriesId '1'
  // The Group row lives in the admin-only Settings tab.
  await waitFor(() => expect(screen.getByTestId('btn-settings-tab')).toBeTruthy(), {
    timeout: 15_000,
  });
  await fireEvent.press(screen.getByTestId('btn-settings-tab'));
  await waitFor(() => expect(screen.getByTestId('series-group-row')).toBeTruthy());
  // Fixture detail 1 is ungrouped → root label.
  expect(screen.getByText('Library root')).toBeTruthy();

  await fireEvent.press(screen.getByTestId('series-group-row'));
  await waitFor(() => expect(screen.getByTestId('move-row-root')).toBeTruthy());
  // Unchanged selection (already at root) → confirm disabled.
  expect(screen.getByTestId('move-confirm')).toBeDisabled();
}, 30_000);

it('a groupId route param (a group picked in global search) opens that group', async () => {
  mockRouteParams = { groupId: 1 };
  await wrap(<Library />);
  await waitFor(() => expect(screen.getByTestId('group-back-chip')).toBeTruthy());
  expect(mockSetParams).toHaveBeenCalledWith({ groupId: undefined });
});
