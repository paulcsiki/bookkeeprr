import { render, screen, waitFor, fireEvent, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse, delay } from 'msw';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactNode } from 'react';
import UserProfile from '@/screens/profile/UserProfile';
import Users from '@/screens/settings/Users';
import HomeDashboard from '@/screens/HomeDashboard';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { profileSnapshotKey } from '@/api/hooks/useUserProfile';
import { server } from '../../mocks/server';
import { fixtureUserProfile } from '../../mocks/fixtures';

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

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockTabNavigate = jest.fn();
const mockTabDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      push: jest.fn(),
      goBack: mockGoBack,
      canGoBack: () => true,
      getParent: () => ({ navigate: mockTabNavigate, dispatch: mockTabDispatch }),
    }),
    useRoute: () => ({ params: { userId: 2 }, key: 'mock-route', name: 'UserProfile' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useIsFocused: () => true,
    useNavigationState: () => undefined,
  };
});

function renderScreen(node: ReactNode, platform: KitPlatform = 'ios') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>{node}</QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

function setOnline(v: boolean) {
  useConnectivity.setState({ deviceOnline: v, serverReachable: v });
}

const NEW_ACCOUNT = {
  ...fixtureUserProfile(1)!,
  stats: { minutes: 0, units: 0, booksFinished: 0, streakDays: 0 },
  serverRank: 4,
  longestStreak: 0,
  continueItems: [],
  activity: [],
  format: { byType: {}, totalMinutes: 0 },
  trend: Array(12).fill(0),
  heatmap: [],
  activeDays: 0,
  finished: [],
};

beforeEach(async () => {
  mockNavigate.mockClear();
  mockGoBack.mockClear();
  mockTabNavigate.mockClear();
  mockTabDispatch.mockClear();
  setOnline(true);
  await AsyncStorage.clear();
});

// ── busy reader ──────────────────────────────────────────────

