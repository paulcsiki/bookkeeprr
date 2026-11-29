import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useConnectivity } from '@/state/connectivityStore';
import { visibleGroups, settingsItemOffline } from '@/features/settings/settings-nav';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return { ...actual, useNavigation: () => ({ navigate: mockNavigate }) };
});

// Admin so all groups render; useMe is a paused query offline but we feed it.
jest.mock('@/api/hooks', () => ({
  useMe: () => ({ data: { role: 'admin', username: 'paul' } }),
  useServerVersion: () => undefined,
  useUpdatesSettings: () => ({ data: undefined }),
}));
jest.mock('@/features/reader/lib/useOfflineDownloads', () => ({
  useOfflineDownloads: () => ({ items: [] }),
}));

jest.mock('@/responsive/useLayout', () => ({
  useLayout: () => ({ twoPane: false, isTablet: false }),
}));

jest.mock('@/auth/AuthContext', () => {
  const actual = jest.requireActual('@/auth/AuthContext');
  return {
    ...actual,
    useAuth: () => ({
      state: { status: 'authenticated', creds: { serverUrl: 'https://srv' } },
      signOut: jest.fn(),
    }),
  };
});

import { SettingsHomeContent } from '@/features/settings/SettingsHomeContent';

function setOffline() {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
}
function renderHome() {
  return render(
    <ThemeProvider>
      <SettingsHomeContent />
    </ThemeProvider>,
  );
}

// Count of admin-visible server-class items — each carries the "Needs connection" sub offline.
const serverCount = visibleGroups(true)
  .flatMap((g) => g.items)
  .filter((i) => i.status === 'native' && settingsItemOffline(i) === 'server').length;

beforeEach(() => {
  mockNavigate.mockClear();
});

it('offline: a server row is disabled with "Needs connection"; a local row is not', async () => {
  setOffline();
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('row-updates')).toBeTruthy());
  // Once per visible server item; local rows carry none.
  expect(screen.getAllByText('Needs connection').length).toBe(serverCount);
  expect(screen.getByTestId('row-updates').props.accessibilityState?.disabled).toBe(true);
  expect(screen.getByTestId('row-appearance').props.accessibilityState?.disabled).toBe(false);
  // The page explains why.
  expect(screen.getByTestId('offline-banner')).toBeTruthy();
});

it('offline: tapping a disabled server row does not navigate', async () => {
  setOffline();
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('row-updates')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('row-updates'));
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('offline: a local row (Appearance) navigates with no gating', async () => {
  setOffline();
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('row-appearance')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('row-appearance'));
  expect(mockNavigate).toHaveBeenCalledWith('Appearance');
});

it('online: no "Needs connection" copy anywhere (no regression)', async () => {
  await renderHome(); // default online
  await waitFor(() => expect(screen.getByTestId('row-updates')).toBeTruthy());
  expect(screen.queryByText('Needs connection')).toBeNull();
  expect(screen.queryByTestId('offline-banner')).toBeNull();
});
