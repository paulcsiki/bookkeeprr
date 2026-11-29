/**
 * Version gate: a server whose min_supported is newer than the app blocks the
 * app. "Switch server" signs out, which must lift the block so onboarding (the
 * gate's children) renders again, instead of leaving the user stuck.
 */
import { Linking, Text } from 'react-native';
import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { VersionGate } from '@/features/updates/VersionGate';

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
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockFetchVersion = jest.fn();
jest.mock('@/api/anon-client', () => {
  const actual = jest.requireActual('@/api/anon-client');
  return { ...actual, fetchVersion: (...a: unknown[]) => mockFetchVersion(...a) };
});

function renderGate() {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <VersionGate>
          <Text testID="app-root">app</Text>
        </VersionGate>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockFetchVersion.mockReset();
  mockFetchVersion.mockResolvedValue({ current: '99.0.0', min_supported: '99.0.0' });
});

it('blocked: shows the required version and says the app is too old', async () => {
  await renderGate();
  await waitFor(() => expect(screen.getByTestId('btn-version-switch-server')).toBeTruthy());
  expect(screen.getByTestId('version-gate-min-supported')).toHaveTextContent('99.0.0');
  expect(screen.getByText('App too old')).toBeTruthy();
  expect(screen.queryByText('(too new)')).toBeNull();
});

it('Switch server lifts the block so onboarding renders', async () => {
  await renderGate();
  await waitFor(() => expect(screen.getByTestId('btn-version-switch-server')).toBeTruthy());
  expect(screen.queryByTestId('app-root')).toBeNull();
  await fireEvent.press(screen.getByTestId('btn-version-switch-server'));
  await waitFor(() => expect(screen.getByTestId('app-root')).toBeTruthy());
  expect(screen.queryByTestId('btn-version-switch-server')).toBeNull();
});

it('compatible server: no block', async () => {
  mockFetchVersion.mockResolvedValue({ current: '1.0.0', min_supported: '0.0.1' });
  await renderGate();
  await waitFor(() => expect(mockFetchVersion).toHaveBeenCalled());
  expect(screen.getByTestId('app-root')).toBeTruthy();
});

// MP-6: the block names the store and opens it (the server's link, else the
// one this build knows), never a GitHub page.
it('blocked: names the store and opens the server store link', async () => {
  mockFetchVersion.mockResolvedValue({
    current: '99.0.0',
    min_supported: '99.0.0',
    app_store_url: 'https://apps.apple.com/app/srv',
    play_store_url: 'https://play.google.com/store/apps/details?id=srv',
  });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await renderGate();
  await waitFor(() => expect(screen.getByTestId('btn-version-open-store')).toBeTruthy());
  expect(screen.queryByText(/GitHub/)).toBeNull();
  expect(screen.getByText(/Update the app from (the App Store|Google Play)/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-version-open-store'));
  expect(open).toHaveBeenCalledWith(
    expect.stringMatching(
      /^https:\/\/(apps\.apple\.com\/app\/srv|play\.google\.com\/store\/apps\/details\?id=srv)$/,
    ),
  );
  open.mockRestore();
});
