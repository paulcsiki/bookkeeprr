import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { Clipboard, Linking } from 'react-native';
import Calendar from '@/screens/calendar/Calendar';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { server } from '../../mocks/server';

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

/** YYYY-MM-DD of `day`, `months` after the current UTC month (fixture pinning). */
function ymdIn(day: number, months = 0): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, day))
    .toISOString()
    .slice(0, 10);
}

function renderCalendar(platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>
            <Calendar />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function ready() {
  await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
}

beforeEach(() => {
  mockGoBack.mockClear();
  mockTabNavigate.mockClear();
  mockTabDispatch.mockClear();
});

it('renders the month with type dots, the stats line and the iOS large title', async () => {
  await renderCalendar();
  await ready();
  expect(screen.getByTestId('cal-stats').props.children).toBeTruthy();
  expect(screen.getByText(/^8 in /, { exact: false })).toBeTruthy();
  expect(screen.getByTestId('large-title')).toBeTruthy();
  const busy = ymdIn(9);
  // The busy day has four releases but at most three dots.
  expect(screen.getByLabelText(new RegExp(`, 4 releases$`))).toBeTruthy();
  expect(screen.getAllByTestId(new RegExp(`^cal-dot-${busy}-`))).toHaveLength(3);
  expect(screen.getByTestId(`cal-dot-${ymdIn(15)}-comic`)).toBeTruthy();
}, 60_000);

it('Android puts the title in the bar only', async () => {
  await renderCalendar('android');
  await ready();
  expect(screen.queryByTestId('large-title')).toBeNull();
  expect(screen.getByTestId('push-bar-title').props.children).toBe('Calendar');
}, 20_000);

it("lists a busy day's releases with their state and opens the series on tap", async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId(`cal-day-${ymdIn(9)}`));
  for (const id of [9104, 9105, 9106, 9107])
    expect(screen.getByTestId(`cal-release-${id}`)).toBeTruthy();
  expect(within(screen.getByTestId('cal-status-9104')).getByText('42%')).toBeTruthy();
  expect(within(screen.getByTestId('cal-status-9105')).getByText('On disk')).toBeTruthy();
  // Content-aware unit line: an ebook shows its volume title.
  expect(screen.getByText('Book 3 · The Well of Ascension')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-release-9105'));
  expect(mockTabDispatch).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(mockTabDispatch.mock.calls[0][0])).toContain('"seriesId":"13"');
}, 20_000);

it('shows "Nothing on this day." for a quiet day', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId(`cal-day-${ymdIn(14)}`));
  expect(screen.getByTestId('cal-day-empty')).toBeTruthy();
}, 20_000);

it('shows the empty month with a Next up jump', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-next'));
  await waitFor(() => expect(screen.getByTestId('cal-empty-month')).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(screen.getByText(/Witch Hat Atelier Vol\. 14/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-jump'));
  await waitFor(() => expect(screen.getByTestId('cal-release-9108')).toBeTruthy(), {
    timeout: 10_000,
  });
  // Today returns to the current month.
  await fireEvent.press(screen.getByTestId('cal-today'));
  await waitFor(() => expect(screen.getByTestId(`cal-day-${ymdIn(9)}`)).toBeTruthy());
}, 30_000);

it('Upcoming lists releases from today on, grouped by day', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-view-agenda'));
  await waitFor(() => expect(screen.getByTestId(`cal-agenda-${ymdIn(6, 2)}`)).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(screen.getByTestId('cal-release-9108')).toBeTruthy();
}, 20_000);

it('Upcoming chips count the upcoming list, not the month', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-view-agenda'));
  await waitFor(() => expect(screen.getByTestId('cal-release-9108')).toBeTruthy(), {
    timeout: 10_000,
  });
  const listed = screen.getAllByTestId(/^cal-release-/).length;
  expect(within(screen.getByTestId('cal-chip-all')).getByText(String(listed))).toBeTruthy();
}, 20_000);

it('filters by type and by monitoring', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId(`cal-day-${ymdIn(9)}`));
  await fireEvent.press(screen.getByTestId('cal-chip-monitored'));
  expect(screen.queryByTestId('cal-release-9107')).toBeNull();
  expect(screen.getByTestId('cal-release-9104')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-chip-comic'));
  expect(screen.queryByTestId('cal-release-9104')).toBeNull();
  expect(screen.getByTestId('cal-release-9105')).toBeTruthy();
  expect(screen.getByText(/^2 in /, { exact: false })).toBeTruthy();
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
  await fireEvent.press(screen.getByTestId('cal-go-discover'));
  expect(mockTabNavigate).toHaveBeenCalledWith('Discover', { screen: 'DiscoverHome' });
}, 20_000);

