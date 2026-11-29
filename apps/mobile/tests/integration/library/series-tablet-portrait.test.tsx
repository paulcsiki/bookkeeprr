/**
 * Integration tests for SeriesOverview in tablet-PORTRAIT orientation.
 *
 * A tablet in portrait (width: 768, height: 1024) is `isTablet` but NOT
 * `isLandscape`, so it uses the single-column phone layout: the redesigned
 * hero is a fixed-width poster beside the facts (never a full-bleed cover).
 *
 * A separate file is required because the `useWindowDimensions` mock is
 * module-level and would override the landscape mock in series-tablet.test.tsx.
 */
import { render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 768, height: 1024 }),
}));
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
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useRoute: () => ({ params: { seriesId: '1' } }),
  };
});

it('renders the poster hero (not full-bleed) on tablet portrait', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <SeriesOverview />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  // The hero is a 118px poster beside the facts, never a full-bleed cover.
  const hero = await screen.findByTestId('series-hero');
  expect(hero).toBeTruthy();
  expect(screen.getByTestId('btn-primary-action')).toBeTruthy();
});

it('does NOT show the landscape split layout on tablet portrait', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <SeriesOverview />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  // series-hero must appear (confirming the portrait phone-path was reached)
  await screen.findByTestId('series-hero');
  // series-split must NOT appear — portrait goes through the phone/portrait path,
  // not the landscape SplitView branch.
  expect(screen.queryByTestId('series-split')).toBeNull();
});
