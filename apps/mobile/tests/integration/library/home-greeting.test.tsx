import { render, screen, waitFor, fireEvent, act } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useProfile } from '@/state/profileStore';
import { useConnectivity } from '@/state/connectivityStore';

// Mock the on-mount dashboard hooks so NO real request fires (SP1 reachability trap).
const mockDashRefetch = jest.fn();
jest.mock('@/api/hooks/useDashboard', () => ({
  useDashboard: () => ({ data: undefined, refetch: mockDashRefetch }),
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
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      getParent: () => ({ navigate: mockNavigate, dispatch: jest.fn() }),
    }),
    useFocusEffect: (cb: () => void) => cb(),
  };
});

import { AuthProvider } from '@/auth/AuthContext';
import HomeDashboard from '@/screens/HomeDashboard';

function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <HomeDashboard />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  // Render offline so the greeting must come from the CACHE (no network).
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

it('offline: greeting uses the cached profile name + renders an Avatar', async () => {
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
  expect(screen.getByTestId('home-greeting-name').props.children).toBe('Alex');
  expect(screen.getByText(/^Good (morning|afternoon|evening)|^Late night/)).toBeTruthy();
  expect(screen.getAllByTestId('avatar-initials').length).toBeGreaterThan(0);
});

it('offline: renders the cached avatar image when a local path is cached', async () => {
  // Store the avatar path in the RELATIVE format (relative to DocumentDir).
  // The blob-util mock sets DocumentDir to '/mock/Documents'.
  useProfile.setState({
    id: 7,
    username: 'paul',
    displayName: 'Alex Example',
    email: 'p@x.io',
    avatarUrl: null,
    avatarLocalPath: 'profile/avatar',
    fetchedAt: 1,
  });
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
  expect(JSON.stringify(screen.getAllByTestId('avatar-image')[0]!.props)).toContain(
    'file:///mock/Documents/profile/avatar',
  );
});

it('online: the avatar opens the account sheet; Profile and stats opens your profile', async () => {
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('home-avatar-btn')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('home-avatar-btn'));
  expect(screen.getByTestId('home-account-sheet')).toBeTruthy();
  // Your own email is shown to you.
  expect(screen.getByTestId('account-email').props.children).toBe('p@x.io');
  await fireEvent.press(screen.getByTestId('account-profile'));
  expect(mockNavigate).toHaveBeenCalledWith('UserProfile');
});

it('empty profile cache falls back to "reader"', async () => {
  useProfile.setState({
    id: null,
    username: null,
    displayName: null,
    email: null,
    avatarUrl: null,
    avatarLocalPath: null,
    fetchedAt: 0,
  });
  await renderHome();
  await waitFor(() =>
    expect(screen.getByTestId('home-greeting-name').props.children).toBe('reader'),
  );
});

it('shows the date eyebrow above the greeting', async () => {
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
  expect(
    screen.getByText(/^(Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, [A-Z][a-z]+ \d{1,2}$/),
  ).toBeTruthy();
});

it('leaves the foreground refresh to the query focus refetch (no duplicate requests)', async () => {
  const listeners: ((s: AppStateStatus) => void)[] = [];
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((type, cb) => {
    if (type === 'change') listeners.push(cb as (s: AppStateStatus) => void);
    return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
  });
  try {
    await renderHome();
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    mockDashRefetch.mockClear();
    await act(async () => {
      listeners.forEach((l) => l('active'));
      await Promise.resolve();
    });
    expect(mockDashRefetch).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
});
