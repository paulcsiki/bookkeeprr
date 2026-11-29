import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContainer } from '@react-navigation/native';
import { SettingsHomeContent } from '@/features/settings/SettingsHomeContent';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { server } from '@/../tests/mocks/server';
import { http, HttpResponse } from 'msw';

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
jest.mock('@/features/reader/lib/useOfflineDownloads', () => ({
  useOfflineDownloads: () => ({ items: [] }),
}));

function me(role: 'admin' | 'user') {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: role === 'admin' ? 1 : 2,
        username: role === 'admin' ? 'admin' : 'reader',
        email: null,
        displayName: null,
        role,
      }),
    ),
  );
}

async function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <NavigationContainer>
            <SettingsHomeContent />
          </NavigationContainer>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

it('hides admin-only rows and shows the member note for a standard user', async () => {
  me('user');
  await renderHome();
  await waitFor(() => expect(screen.getByText('MEMBER')).toBeTruthy());

  // What a member can open: personal pages and on-device pages.
  expect(screen.getByText('Appearance')).toBeTruthy();
  expect(screen.getByText('Devices')).toBeTruthy();
  expect(screen.getByText('API keys')).toBeTruthy();
  expect(screen.getByText('AI agents')).toBeTruthy();
  expect(screen.getByText('Notifications')).toBeTruthy();
  expect(screen.getByText('About')).toBeTruthy();
  expect(screen.getByText('Downloads', { selector: undefined } as never)).toBeTruthy();
  expect(screen.getByTestId('settings-member-note')).toBeTruthy();

  // Admin-only rows are absent, and so are the groups that would be empty.
  for (const label of [
    'Users',
    'Sign-in',
    'API access',
    'Audit log',
    'Logs',
    'Updates',
    'Storage',
    'Import from disk',
    'Library sync',
    'Indexers',
    'Download clients',
    'Release matching',
    'Metadata sources',
    'Server notifications',
    'Cloud Connection',
  ]) {
    expect(screen.queryByText(label)).toBeNull();
  }
  for (const g of ['Metadata', 'Alerts', 'Access', 'System']) {
    expect(screen.queryByTestId(`settings-group-${g}`)).toBeNull();
  }
  // Naming is readable by members on the server: a read-only page (MP-16).
  expect(screen.getByText('Naming')).toBeTruthy();
  expect(screen.getByTestId('settings-group-Library')).toBeTruthy();
});

it('renders every group with its rows for an admin', async () => {
  me('admin');
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('settings-group-Access')).toBeTruthy());
  for (const label of [
    'Users',
    'Sign-in',
    'API access',
    'Audit log',
    'Logs',
    'Updates',
    'Housekeeping',
    'Storage',
    'Naming',
    'Import from disk',
    'Library sync',
    'Indexers',
    'Download clients',
    'Release matching',
    'Automatic grabbing',
    'Metadata sources',
    'Server notifications',
  ]) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  expect(screen.queryByTestId('settings-member-note')).toBeNull();
});

it('Sign out asks first, then signs out', async () => {
  me('admin');
  await renderHome();
  await waitFor(() => expect(screen.getByTestId('btn-signout')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-signout'));
  expect(tokenStore.clear).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('btn-signout-confirm'));
  await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
});