it('always shows your own profile, ignoring any userId param', async () => {
  const seen: string[] = [];
  server.use(
    http.get('https://srv/api/profile/:id', ({ params }) => {
      seen.push(String(params.id));
      return HttpResponse.json(fixtureUserProfile(Number(params.id)));
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(seen).toEqual(['1']);
  expect(screen.getByTestId('profile-name')).toHaveTextContent('paul');
  expect(screen.getByTestId('profile-you-badge')).toHaveTextContent('YOU');
  expect(screen.getByTestId('profile-role-badge')).toHaveTextContent('OWNER');
  // No member switcher anywhere.
  expect(screen.queryByTestId(/^profile-member-/)).toBeNull();
});

it('shows your email to you only, under your name', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-email')).toBeTruthy());
  expect(screen.getByTestId('profile-email')).toHaveTextContent('paul@bookkeeprr.local');
});

it('hides the email line when it is already the name', async () => {
  server.use(
    http.get('https://srv/api/profile/1', () => {
      const p = fixtureUserProfile(1)!;
      return HttpResponse.json({
        ...p,
        member: { ...(p.member as object), name: 'paul@bookkeeprr.local' },
      });
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.queryByTestId('profile-email')).toBeNull();
});

it('renders the busy-reader sections', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());

  // Stat tiles: 5400 minutes -> 90 hrs, 18 finished, 6-day streak, rank #1 of 4.
  expect(screen.getByTestId('profile-stat-time')).toHaveTextContent(/90 hrs/);
  expect(screen.getByTestId('profile-stat-finished')).toHaveTextContent(/18 books/);
  expect(screen.getByTestId('profile-stat-streak')).toHaveTextContent(/6 days/);
  expect(screen.getByTestId('profile-stat-rank')).toHaveTextContent(/#1 of 4/);
  expect(screen.getByTestId('profile-loves-pill')).toBeTruthy();

  // Reading now (mixed types -> "reading"), with progress.
  expect(screen.getByText("You're reading")).toBeTruthy();
  expect(screen.getByTestId('profile-reading-1')).toBeTruthy();
  expect(screen.getByText('40%')).toBeTruthy();

  // Activity: 4 of 5 rows until "See all"; audiobook verbs say listening.
  expect(screen.getByTestId('profile-activity-4')).toBeTruthy();
  expect(screen.queryByTestId('profile-activity-5')).toBeNull();
  expect(screen.getByText(/Started listening to/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('profile-activity-toggle'));
  expect(screen.getByTestId('profile-activity-5')).toBeTruthy();
  expect(screen.getByText('Show less')).toBeTruthy();

  // Format legend sorted by minutes, in app vocabulary.
  expect(screen.getByTestId('profile-format-manga')).toHaveTextContent(/53h 20m/);
  expect(screen.getByTestId('profile-format-audio')).toHaveTextContent(/24h 10m/);

  // Trend average, heatmap tiles, finished shelf.
  expect(screen.getByTestId('profile-trend-avg')).toHaveTextContent('1h 3m/wk');
  expect(screen.getByTestId('profile-heat-active')).toHaveTextContent(/122 days/);
  expect(screen.getByTestId('profile-heat-longest')).toHaveTextContent(/21 days/);
  expect(screen.getByTestId('profile-heat-grid')).toBeTruthy();
  expect(screen.getByText('Recently finished')).toBeTruthy();
  expect(screen.getByTestId('profile-finished-2')).toBeTruthy();
  expect(screen.getByText('Vol. 7')).toBeTruthy();
});

it('says listening when everything in progress is an audiobook', async () => {
  server.use(
    http.get('https://srv/api/profile/1', () => {
      const p = fixtureUserProfile(1)! as { continueItems: { contentType: string }[] };
      return HttpResponse.json({
        ...p,
        continueItems: p.continueItems.filter((c) => c.contentType === 'audiobook'),
      });
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByText("You're listening to")).toBeTruthy());
});

it('opens a reading title in the Library tab', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-reading-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('profile-reading-1'));
  const action = mockTabDispatch.mock.calls[0][0];
  expect(action.payload.name).toBe('Library');
  expect(action.payload.params.state.routes[1]).toEqual({
    name: 'SeriesOverview',
    params: { seriesId: '1' },
  });
});

it('Edit account opens Settings > Account above the Settings hub', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('profile-edit'));
  const action = mockTabDispatch.mock.calls[0][0];
  expect(action.payload.name).toBe('Settings');
  expect(action.payload.params.state.routes.map((r: { name: string }) => r.name)).toEqual([
    'SettingsHome',
    'MobAccount',
  ]);
});

it('renders on Android with the M3 push bar and no large title', async () => {
  await renderScreen(<UserProfile />, 'android');
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.getByTestId('push-bar')).toBeTruthy();
  expect(screen.queryByTestId('large-title')).toBeNull();
});

// ── new account ──────────────────────────────────────────────

it('shows the empty copy for a new account', async () => {
  server.use(http.get('https://srv/api/profile/1', () => HttpResponse.json(NEW_ACCOUNT)));
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.getByText('Nothing in progress')).toBeTruthy();
  expect(screen.getByTestId('profile-activity-empty')).toBeTruthy();
  expect(screen.getByTestId('profile-format-empty')).toBeTruthy();
  expect(screen.getByTestId('profile-finished-empty')).toBeTruthy();
  expect(screen.getByTestId('profile-stat-rank')).toHaveTextContent(/- of 4/);
  expect(screen.queryByTestId('profile-loves')).toBeNull();
  expect(screen.queryByTestId('profile-trend-avg')).toBeNull();
  await fireEvent.press(screen.getByTestId('profile-open-library'));
  expect(mockTabNavigate).toHaveBeenCalledWith('Library', { screen: 'LibraryHome' });
});

// ── loading, error, offline ─────────────────────────────────

