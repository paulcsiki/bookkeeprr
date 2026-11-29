import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Library from '@/screens/library/LibraryHome';
import { KitPlatformProvider } from '@/components/kit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';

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

function wrap(platform: 'ios' | 'android') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>
            <Library />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => useLibraryFilter.getState().reset());

// iOS has one global search screen (shell); the Library page has no search field.
it('iOS: no page-level search field', async () => {
  await wrap('ios');
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), { timeout: 15_000 });
  expect(screen.queryByTestId('library-search-bar')).toBeNull();
  expect(screen.queryByTestId('search-input')).toBeNull();
}, 25_000);

// Regression: an empty result must keep the field mounted (clearable) and show
// an inline "no matches" state with a clear action.
it('Android: the M3 search view keeps the field and shows "no matches"', async () => {
  await wrap('android');
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), { timeout: 15_000 });

  await fireEvent.press(screen.getByTestId('library-search-bar'));
  const input = await screen.findByTestId('search-input');
  await fireEvent.changeText(input, 'zzz-no-such-series');

  await waitFor(() => expect(screen.getByTestId('library-no-matches')).toBeTruthy(), {
    timeout: 15_000,
  });
  expect(screen.getByText('No titles match "zzz-no-such-series"')).toBeTruthy();
  expect(screen.getByTestId('search-input').props.value).toBe('zzz-no-such-series');

  await fireEvent.press(screen.getByTestId('library-clear-filters'));
  await waitFor(() => expect(screen.getByTestId('search-input').props.value).toBe(''));
}, 25_000);

it('Android: matching series show, the rest hide; back closes the search view', async () => {
  await wrap('android');
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), { timeout: 15_000 });

  await fireEvent.press(screen.getByTestId('library-search-bar'));
  await fireEvent.changeText(await screen.findByTestId('search-input'), 'vinland');

  await waitFor(() => expect(screen.queryByTestId('grid-card-2')).toBeNull(), { timeout: 15_000 });
  expect(screen.getByTestId('grid-card-1')).toBeTruthy();

  await fireEvent.press(screen.getByTestId('search-back'));
  expect(screen.getByTestId('library-search-bar')).toBeTruthy();
}, 25_000);