it('shows skeletons while loading', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  server.use(
    http.get('https://srv/api/calendar', async () => {
      await gate;
      return HttpResponse.json({ entries: [] });
    }),
  );
  await renderCalendar();
  expect(screen.getByTestId('cal-stats-skeleton')).toBeTruthy();
  expect(screen.getByTestId('cal-rows-skeleton')).toBeTruthy();
  release();
  await ready();
}, 20_000);

it('shows an error with Try again when the calendar fails', async () => {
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

/** True for the year-wide upcoming fetch (from today, a year out), not a month grid. */
function isUpcomingUrl(url: string): boolean {
  const u = new URL(url);
  const from = Date.parse(u.searchParams.get('from') ?? '');
  const to = Date.parse(u.searchParams.get('to') ?? '');
  return to - from > 100 * 86_400_000;
}

it('Upcoming shows an error with Try again when its fetch fails', async () => {
  let fail = true;
  server.use(
    http.get('https://srv/api/calendar', ({ request }) =>
      fail && isUpcomingUrl(request.url)
        ? HttpResponse.json({ error: 'x' }, { status: 500 })
        : undefined,
    ),
  );
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-view-agenda'));
  await waitFor(() => expect(screen.getByTestId('cal-agenda-retry')).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(screen.queryByTestId('cal-agenda-empty')).toBeNull();
  fail = false;
  await fireEvent.press(screen.getByTestId('cal-agenda-retry'));
  await waitFor(() => expect(screen.getByTestId(`cal-agenda-${ymdIn(6, 2)}`)).toBeTruthy(), {
    timeout: 10_000,
  });
}, 30_000);

it('the empty month says it could not check what is next, with Retry, when Upcoming fails', async () => {
  server.use(
    http.get('https://srv/api/calendar', ({ request }) =>
      isUpcomingUrl(request.url) ? HttpResponse.json({ error: 'x' }, { status: 500 }) : undefined,
    ),
  );
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-next'));
  await waitFor(() => expect(screen.getByTestId('cal-empty-month')).toBeTruthy(), {
    timeout: 10_000,
  });
  await waitFor(() => expect(screen.getByTestId('cal-next-retry')).toBeTruthy());
  expect(screen.queryByText(/Nothing scheduled after this either/)).toBeNull();
}, 30_000);

it('a failed refresh keeps the loaded month instead of the error state', async () => {
  let fail = false;
  server.use(
    http.get('https://srv/api/calendar', () =>
      fail ? HttpResponse.json({ error: 'x' }, { status: 500 }) : undefined,
    ),
  );
  await renderCalendar();
  await ready();
  fail = true;
  const scroll = screen.getByTestId('screen-calendar-scroll');
  await act(async () => {
    await scroll.props.refreshControl.props.onRefresh();
  });
  await waitFor(() => expect(scroll.props.refreshControl.props.refreshing).toBe(false));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 100));
  });
  expect(screen.queryByText("Couldn't load the calendar")).toBeNull();
  expect(screen.getByTestId('cal-stats')).toBeTruthy();
}, 30_000);

