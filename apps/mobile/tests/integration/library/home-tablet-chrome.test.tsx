import { render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { useProfile } from '@/state/profileStore';
import { useConnectivity } from '@/state/connectivityStore';

// The tablet shell owns the Activity button and the avatar; Home must not
// render its own copies there (and keeps them on phones).
const mockWin = { width: 402, height: 874 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
jest.mock('@/api/hooks/useDashboard', () => ({
  useDashboard: () => ({ data: undefined, refetch: jest.fn() }),
}));
jest.mock('@/api/hooks/useDashboardPrefs', () => ({
  useDashboardPrefs: () => ({ data: undefined, refetch: jest.fn() }),
  useSetDashboardPrefs: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/api/hooks/useContinueReading', () => ({
  useContinueReading: () => ({ data: undefined, refetch: jest.fn() }),
}));
jest.mock('@/api/hooks/useResetReadingProgress', () => ({
  useResetReadingProgress: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: jest.fn() }),
    }),
    useFocusEffect: (cb: () => void) => cb(),
  };
});

import { AuthProvider } from '@/auth/AuthContext';
import HomeDashboard from '@/screens/HomeDashboard';

function renderHome(platform: KitPlatform) {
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
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  useProfile.setState({
    id: 7,
    username: 'paul',
    displayName: 'Alex Example',
    email: 'p@x.io',
    avatarUrl: null,
    avatarLocalPath: null,
    fetchedAt: 1,
  });
});

describe('Home header chrome', () => {
  it('phone: Activity and the avatar sit in the Home header', async () => {
    mockWin.width = 402;
    mockWin.height = 874;
    await renderHome('ios');
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    expect(screen.getByTestId('home-activity-button')).toBeTruthy();
    expect(screen.getByTestId('home-avatar-btn')).toBeTruthy();
  });

  it('iPad: the shell owns them, Home renders neither', async () => {
    mockWin.width = 1180;
    mockWin.height = 820;
    await renderHome('ios');
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    expect(screen.queryByTestId('home-activity-button')).toBeNull();
    expect(screen.queryByTestId('home-avatar-btn')).toBeNull();
  });

  it('Android tablet: the docked search bar leads the page, no Activity button or avatar', async () => {
    mockWin.width = 1180;
    mockWin.height = 820;
    await renderHome('android');
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    expect(screen.getByTestId('docked-search')).toBeTruthy();
    expect(screen.queryByTestId('home-search-bar')).toBeNull();
    expect(screen.queryByTestId('home-activity-button')).toBeNull();
    expect(screen.queryByTestId('home-avatar-btn')).toBeNull();
  });

  it('iPad: no page-level search (Search is a tab) and a one-line greeting', async () => {
    mockWin.width = 1180;
    mockWin.height = 820;
    await renderHome('ios');
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    expect(screen.queryByTestId('docked-search')).toBeNull();
    expect(screen.queryByTestId('home-search-bar')).toBeNull();
    expect(screen.getByTestId('home-greeting-name').props.children).toBe('Alex');
    expect(screen.getByTestId('home-customize')).toBeTruthy();
  });
});
