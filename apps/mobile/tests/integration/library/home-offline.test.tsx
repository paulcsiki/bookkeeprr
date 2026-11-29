import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { DashboardResponse } from '@/api/schemas';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { fixtureDashboard } from '../../mocks/dashboard-fixtures';

const mockNavigate = jest.fn();
const mockTabDispatch = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      getParent: () => ({
        navigate: mockNavigate,
        dispatch: mockTabDispatch,
        getParent: () => ({ navigate: mockNavigate }),
      }),
    }),
    useFocusEffect: (cb: () => void) => cb(),
  };
});

// The dashboard data + prefs; offline these are paused (undefined data).
const mockDash = jest.fn();
jest.mock('@/api/hooks/useDashboard', () => ({ useDashboard: () => mockDash() }));
const mockPrefs = jest.fn();
const mockSavePrefs = jest.fn();
jest.mock('@/api/hooks/useDashboardPrefs', () => ({
  useDashboardPrefs: () => ({ data: mockPrefs(), refetch: jest.fn() }),
  useSetDashboardPrefs: () => ({ mutate: mockSavePrefs, isPending: false }),
}));
const mockSaveGoals = jest.fn();
jest.mock('@/api/hooks/useReadingGoals', () => ({
  useSetReadingGoals: () => ({ mutate: mockSaveGoals, isPending: false }),
}));
// Activity header counts (default: nothing cached).
const mockCounts = jest.fn();
jest.mock('@/api/hooks/useDownloadCounts', () => ({ useDownloadCounts: () => mockCounts() }));
const mockMe = jest.fn();
jest.mock('@/api/hooks/useMe', () => ({ useMe: () => ({ data: mockMe() }) }));
// Continue Reading data.
const mockCR = jest.fn();
jest.mock('@/api/hooks/useContinueReading', () => ({
  useContinueReading: () => ({ refetch: jest.fn(), ...mockCR() }),
}));
jest.mock('@/api/hooks/useResetReadingProgress', () => ({
  useResetReadingProgress: () => ({ mutate: jest.fn(), isPending: false }),
}));
// Offline content the rail + empty branch read.
const mockHomeItems = jest.fn();
jest.mock('@/features/system/offlineContent', () => {
  const actual = jest.requireActual('@/features/system/offlineContent');
  return { ...actual, useOfflineHomeItems: () => mockHomeItems() };
});

import { AuthProvider } from '@/auth/AuthContext';
import { useProfile } from '@/state/profileStore';
import HomeDashboard from '@/screens/HomeDashboard';

const DASH = DashboardResponse.parse(fixtureDashboard);

function offItem(o: Partial<OfflineItem> = {}): OfflineItem {
  return {
    readableKey: 'page_file_42',
    readableKeys: ['page_file_42'],
    volumeCount: 2,
    title: 'Berserk',
    seriesName: 'Berserk',
    contentType: 'manga',
    coverUrl: 'file:///c.img',
    hue: 12,
    seriesId: 7,
    bytes: 2048,
    lastReadAt: 1000,
    downloadedAt: 1000,
    resolved: true,
    broken: false,
    volumes: [],
    ...o,
  };
}
function setOnline(v: boolean) {
  useConnectivity.setState({ deviceOnline: v, serverReachable: v });
}
function renderHome(platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <KitPlatformProvider platform={platform}>
          <AuthProvider>
            <HomeDashboard />
          </AuthProvider>
        </KitPlatformProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockTabDispatch.mockClear();
  mockSavePrefs.mockClear();
  mockSaveGoals.mockClear();
  useToasts.setState({ toasts: [] });
  mockDash.mockReturnValue({ data: DASH, refetch: jest.fn(), isLoading: false, isError: false });
  mockPrefs.mockReturnValue(undefined);
  mockMe.mockReturnValue({ id: 1, role: 'admin', email: null });
  mockCounts.mockReturnValue({ data: undefined, isError: false });
  mockCR.mockReturnValue({ data: { items: [] } });
  mockHomeItems.mockReturnValue([]);
  useProfile.setState({
    id: 1,
    username: 'alex@example.com',
    displayName: 'Alex',
    email: 'alex@example.com',
    avatarUrl: null,
    avatarLocalPath: null,
    fetchedAt: 1,
  });
  setOnline(true);
});

