import type { ReactElement } from 'react';
import { act, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/auth/AuthContext';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { wireOnlineManager } from '@/state/onlineManagerBridge';

/** Phone-token credentials the settings tests mock `@/auth/token-store` with. */
export const MOCK_CREDS = {
  serverUrl: 'https://srv',
  token: 'phone-token',
  refreshToken: 'r',
  expiresAt: '2999-01-01T00:00:00Z',
  certFingerprint: null,
  userId: 1,
};

let unwireOnline: (() => void) | undefined;
afterEach(() => {
  unwireOnline?.();
  unwireOnline = undefined;
});

/**
 * Mount a settings screen inside the real auth, theme and query providers.
 *
 * Wires TanStack Query's `onlineManager` to the connectivity store exactly as
 * the app does, seeded from the store at mount time. Without it an "offline"
 * test never pauses its queries: the mocked request resolves and the screen
 * swaps the offline state for data, so the assertion only passes if it runs
 * before the response lands (fast locally, lost under CI load).
 */
export async function mountSettingsScreen(ui: ReactElement): Promise<QueryClient> {
  unwireOnline?.();
  unwireOnline = wireOnlineManager();
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await act(async () => {
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
  });
  return qc;
}
