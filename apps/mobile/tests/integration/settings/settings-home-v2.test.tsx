import { render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContainer } from '@react-navigation/native';
import Settings from '@/screens/settings/SettingsHome';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '@/../tests/mocks/server';
import { http, HttpResponse } from 'msw';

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
jest.mock('@/features/reader/lib/useOfflineDownloads', () => ({
  useOfflineDownloads: () => ({ items: [{ bytes: 2 * 1024 * 1024 }] }),
}));

it('renders grouped sections + profile card with admin rows', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'admin',
        email: null,
        displayName: null,
        role: 'admin',
      }),
    ),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <NavigationContainer>
            <Settings />
          </NavigationContainer>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('settings-group-Library')).toBeTruthy());
  for (const g of [
    'You',
    'On this phone',
    'Library',
    'Downloads',
    'Metadata',
    'Alerts',
    'Access',
    'System',
  ]) {
    expect(screen.getByTestId(`settings-group-${g}`)).toBeTruthy();
  }
  // Profile card: name falls back to the username, role badge, own email.
  expect(screen.getByTestId('settings-profile-card')).toBeTruthy();
  expect(screen.getByText('admin')).toBeTruthy();
  expect(screen.getByText('ADMIN')).toBeTruthy();
  for (const id of [
    'row-devices',
    'row-my-api-keys',
    'row-agents',
    'row-my-notifications',
    'row-appearance',
    'row-downloads',
    'row-version',
    'row-storage',
    'row-naming',
    'row-library-scan',
    'row-library-sync',
    'row-indexers',
    'row-qbittorrent',
    'row-matcher',
    'row-auto-grab',
    'row-metadata',
    'row-integrations',
    'row-users',
    'row-auth',
    'row-api',
    'row-updates',
    'row-housekeeping',
    'row-audit',
    'row-logs',
  ]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  // Local rows carry their values: on-device downloads size and the app version.
  expect(screen.getByText('2.0 MB')).toBeTruthy();
  expect(screen.getByText('1.2.0')).toBeTruthy();
  expect(screen.queryByTestId('settings-member-note')).toBeNull();
  // Cloud Connection is gated off until the cloud service ships
  // (CLOUD_FEATURES_ENABLED=false), so its row must NOT render.
  expect(screen.queryByTestId('row-cloud')).toBeNull();
  expect(screen.getByTestId('settings-footer')).toBeTruthy();
});
