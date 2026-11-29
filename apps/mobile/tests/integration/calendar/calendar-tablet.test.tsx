import { render, screen, waitFor, fireEvent, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { StyleSheet, View } from 'react-native';
import CalendarTablet from '@/screens/calendar/CalendarTablet';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, TabBarInsetProvider, type KitPlatform } from '@/components/kit';
import { server } from '../../mocks/server';
import { isTabletDevice } from '@/responsive/deviceKind';

// Tablet landscape.
const mockWin = { width: 1194, height: 834 };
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
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const mockGoBack = jest.fn();
const mockTabNavigate = jest.fn();
const mockTabDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: mockGoBack,
      getParent: () => ({ navigate: mockTabNavigate, dispatch: mockTabDispatch }),
    }),
  };
});

function ymdIn(day: number, months = 0): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, day))
    .toISOString()
    .slice(0, 10);
}

function renderCalendar(platform: KitPlatform = 'ios', mini = 0) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>
            <TabBarInsetProvider value={mini > 0 ? { overlay: mini } : null}>
              <CalendarTablet />
            </TabBarInsetProvider>
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function ready() {
  await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
}

/** The popover anchors to a measured window rect; the host mock has no layout. */
function mockMeasure() {
  jest
    .spyOn(View.prototype, 'measureInWindow')
    .mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) =>
      cb(300, 200, 120, 19),
    );
}

beforeEach(() => {
  mockWin.width = 1194;
  mockWin.height = 834;
  mockGoBack.mockClear();
  mockTabNavigate.mockClear();
  mockTabDispatch.mockClear();
});
afterEach(() => jest.restoreAllMocks());

it('renders the toolbar, the stats line and a full-screen month grid with releases in the cells', async () => {
  await renderCalendar();
  await ready();
  expect(screen.getByTestId('cal-title')).toBeTruthy();
  expect(screen.getByText(/^8 in /, { exact: false })).toBeTruthy();
  expect(screen.getByTestId('cal-grid')).toBeTruthy();
  // The releases of the 15th sit in its cell as chips.
  expect(
    within(screen.getByTestId(`cal-day-${ymdIn(15)}`)).getAllByTestId(/^cal-cell-release-/).length,
  ).toBeGreaterThan(0);
  // No side day panel and no phone dots.
  expect(screen.queryByTestId('cal-selected-day')).toBeNull();
  expect(screen.queryByTestId(`cal-dot-${ymdIn(15)}-comic`)).toBeNull();
}, 20_000);

it('a busy day folds into "+N more" when the cells are short, and shows everything when they are tall', async () => {
  await renderCalendar();
  await ready();
  const busy = ymdIn(9);
  // Unmeasured grid: three chips fit, so 4 releases show 2 and "+2 more".
  expect(
    within(screen.getByTestId(`cal-day-${busy}`)).getAllByTestId(/^cal-cell-release-/),
  ).toHaveLength(2);
  expect(screen.getByTestId(`cal-more-${busy}`)).toHaveTextContent('+2 more');
  // A tall grid (5 weeks, 700 high: 140 per cell, 5 chips) shows all four.
  await fireEvent(screen.getByTestId('cal-grid'), 'layout', {
    nativeEvent: { layout: { width: 1100, height: 900 } },
  });
  expect(
    within(screen.getByTestId(`cal-day-${busy}`)).getAllByTestId(/^cal-cell-release-/),
  ).toHaveLength(4);
  expect(screen.queryByTestId(`cal-more-${busy}`)).toBeNull();
}, 20_000);

it('a chip opens the release popover; Open series opens the series in the Library', async () => {
  mockMeasure();
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-cell-release-9105'));
  await waitFor(() => expect(screen.getByTestId('cal-release-details')).toBeTruthy());
  expect(within(screen.getByTestId('cal-pop-status')).getByText('On disk')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-pop-open-series'));
  expect(mockTabDispatch).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"seriesId":"13"');
}, 20_000);

it('"+N more" opens the whole day in the popover, and a row there opens its release', async () => {
  mockMeasure();
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId(`cal-more-${ymdIn(9)}`));
  await waitFor(() => expect(screen.getByTestId('cal-day-popover')).toBeTruthy());
  const day = within(screen.getByTestId('cal-day-popover'));
  for (const id of [9104, 9105, 9106, 9107])
    expect(day.getByTestId(`cal-release-${id}`)).toBeTruthy();
  await fireEvent.press(day.getByTestId('cal-release-9104'));
  await waitFor(() => expect(screen.getByTestId('cal-release-details')).toBeTruthy());
  expect(screen.queryByTestId('cal-day-popover')).toBeNull();
  expect(within(screen.getByTestId('cal-pop-status')).getByText('42%')).toBeTruthy();
}, 20_000);

