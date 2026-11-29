import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useConnectivity } from '@/state/connectivityStore';
import { DashboardResponse } from '@/api/schemas';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { fixtureDashboard } from '../../mocks/dashboard-fixtures';

/**
 * Home across a fold: the cover screen (390x844, phone class) keeps the phone
 * Home (Activity and avatar in the header, Customize home at the end), the
 * inner screen (foldable-unfolded) the tablet dashboard (paired rows, the shell
 * owns Activity and the avatar). The period, an open Customize sheet with its
 * draft, and the scroll position survive a fold in either direction.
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
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      getParent: () => ({
        navigate: jest.fn(),
        dispatch: jest.fn(),
        getParent: () => ({ navigate: jest.fn() }),
      }),
    }),
    useFocusEffect: (cb: () => void) => cb(),
  };
});
const mockDash = jest.fn();
jest.mock('@/api/hooks/useDashboard', () => ({
  useDashboard: (period: string) => mockDash(period),
}));
jest.mock('@/api/hooks/useDashboardPrefs', () => ({
  useDashboardPrefs: () => ({ data: undefined, refetch: jest.fn() }),
  useSetDashboardPrefs: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/api/hooks/useReadingGoals', () => ({
  useSetReadingGoals: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/api/hooks/useDownloadCounts', () => ({
  useDownloadCounts: () => ({ data: undefined, isError: false }),
}));
jest.mock('@/api/hooks/useMe', () => ({
  useMe: () => ({ data: { id: 1, role: 'admin', email: null } }),
}));
jest.mock('@/api/hooks/useContinueReading', () => ({
  useContinueReading: () => ({ refetch: jest.fn(), data: { items: [] } }),
}));
jest.mock('@/api/hooks/useResetReadingProgress', () => ({
  useResetReadingProgress: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/features/system/offlineContent', () => {
  const actual = jest.requireActual('@/features/system/offlineContent');
  return { ...actual, useOfflineHomeItems: () => [] };
});
// The docked bar has its own tests.
jest.mock('@/features/search/DockedSearch', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { DockedSearch: () => <View testID="docked-search" /> };
});

import { AuthProvider } from '@/auth/AuthContext';
import { useProfile } from '@/state/profileStore';
import HomeDashboard from '@/screens/HomeDashboard';

const DASH = DashboardResponse.parse(fixtureDashboard);

/** Window resize as the OS does it on a fold: consumers re-render, the tree stays. */
async function resize(width: number, height: number) {
  mockWin.width = width;
  mockWin.height = height;
  await act(async () => {
    mockWinListeners.forEach((f) => f());
  });
}
const unfold = () => resize(832, 880);
const fold = () => resize(390, 844);

/** The tablet column is measured with onLayout; the host mock has no layout. */
async function layoutColumn(width: number) {
  await fireEvent(screen.getByTestId('screen-home-column'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width, height: 2000 } },
  });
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

const pairs = () => screen.queryAllByTestId(/^home-row-[a-z]+-[a-z]+$/);

beforeEach(() => {
  mockWin.width = 390;
  mockWin.height = 844;
  mockWinListeners.clear();
  mockDash.mockReset();
  mockDash.mockReturnValue({ data: DASH, refetch: jest.fn(), isLoading: false, isError: false });
  useProfile.setState({
    id: 1,
    username: 'alex@example.com',
    displayName: 'Alex',
    email: 'alex@example.com',
    avatarUrl: null,
    avatarLocalPath: null,
    fetchedAt: 1,
  });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});
afterEach(() => jest.restoreAllMocks());

describe('Home across a fold', () => {
  it('folded is the phone Home: Activity and avatar in the header, Customize home, no pairs', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    expect(screen.getByTestId('home-activity-button')).toBeTruthy();
    expect(screen.getByTestId('home-avatar-btn')).toBeTruthy();
    expect(screen.getByText('Customize home')).toBeTruthy();
    expect(pairs()).toHaveLength(0);
  });

  it('unfolded is the tablet dashboard: widgets pair at the column width, the shell owns Activity', async () => {
    await unfold();
    await renderHome();
    await layoutColumn(832);
    await waitFor(() => expect(pairs().length).toBeGreaterThan(0));
    expect(screen.queryByTestId('home-activity-button')).toBeNull();
    expect(screen.queryByTestId('home-avatar-btn')).toBeNull();
    expect(screen.getByTestId('home-customize')).toBeTruthy();
    expect(screen.getByTestId('home-greeting-name').props.children).toBe('Alex');
  });

  it('Android unfolded: the docked search bar leads the page (the cover screen has the search button)', async () => {
    await renderHome('android');
    expect(screen.getByTestId('home-search-bar')).toBeTruthy();
    expect(screen.queryByTestId('docked-search')).toBeNull();
    await unfold();
    expect(screen.getByTestId('docked-search')).toBeTruthy();
    expect(screen.queryByTestId('home-search-bar')).toBeNull();
    await fold();
    expect(screen.getByTestId('home-search-bar')).toBeTruthy();
  });

  it('keeps the period in both directions', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('home-period')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('home-period-month'));
    expect(mockDash).toHaveBeenLastCalledWith('month');
    await unfold();
    await layoutColumn(832);
    expect(mockDash).toHaveBeenLastCalledWith('month');
    expect(screen.getByTestId('home-period-month').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('home-period-year'));
    await fold();
    expect(mockDash).toHaveBeenLastCalledWith('year');
    expect(screen.getByTestId('home-period-year').props.accessibilityState.selected).toBe(true);
  });

  it('keeps an open Customize sheet and its unsaved draft across a fold', async () => {
    await renderHome();
    await waitFor(() => expect(screen.getByText('Customize home')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('home-customize'));
    await waitFor(() => expect(screen.getByTestId('home-customize-sheet')).toBeTruthy());
    expect(screen.getByTestId('customize-personal').props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByTestId('customize-personal'));
    expect(screen.getByTestId('customize-personal').props.accessibilityState.checked).toBe(false);

    await unfold();
    await waitFor(() => expect(screen.getByTestId('home-customize-sheet')).toBeTruthy());
    expect(screen.getByTestId('customize-personal').props.accessibilityState.checked).toBe(false);
    await fold();
    await waitFor(() => expect(screen.getByTestId('home-customize-sheet')).toBeTruthy());
    expect(screen.getByTestId('customize-personal').props.accessibilityState.checked).toBe(false);
  });

  it('restores the scroll fraction on the new layout', async () => {
    const scrollTo = jest.fn();
    jest
      .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo')
      .mockImplementation(scrollTo);
    await renderHome();
    const scrollView = screen.getByTestId('screen-home-scroll');
    await fireEvent(scrollView, 'layout', { nativeEvent: { layout: { height: 800 } } });
    await fireEvent(scrollView, 'contentSizeChange', 390, 3000);
    await fireEvent.scroll(scrollView, { nativeEvent: { contentOffset: { x: 0, y: 1100 } } });
    await unfold();
    const tablet = screen.getByTestId('screen-home-scroll');
    await fireEvent(tablet, 'layout', { nativeEvent: { layout: { height: 800 } } });
    await fireEvent(tablet, 'contentSizeChange', 832, 2000);
    // 1100 / 2200 = half of the (2000 - 800) range.
    expect(scrollTo).toHaveBeenCalledWith({ y: 600, animated: false });
  });
});
