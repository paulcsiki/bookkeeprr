import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Connected from '@/screens/onboarding/Connected';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import * as SecureStore from '@/lib/secure-storage';
import { useOnboarding } from '@/state/onboardingStore';

const mockReset = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return { ...actual, useNavigation: () => ({ reset: mockReset }) };
});

async function renderConnected(serverUrl: string) {
  // The secure-storage mock (tests/setup.ts) hands AuthProvider these creds.
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(
    JSON.stringify({
      serverUrl,
      token: 'tok-test',
      refreshToken: 'ref-test',
      expiresAt: '2099-01-01T00:00:00Z',
      certFingerprint: null,
    }),
  );
  // Connected resolves the real identity via useMe (react-query).
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <Connected />
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockReset.mockReset();
  useOnboarding.getState().reset();
});

afterEach(() => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(null);
});

it('shows "You\'re in" with the server and a Secure pill for https', async () => {
  useOnboarding.getState().setSignedIn('password', 'paul@example.com');
  await renderConnected('https://srv');
  expect(screen.getByTestId('screen-connected')).toBeTruthy();
  expect(screen.getByText("You're in")).toBeTruthy();
  expect(screen.getByText('Your library is ready on this iPhone.')).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('connected-secure')).toBeTruthy());
});

it('says the phone is linked after a QR sign-in and flags plain HTTP', async () => {
  useOnboarding.getState().setSignedIn('qr', null);
  await renderConnected('http://192.168.1.20:8787');
  expect(screen.getByText('This iPhone is now linked to your server.')).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('connected-insecure')).toBeTruthy());
});

it('opens the library, or Appearance from "Make it yours"', async () => {
  await renderConnected('https://srv');
  await fireEvent.press(screen.getByTestId('btn-go-library'));
  expect(JSON.stringify(mockReset.mock.calls[0])).toContain('LibraryHome');
  await fireEvent.press(screen.getByTestId('btn-make-it-yours'));
  expect(JSON.stringify(mockReset.mock.calls[1])).toContain('Appearance');
});