describe('online', () => {
  it('renders every widget in the default order with the chips and period control', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-widget-personal')).toBeTruthy());
    for (const id of ['goals', 'leaderboard', 'format', 'feed', 'releases', 'server', 'recent']) {
      expect(screen.getByTestId(`home-widget-${id}`)).toBeTruthy();
    }
    expect(screen.getByTestId('home-next-release')).toBeTruthy();
    expect(screen.getByTestId('home-week-minutes')).toBeTruthy();
    expect(screen.getByTestId('home-streak')).toBeTruthy();
    // The period control sits in the first period-aware widget's slot.
    expect(
      within(screen.getByTestId('home-slot-personal')).getByTestId('home-period-week'),
    ).toBeTruthy();
    expect(screen.queryByTestId('downloaded-rail')).toBeNull();
    expect(screen.queryByTestId('offline-section')).toBeNull();
  });

  it('renders widgets in the saved order and hides disabled ones', async () => {
    mockPrefs.mockReturnValue({
      order: [
        'recent',
        'continue',
        'personal',
        'goals',
        'leaderboard',
        'format',
        'feed',
        'releases',
        'server',
      ],
      enabled: { feed: false, server: false },
    });
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-widget-recent')).toBeTruthy());
    expect(screen.queryByTestId('home-widget-feed')).toBeNull();
    expect(screen.queryByTestId('home-widget-server')).toBeNull();
    const slots = screen.getAllByTestId(/^home-slot-/).map((n) => n.props.testID);
    expect(slots.slice(0, 2)).toEqual(['home-slot-recent', 'home-slot-continue']);
  });

  it('every widget off shows "Your home is empty"', async () => {
    mockPrefs.mockReturnValue({
      order: [],
      enabled: Object.fromEntries(
        [
          'continue',
          'personal',
          'goals',
          'leaderboard',
          'format',
          'feed',
          'releases',
          'server',
          'recent',
        ].map((id) => [id, false]),
      ),
    });
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-empty')).toBeTruthy());
    expect(screen.getByText('Your home is empty')).toBeTruthy();
  });

  it('loading with no data shows the skeleton', async () => {
    mockDash.mockReturnValue({
      data: undefined,
      refetch: jest.fn(),
      isLoading: true,
      isError: false,
    });
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-skeleton')).toBeTruthy());
  });

  it('an error shows a retry banner', async () => {
    const refetch = jest.fn();
    mockDash.mockReturnValue({ data: undefined, refetch, isLoading: false, isError: true });
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-error')).toBeTruthy());
    await fireEvent.press(screen.getByText('Retry'));
    expect(refetch).toHaveBeenCalled();
  });

  it('Calendar link and the next-release chip open the calendar', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-calendar')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('home-calendar'));
    expect(mockNavigate).toHaveBeenCalledWith('Calendar');
    mockNavigate.mockClear();
    await fireEvent.press(screen.getByTestId('home-next-release'));
    expect(mockNavigate).toHaveBeenCalledWith('Calendar');
  });

  it('Customize: saving sends the complete prefs', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-customize')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('home-customize'));
    await fireEvent.press(screen.getByTestId('customize-feed'));
    await fireEvent.press(screen.getByTestId('customize-up-personal'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(mockSavePrefs).toHaveBeenCalledTimes(1);
    const sent = mockSavePrefs.mock.calls[0][0];
    expect(sent.order.slice(0, 2)).toEqual(['personal', 'continue']);
    expect(sent.order).toHaveLength(9);
    expect(sent.enabled.feed).toBe(false);
    expect(sent.enabled.goals).toBe(true);
  });

  it('Customize: a failed save says so', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-customize')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('home-customize'));
    await fireEvent.press(screen.getByTestId('customize-feed'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    const opts = mockSavePrefs.mock.calls[0][1] as { onError?: () => void } | undefined;
    expect(opts?.onError).toBeDefined();
    await act(async () => opts!.onError!());
    expect(useToasts.getState().toasts.at(-1)).toMatchObject({
      message: "Couldn't save your home layout",
      tone: 'err',
    });
  });

  it('the Activity button shows live counts while online', async () => {
    mockCounts.mockReturnValue({ data: { active: 2, failedRecent: 0 }, isError: false });
    await renderHome();
    await waitFor(() => expect(screen.getByLabelText('Activity, 2 downloading')).toBeTruthy());
  });

  it('Goals: Edit opens the sheet and Save sends null for switched-off goals', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-goals-edit')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('home-goals-edit'));
    await fireEvent.press(screen.getByTestId('goal-toggle-streak'));
    await fireEvent.press(screen.getByTestId('goal-weekly-pick-420'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(mockSaveGoals).toHaveBeenCalledWith(
      { yearlyBooks: 52, weeklyMinutes: 420, streakDays: null },
      expect.any(Object),
    );
  });

  it('Android: the M3 search bar carries the (single) avatar and opens Search', async () => {
    await renderHome('android');
    await waitFor(() => expect(screen.getByTestId('home-search-bar')).toBeTruthy());
    expect(screen.getAllByTestId('home-avatar-btn')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('home-search-bar'));
    expect(mockNavigate).toHaveBeenCalledWith('Search', { scope: 'library' });
  });

  it('iOS: no search bar on Home', async () => {
    await renderHome('ios');
    await waitFor(() => expect(screen.getByTestId('home-avatar-btn')).toBeTruthy());
    expect(screen.queryByTestId('home-search-bar')).toBeNull();
  });
});

describe('offline', () => {
  it('shows the offline banner, the Downloaded rail and hides uncached widgets', async () => {
    setOnline(false);
    mockDash.mockReturnValue({
      data: undefined,
      refetch: jest.fn(),
      isLoading: false,
      isError: false,
    });
    mockHomeItems.mockReturnValue([offItem({ readableKey: 'page_file_42', title: 'Berserk' })]);
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('downloaded-rail')).toBeTruthy());
    expect(screen.getByTestId('offline-banner')).toBeTruthy();
    expect(screen.getByTestId('downloaded-card-page_file_42')).toBeTruthy();
    expect(screen.getByTestId('offline-section')).toBeTruthy();
    expect(screen.queryByTestId('home-widget-personal')).toBeNull();
  });

  it('keeps showing cached dashboard widgets, with online-only controls gated', async () => {
    setOnline(false);
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-widget-personal')).toBeTruthy());
    expect(screen.queryByTestId('offline-section')).toBeNull();
    expect(screen.getByTestId('home-customize').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('home-calendar'));
    expect(mockNavigate).not.toHaveBeenCalledWith('Calendar');
    expect(useToasts.getState().toasts.at(-1)?.message).toBe('Unavailable offline');
  });

  it('tapping a downloaded card opens the Reader with the right params', async () => {
    setOnline(false);
    mockHomeItems.mockReturnValue([offItem({ readableKey: 'page_file_42' })]);
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('downloaded-card-page_file_42')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('downloaded-card-page_file_42'));
    // openReaderInLibrary seeds LibraryHome beneath the Reader (rooted stack).
    const action = mockTabDispatch.mock.calls[0][0];
    expect(action.payload.name).toBe('Library');
    expect(action.payload.params.state.routes.map((r: { name: string }) => r.name)).toEqual([
      'LibraryHome',
      'Reader',
    ]);
    expect(action.payload.params.state.routes[1].params).toEqual({
      fileId: '42',
      coverUrl: 'file:///c.img',
      title: 'Berserk',
      contentType: 'manga',
    });
  });

  it('the Activity button hides cached counts offline (no stale "downloading")', async () => {
    setOnline(false);
    mockCounts.mockReturnValue({ data: { active: 2, failedRecent: 1 }, isError: false });
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-activity-button')).toBeTruthy());
    expect(screen.getByTestId('home-activity-button').props.accessibilityLabel).toBe(
      'Activity, nothing in progress',
    );
  });

  it('the Activity button stays usable offline', async () => {
    setOnline(false);
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-activity-button')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('home-activity-button'));
    expect(mockNavigate).toHaveBeenCalledWith('Activity');
  });

  it('nothing downloaded + nothing in progress: shows the empty hint', async () => {
    setOnline(false);
    mockDash.mockReturnValue({
      data: undefined,
      refetch: jest.fn(),
      isLoading: false,
      isError: false,
    });
    await renderHome();
    await waitFor(() => expect(screen.getByText('Nothing downloaded yet')).toBeTruthy());
    expect(screen.queryByTestId('downloaded-rail')).toBeNull();
  });

  it('a paused Continue Reading list is unknown, not empty (no misleading hint)', async () => {
    setOnline(false);
    mockCR.mockReturnValue({ data: undefined });
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    expect(screen.queryByText('Nothing downloaded yet')).toBeNull();
  });
});
