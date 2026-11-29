import { render, screen, waitFor, fireEvent, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StyleSheet } from 'react-native';
import { TabBarInsetProvider } from '@/components/kit';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 1180, height: 820 }),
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
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack }),
    useRoute: () => ({ params: { seriesId: '1' } }),
  };
});

beforeEach(() => mockGoBack.mockClear());

it('renders split layout on tablet landscape', async () => {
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
  await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());
  expect(screen.getByTestId('series-split-left')).toBeTruthy();
  expect(screen.getByTestId('series-split-right')).toBeTruthy();
});

it('the identity and sections panes end clear of the audiobook mini player', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <TabBarInsetProvider value={{ overlay: 98 }}>
            <SeriesOverview />
          </TabBarInsetProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('series-identity-scroll')).toBeTruthy());
  const pad = (id: string) =>
    StyleSheet.flatten(screen.getByTestId(id).props.contentContainerStyle).paddingBottom;
  expect(pad('series-identity-scroll')).toBe(98 + 16);
  expect(pad('series-scroll')).toBeGreaterThanOrEqual(98 + 16);
});

it('has a back button in landscape that goes back to the library list', async () => {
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
  await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());
  const back = screen.getByTestId('back-button');
  expect(back).toBeTruthy();
  await fireEvent.press(back);
  expect(mockGoBack).toHaveBeenCalledTimes(1);
});

it('puts the hero in the left pane and the tabs in the right pane', async () => {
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
  const left = await screen.findByTestId('series-split-left');
  expect(within(left).getByTestId('series-hero')).toBeTruthy();
  const right = screen.getByTestId('series-split-right');
  expect(within(right).getByTestId('series-tabs')).toBeTruthy();
});

it('marks read / in-progress volumes in the volume list', async () => {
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
  // Fixtures mark volume 1 finished and volume 2 in-progress; the Volumes
  // tab badges them "Read" and "Reading". Series 1 is manga → "Read".
  await waitFor(() => expect(screen.getByTestId('btn-volumes')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-volumes'));
  await waitFor(() => expect(screen.getByTestId('vol-1')).toBeTruthy());
  expect(within(screen.getByTestId('vol-1')).getByText('Read')).toBeTruthy();
  expect(within(screen.getByTestId('vol-2')).getByText('Reading')).toBeTruthy();
});