function todayPlus(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function entryOn(date: string, over: Record<string, unknown> = {}) {
  return {
    date,
    volumeId: 9500,
    volumeNumber: 5,
    volumeTitle: null,
    seriesId: 7,
    seriesTitle: 'Berserk',
    contentType: 'manga',
    coverUrl: null,
    author: null,
    publisher: null,
    monitoring: 'all',
    onDisk: false,
    download: null,
    ...over,
  };
}

/** Serve `entries`, honouring the [from, to) window like the real route. */
function serveCalendar(entries: ReturnType<typeof entryOn>[]) {
  server.use(
    http.get('https://srv/api/calendar', ({ request }) => {
      const url = new URL(request.url);
      const from = url.searchParams.get('from') ?? '';
      const to = url.searchParams.get('to') ?? '';
      return HttpResponse.json({ entries: entries.filter((e) => e.date >= from && e.date < to) });
    }),
  );
}

it("lists a day's releases with per-type unit labels and opens the series in the Library stack", async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId(`cal-day-${ymdIn(15)}`));
  expect(screen.getByTestId('cal-release-9101')).toBeTruthy();
  expect(screen.getByTestId('cal-release-9102')).toBeTruthy();
  // A comic is "#12", not "Vol. 12"; a light novel is a volume.
  expect(screen.getByLabelText(/^Saga, #12/)).toBeTruthy();
  expect(screen.getByLabelText(/^Spice and Wolf, Vol\. 24/)).toBeTruthy();

  await fireEvent.press(screen.getByTestId('cal-release-9101'));
  // openSeriesInLibrary dispatches a navigate to the Library tab whose nested
  // stack is seeded with LibraryHome beneath SeriesOverview (rooted stack).
  expect(mockTabDispatch).toHaveBeenCalledTimes(1);
  const action = mockTabDispatch.mock.calls[0][0];
  expect(action.payload.name).toBe('Library');
  expect(action.payload.params.state.routes.map((r: { name: string }) => r.name)).toEqual([
    'LibraryHome',
    'SeriesOverview',
  ]);
  expect(action.payload.params.state.routes[1].params).toEqual({ seriesId: '3' });
}, 20_000);

it('puts seeded releases on the right days', async () => {
  await renderCalendar();
  await ready();
  expect(screen.getAllByTestId(new RegExp(`^cal-dot-${ymdIn(3)}-`))).toHaveLength(1);
  expect(screen.getAllByTestId(new RegExp(`^cal-dot-${ymdIn(15)}-`))).toHaveLength(2);
  expect(screen.getAllByTestId(new RegExp(`^cal-dot-${ymdIn(22)}-`))).toHaveLength(1);
  expect(screen.queryAllByTestId(new RegExp(`^cal-dot-${ymdIn(14)}-`))).toHaveLength(0);
}, 20_000);

it('shows per-type counts on the chips and filters the dots and the stats line', async () => {
  await renderCalendar();
  await ready();
  expect(within(screen.getByTestId('cal-chip-all')).getByText('8')).toBeTruthy();
  expect(within(screen.getByTestId('cal-chip-comic')).getByText('2')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('cal-chip-comic'));
  expect(screen.getByText(/^2 in /, { exact: false })).toBeTruthy();
  expect(screen.getByTestId(`cal-dot-${ymdIn(15)}-comic`)).toBeTruthy();
  expect(screen.queryAllByTestId(new RegExp(`^cal-dot-${ymdIn(3)}-`))).toHaveLength(0);
  // The chip keeps its own month total while selected.
  expect(within(screen.getByTestId('cal-chip-comic')).getByText('2')).toBeTruthy();
}, 20_000);

it('keeps a selected type chip with a zero count in an empty month', async () => {
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-chip-comic'));
  await fireEvent.press(screen.getByTestId('cal-next'));
  await waitFor(() => expect(screen.getByTestId('cal-empty-month')).toBeTruthy(), {
    timeout: 10_000,
  });
  const chip = screen.getByTestId('cal-chip-comic');
  expect(chip.props.accessibilityState?.selected).toBe(true);
  expect(within(chip).getByText('0')).toBeTruthy();
}, 30_000);

it('a month that fails to load shows the error; retrying recovers and the first month is intact', async () => {
  let fail = true;
  server.use(
    http.get('https://srv/api/calendar', ({ request }) => {
      // The current month's grid starts on or before its 1st; the next month's
      // grid starts in the last week of the current month.
      const from = new URL(request.url).searchParams.get('from') ?? '';
      return fail && !isUpcomingUrl(request.url) && from > ymdIn(15)
        ? HttpResponse.json({ error: 'x' }, { status: 500 })
        : undefined;
    }),
  );
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-next'));
  await waitFor(() => expect(screen.getByText("Couldn't load the calendar")).toBeTruthy(), {
    timeout: 10_000,
  });
  fail = false;
  await fireEvent.press(screen.getByTestId('cal-retry'));
  await waitFor(() => expect(screen.getByTestId('cal-empty-month')).toBeTruthy(), {
    timeout: 10_000,
  });
  await fireEvent.press(screen.getByTestId('cal-today'));
  await waitFor(() => expect(screen.getByTestId(`cal-day-${ymdIn(15)}`)).toBeTruthy());
  expect(screen.getByTestId('cal-stats')).toBeTruthy();
  expect(screen.getAllByTestId(new RegExp(`^cal-dot-${ymdIn(15)}-`))).toHaveLength(2);
}, 30_000);

it('a month that fails keeps the month header, arrows and chips, so another month is one tap away', async () => {
  server.use(
    http.get('https://srv/api/calendar', ({ request }) => {
      const from = new URL(request.url).searchParams.get('from') ?? '';
      return !isUpcomingUrl(request.url) && from > ymdIn(15)
        ? HttpResponse.json({ error: 'x' }, { status: 500 })
        : undefined;
    }),
  );
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-next'));
  await waitFor(() => expect(screen.getByTestId('cal-retry')).toBeTruthy(), { timeout: 10_000 });
  // The error sits in the content area; the navigation and filters stay.
  expect(screen.getByTestId('cal-month-title')).toBeTruthy();
  expect(screen.getByTestId('cal-prev')).toBeTruthy();
  expect(screen.getByTestId('cal-today')).toBeTruthy();
  expect(screen.getByTestId('cal-grid')).toBeTruthy();
  expect(screen.getAllByTestId(/^cal-chip-/).length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByTestId('cal-prev'));
  await waitFor(() => expect(screen.queryByTestId('cal-retry')).toBeNull());
  expect(screen.getAllByTestId(new RegExp(`^cal-dot-${ymdIn(15)}-`))).toHaveLength(2);
}, 30_000);

it('the empty month jumps to the month of the next release and lists it', async () => {
  const when = todayPlus(60);
  serveCalendar([entryOn(when)]);
  await renderCalendar();
  await waitFor(() => expect(screen.getByTestId('cal-empty-month')).toBeTruthy(), {
    timeout: 15_000,
  });
  await waitFor(() => expect(screen.getByTestId('cal-jump')).toBeTruthy(), { timeout: 10_000 });
  await fireEvent.press(screen.getByTestId('cal-jump'));
  await waitFor(() => expect(screen.getByTestId('cal-release-9500')).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(screen.queryByTestId('cal-empty-month')).toBeNull();
  expect(screen.getByTestId('cal-selected-title')).toBeTruthy();
  expect(screen.getByTestId('cal-month-title').props.children.join('')).toContain(
    String(new Date(`${when}T00:00:00Z`).getUTCFullYear()),
  );
}, 30_000);

it('says nothing is scheduled when no release exists at all', async () => {
  serveCalendar([]);
  await renderCalendar();
  await waitFor(() => expect(screen.getByTestId('cal-empty-month')).toBeTruthy(), {
    timeout: 15_000,
  });
  await waitFor(
    () => expect(screen.getByText(/Nothing scheduled after this either/)).toBeTruthy(),
    { timeout: 10_000 },
  );
  expect(screen.queryByTestId('cal-jump')).toBeNull();
}, 20_000);

it('"Future only" series: the start unit is Not a target, later units Will grab', async () => {
  serveCalendar([
    entryOn(todayPlus(3), {
      volumeId: 9801,
      volumeNumber: 11,
      monitoring: 'future',
      futureFloor: 11,
      preFloor: true,
      seriesTitle: 'At The Start',
    }),
    entryOn(todayPlus(4), {
      volumeId: 9802,
      volumeNumber: 12,
      monitoring: 'future',
      futureFloor: 11,
      preFloor: false,
      seriesTitle: 'Past The Start',
    }),
  ]);
  await renderCalendar();
  await ready();
  await fireEvent.press(screen.getByTestId('cal-view-agenda'));
  await waitFor(() => expect(screen.getByTestId('cal-release-9801')).toBeTruthy(), {
    timeout: 10_000,
  });
  expect(within(screen.getByTestId('cal-status-9801')).getByText('Not a target')).toBeTruthy();
  expect(within(screen.getByTestId('cal-status-9802')).getByText('Will grab')).toBeTruthy();
}, 30_000);

describe('subscribe sheet', () => {
  it.each([
    ['ios', 'webcal://srv/api/calendar/feed.ics?token=', 'Add to Calendar'],
    [
      'android',
      'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fsrv',
      'Add to Google Calendar',
    ],
  ] as const)(
    '%s: copies, opens the calendar app and makes a new link',
    async (platform, target, label) => {
      const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
      const copy = jest.spyOn(Clipboard, 'setString').mockImplementation(() => undefined);
      await renderCalendar(platform);
      await ready();
      await fireEvent.press(screen.getByTestId('cal-subscribe'));
      await waitFor(() => expect(screen.getByTestId('cal-subscribe-url')).toBeTruthy(), {
        timeout: 10_000,
      });
      const shown = screen.getByTestId('cal-subscribe-url').props.children as string;
      expect(shown).toMatch(/\?token=••••$/);
      await fireEvent.press(screen.getByTestId('cal-subscribe-copy'));
      expect(copy).toHaveBeenCalledWith(
        expect.stringMatching(
          /^https:\/\/srv\/api\/calendar\/feed\.ics\?token=fixture-feed-token-\d+$/,
        ),
      );
      await fireEvent.press(screen.getByTestId('cal-subscribe-renew'));
      // Breaks existing subscriptions, so it asks first.
      expect(screen.getByTestId('cal-subscribe-renew-confirm')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('cal-subscribe-renew-confirm'));
      await waitFor(async () => {
        await fireEvent.press(screen.getByTestId('cal-subscribe-copy'));
        const calls = copy.mock.calls.map((c) => c[0]);
        expect(calls[calls.length - 1]).not.toBe(calls[0]);
      });
      expect(screen.getByText(label)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('cal-subscribe-add'));
      expect(open).toHaveBeenCalledWith(expect.stringContaining(target));
      open.mockRestore();
      copy.mockRestore();
    },
    30_000,
  );

  it('Make a new link asks first; Cancel keeps the current link', async () => {
    let rotations = 0;
    server.use(
      http.post('https://srv/api/calendar/feed', () => {
        rotations += 1;
        return undefined;
      }),
    );
    await renderCalendar();
    await ready();
    await fireEvent.press(screen.getByTestId('cal-subscribe'));
    await waitFor(() => expect(screen.getByTestId('cal-subscribe-url')).toBeTruthy(), {
      timeout: 10_000,
    });
    await fireEvent.press(screen.getByTestId('cal-subscribe-renew'));
    expect(screen.getByText(/stops working in every calendar subscribed to it/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cal-subscribe-renew-cancel'));
    expect(screen.queryByTestId('cal-subscribe-renew-confirm')).toBeNull();
    expect(rotations).toBe(0);
  }, 30_000);
});
