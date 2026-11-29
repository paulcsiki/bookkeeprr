import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import SeriesVolumes from '@/screens/library/SeriesVolumes';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';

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
let mockRouteSeriesId = '1';
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
    useRoute: () => ({ params: { seriesId: mockRouteSeriesId } }),
  };
});

function renderScreen(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>{node}</QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockRouteSeriesId = '1';
});

it('opens a paged volume in the reader by its libraryFileId from the volume sheet', async () => {
  // Series 1 (Vinland Saga, manga) has 22 owned volumes; vol 1 → libraryFileId 1000.
  mockRouteSeriesId = '1';
  await renderScreen(<SeriesVolumes />);
  await waitFor(() => expect(screen.getByTestId('vol-1')).toBeTruthy());

  // Tapping an owned tile opens its action sheet (Read / Mark / Download).
  await fireEvent.press(screen.getByTestId('vol-1'));
  await waitFor(() => expect(screen.getByTestId('volume-action-read')).toBeTruthy(), {
    timeout: 5000,
  });
  await fireEvent.press(screen.getByTestId('volume-action-read'));
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith(
      'Reader',
      expect.objectContaining({ fileId: '1000' }),
    ),
  );
});

it('opens an audiobook by volumeId from Listen (the audio player keys off the volume)', async () => {
  // Series 6 (Project Hail Mary, audio) is a single listenable item: no
  // Volumes tab, the hero's Listen opens the player.
  mockRouteSeriesId = '6';
  await renderScreen(<SeriesOverview />);
  await waitFor(() => expect(screen.getByTestId('btn-primary-action')).toBeTruthy());
  expect(screen.queryByTestId('btn-volumes')).toBeNull();

  await fireEvent.press(screen.getByTestId('btn-primary-action'));
  expect(mockNavigate).toHaveBeenCalledWith('Reader', expect.objectContaining({ volumeId: '1' }));
});

it('a missing volume opens Search releases for it instead of the reader (admin)', async () => {
  // Series 1 vol 23 (index 22) is beyond the 22 owned → no library file.
  mockRouteSeriesId = '1';
  await renderScreen(<SeriesVolumes />);
  await waitFor(() => expect(screen.getByTestId('vol-23')).toBeTruthy());
  await waitFor(() => expect(screen.getByTestId('btn-settings-tab')).toBeTruthy());

  await fireEvent.press(screen.getByTestId('vol-23'));
  await waitFor(() => expect(screen.getByTestId('releases-sheet')).toBeTruthy());
  expect(screen.getByText(/Looking for Vol\. 23/)).toBeTruthy();
  expect(mockNavigate).not.toHaveBeenCalled();
});