it('shows the empty month card with a Next up jump, and Today comes back', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-next'));
  await waitFor(() => expect(screen.getByTestId('cal-empty-month')).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(screen.getByText(/Witch Hat Atelier Vol\. 14/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-jump'));
  await waitFor(() => expect(screen.getByTestId('cal-cell-release-9108')).toBeTruthy(), {
    timeout: 10_000,
  });
  await fireEvent.press(screen.getByTestId('cal-today'));
  await waitFor(() => expect(screen.getByTestId(`cal-day-${ymdIn(9)}`)).toBeTruthy());
  await fireEvent.press(screen.getByTestId('cal-prev'));
  await waitFor(() => expect(screen.getByTestId('cal-grid')).toBeTruthy());
}, 30_000);

it('Upcoming is a two-column agenda whose rows open the same popover', async () => {
  mockMeasure();
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-view-agenda'));
  await waitFor(() => expect(screen.getByTestId(`cal-agenda-${ymdIn(6, 2)}`)).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(screen.getByTestId('cal-title')).toHaveTextContent('Upcoming');
  expect(screen.queryByTestId('cal-today')).toBeNull();
  expect(JSON.stringify(screen.getByTestId(`cal-agenda-${ymdIn(6, 2)}`).props.style)).toContain(
    '48%',
  );
  await fireEvent.press(screen.getByTestId('cal-release-9108'));
  await waitFor(() => expect(screen.getByTestId('cal-release-details')).toBeTruthy());
}, 30_000);

it('Upcoming is a single column below the two-pane width', async () => {
  mockWin.width = 820;
  mockWin.height = 1180;
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-view-agenda'));
  await waitFor(() => expect(screen.getByTestId(`cal-agenda-${ymdIn(6, 2)}`)).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(JSON.stringify(screen.getByTestId(`cal-agenda-${ymdIn(6, 2)}`).props.style)).toContain(
    '100%',
  );
}, 30_000);

it('filters by type and monitoring', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-chip-comic'));
  expect(screen.getByText(/^2 in /, { exact: false })).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-chip-monitored'));
  expect(screen.getByTestId('cal-chip-monitored').props.accessibilityState.selected).toBe(true);
}, 20_000);

it('shows the nothing-monitored state and opens Discover', async () => {
  server.use(
    http.get('https://srv/api/library/summary', () =>
      HttpResponse.json({ total: 3, monitored: 0, missing: 0 }),
    ),
  );
  await renderCalendar();
  await waitFor(() => expect(screen.getByTestId('cal-nothing-monitored')).toBeTruthy(), {
    timeout: 15_000,
  });
  expect(screen.getByText('Nothing to show yet')).toBeTruthy();
  expect(screen.queryByTestId('cal-grid')).toBeNull();
  await fireEvent.press(screen.getByTestId('cal-go-discover'));
  expect(mockTabNavigate).toHaveBeenCalledWith('Discover', { screen: 'DiscoverHome' });
}, 20_000);

it('shows the error state with Try again', async () => {
  let fail = true;
  server.use(
    http.get('https://srv/api/calendar', () =>
      fail
        ? HttpResponse.json({ error: 'x' }, { status: 500 })
        : HttpResponse.json({ entries: [] }),
    ),
  );
  await renderCalendar();
  await waitFor(() => expect(screen.getByText("Couldn't load the calendar")).toBeTruthy(), {
    timeout: 15_000,
  });
  fail = false;
  await fireEvent.press(screen.getByTestId('cal-retry'));
  await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 10_000 });
}, 30_000);

it('a failed month keeps the toolbar arrows, Today and the chips, so another month is one tap away', async () => {
  let fail = true;
  server.use(
    http.get('https://srv/api/calendar', () =>
      fail ? HttpResponse.json({ error: 'x' }, { status: 500 }) : undefined,
    ),
  );
  await renderCalendar();
  await waitFor(() => expect(screen.getByTestId('cal-retry')).toBeTruthy(), { timeout: 15_000 });
  expect(screen.getByTestId('cal-toolbar')).toBeTruthy();
  expect(screen.getByTestId('cal-prev')).toBeTruthy();
  expect(screen.getByTestId('cal-next')).toBeTruthy();
  expect(screen.getByTestId('cal-today')).toBeTruthy();
  expect(screen.getByTestId('cal-chips')).toBeTruthy();
  fail = false;
  await fireEvent.press(screen.getByTestId('cal-next'));
  await waitFor(() => expect(screen.queryByTestId('cal-retry')).toBeNull(), { timeout: 10_000 });
  expect(screen.getByTestId(`cal-day-${ymdIn(9, 1)}`)).toBeTruthy();
}, 30_000);

it('Back goes home; Subscribe opens a tablet sheet naming the device', async () => {
  await renderCalendar('ios');
  await ready();
  await fireEvent.press(screen.getByTestId('cal-back'));
  expect(mockGoBack).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('cal-subscribe'));
  await waitFor(() => expect(screen.getByTestId('cal-subscribe-sheet-panel')).toBeTruthy());
  expect(screen.getByText(/to this iPad's calendar/)).toBeTruthy();
}, 20_000);

it('Android: the plain title and the Google Calendar subscribe sheet', async () => {
  await renderCalendar('android');
  await ready();
  expect(screen.getByTestId('cal-today')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-subscribe'));
  await waitFor(() => expect(screen.getByTestId('cal-subscribe-add')).toBeTruthy());
  expect(screen.getByText('Add to Google Calendar')).toBeTruthy();
  expect(screen.getByText(/to this tablet's calendar/)).toBeTruthy();
}, 20_000);

it('the Upcoming agenda ends clear of the audiobook mini player', async () => {
  mockMeasure();
  await renderCalendar('ios', 98);
  await ready();
  await fireEvent.press(screen.getByTestId('cal-view-agenda'));
  await waitFor(() => expect(screen.getByTestId('cal-agenda-scroll')).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(
    StyleSheet.flatten(screen.getByTestId('cal-agenda-scroll').props.contentContainerStyle)
      .paddingBottom,
  ).toBe(98 + 16);
}, 30_000);

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