it('shows skeletons while loading', async () => {
  server.use(
    http.get('https://srv/api/profile/1', async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-loading')).toBeTruthy());
});

it('shows the error state and recovers with Try again', async () => {
  let calls = 0;
  server.use(
    http.get('https://srv/api/profile/1', () => {
      calls += 1;
      if (calls === 1) return new HttpResponse(null, { status: 500 });
      return HttpResponse.json(fixtureUserProfile(1));
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-error')).toBeTruthy());
  expect(screen.getByText("Couldn't load profile")).toBeTruthy();
  expect(screen.queryByTestId('profile-edit')).toBeNull();
  await fireEvent.press(screen.getByTestId('profile-retry'));
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(calls).toBe(2);
});

it('keeps showing the data with an offline banner when the connection drops', async () => {
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  await act(async () => setOnline(false));
  expect(screen.getByTestId('profile-offline')).toHaveTextContent(
    /Offline\. Showing stats from your last sync, just now\./,
  );
  expect(screen.getByTestId('profile-header')).toBeTruthy();
});

it('shows the stored snapshot offline on a cold start', async () => {
  const twoHoursAgo = Date.now() - 2 * 3600_000;
  await AsyncStorage.setItem(
    profileSnapshotKey('https://srv', 1),
    JSON.stringify({ at: twoHoursAgo, data: fixtureUserProfile(1) }),
  );
  setOnline(false);
  server.use(
    http.get('https://srv/api/profile/1', async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-header')).toBeTruthy());
  expect(screen.getByTestId('profile-offline')).toHaveTextContent(/2h ago/);
});

it('falls back to the snapshot with a warning when the server errors', async () => {
  await AsyncStorage.setItem(
    profileSnapshotKey('https://srv', 1),
    JSON.stringify({ at: Date.now() - 60_000, data: fixtureUserProfile(1) }),
  );
  server.use(
    http.get('https://srv/api/profile/1', async () => {
      await delay(50);
      return new HttpResponse(null, { status: 500 });
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-stale')).toBeTruthy());
  expect(screen.getByTestId('profile-header')).toBeTruthy();
});

it('shows an offline empty state when offline with nothing stored', async () => {
  setOnline(false);
  server.use(
    http.get('https://srv/api/profile/1', async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }),
  );
  await renderScreen(<UserProfile />);
  await waitFor(() => expect(screen.getByTestId('profile-offline-empty')).toBeTruthy());
});

// ── entry points ─────────────────────────────────────────────

it('Settings > Users rows no longer open member profiles', async () => {
  await renderScreen(<Users />);
  const row = await screen.findByTestId('user-row-2');
  await fireEvent.press(row);
  expect(mockNavigate).not.toHaveBeenCalledWith('UserProfile', expect.anything());
});

// The redesigned Home's leaderboard rows are not tappable (Profile is reached
// from the account sheet), so no row opens another member's profile.
it('leaderboard rows do not open member profiles', async () => {
  server.use(
    http.get('https://srv/api/dashboard', () =>
      HttpResponse.json({
        period: 'week',
        greetingName: 'paul',
        memberCount: 3,
        continueItems: [],
        personal: {
          current: { minutes: 120, units: 4, booksFinished: 1, streakDays: 2 },
          previous: { minutes: 60, units: 2, booksFinished: 0, streakDays: 1 },
          distribution: [0, 0, 0, 0, 0],
          trend: [10, 20],
          favType: 'manga',
        },
        goals: { goals: {}, yearBooksDone: 0, weekMinutesDone: 0, streakDays: 0 },
        leaderboard: {
          time: [
            { userId: 1, displayName: 'paul', avatarUrl: null, role: 'admin', value: 300 },
            { userId: 2, displayName: 'sofia', avatarUrl: null, role: 'user', value: 200 },
          ],
          books: [],
          streak: [],
        },
        format: { byType: {}, totalMinutes: 0 },
        releases: [],
        server: { minutes: 0, booksFinished: 0, units: 0, activeReaders: 0, totalMembers: 3 },
        recent: [],
        feed: [],
      }),
    ),
    http.get('https://srv/api/dashboard/prefs', () =>
      HttpResponse.json({ order: [], enabled: {} }),
    ),
    http.get('https://srv/api/reader/progress', () => HttpResponse.json({ items: [] })),
  );
  const { useProfile } = jest.requireActual('@/state/profileStore');
  useProfile.setState({ id: 1 });

  await renderScreen(<HomeDashboard />);
  await fireEvent.press(await screen.findByTestId('leaderboard-row-2'));
  expect(mockNavigate).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('leaderboard-row-1'));
  expect(mockNavigate).not.toHaveBeenCalled();
  useProfile.setState({ id: null });
});
