import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SeriesVolumes from '@/screens/library/SeriesVolumes';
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
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
    useRoute: () => ({ params: { seriesId: '1' } }),
  };
});

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <SeriesVolumes />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockGoBack.mockClear();
});

it('opens on the Volumes tab inside the landscape split', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());
  expect(screen.getByTestId('series-split-left')).toBeTruthy();
  // The right pane holds the tabs, opened on Volumes.
  expect(screen.getByTestId('screen-series-volumes')).toBeTruthy();
});

it('has a back button in landscape that goes back', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());

  await fireEvent.press(screen.getByTestId('back-button'));
  expect(mockGoBack).toHaveBeenCalledTimes(1);
});

it('keeps tap-to-read on the right-pane volume tiles', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('vol-1')).toBeTruthy());

  // Series 1 (Vinland Saga, manga) vol 1 → libraryFileId 1000.
  await fireEvent.press(screen.getByTestId('vol-1'));
  await waitFor(() => expect(screen.getByTestId('ctx-read')).toBeTruthy(), {
    timeout: 5000,
  });
  await fireEvent.press(screen.getByTestId('ctx-read'));
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith(
      'Reader',
      expect.objectContaining({ fileId: '1000' }),
    ),
  );
});
