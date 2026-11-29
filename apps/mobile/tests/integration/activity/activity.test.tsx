import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import Activity from '@/screens/Activity';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';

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

it('renders downloading rows from MSW fixtures', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Activity />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('queue-row-1')).toBeTruthy());
});

it('switches to history tab and shows imported rows', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Activity />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('queue-row-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-history'));
  await waitFor(() => expect(screen.getByTestId('history-row-5')).toBeTruthy());
});

it('switches to blocked tab and shows failed rows', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Activity />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('queue-row-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-blocked'));
  await waitFor(() => expect(screen.getByTestId('history-row-6')).toBeTruthy());
});

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: mockNavigate,
    getParent: () => undefined,
    addListener: () => () => undefined,
    setParams: jest.fn(),
  }),
  useFocusEffect: (cb: () => void) => cb(),
}));

it('shows the idle downloading state with a Discover button', async () => {
  server.use(http.get('https://srv/api/downloads', () => HttpResponse.json({ downloads: [] })));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Activity />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByText('No active downloads')).toBeTruthy());
  expect(screen.getByText('All quiet. Nothing downloading and nothing failed.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('activity-idle-discover'));
  expect(mockNavigate).toHaveBeenCalledWith('Discover', { screen: 'DiscoverHome' });
});
