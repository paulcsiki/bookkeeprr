/**
 * Library entry points into Convert to collection: the iOS series actions
 * sheet for a standalone ebook / audiobook, and the Android selection bar when
 * every selected title is a standalone title of one collection type.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import Library from '@/screens/library/LibraryHome';
import { KitPlatformProvider } from '@/components/kit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { server } from '../../mocks/server';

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
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn(), setParams: jest.fn() }),
    useRoute: () => ({ params: undefined }),
    useFocusEffect: () => {},
  };
});

const BASE = 'https://srv';
const row = (id: number, title: string, contentType: string) => ({
  id,
  title,
  contentType,
  coverUrl: null,
  monitored: true,
  volumes: 1,
  downloaded: 1,
  groupId: null,
  groupPath: '',
});
const rows = [row(1, 'Mistborn', 'ebook'), row(2, 'Elantris', 'ebook'), row(3, 'Berserk', 'manga')];

beforeEach(() => {
  mockNavigate.mockClear();
  useLibraryFilter.getState().reset();
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: [] })),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows, total: rows.length, page: 1, limit: 50 }),
    ),
  );
});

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

async function ready() {
  await waitFor(() => expect(screen.getByTestId('grid-card-1')).toBeTruthy(), { timeout: 15_000 });
  // Admin actions wait for the role.
  await waitFor(() => expect(screen.getByTestId('library-more')).toBeTruthy());
}

it('iOS: a standalone ebook offers Convert to collection', async () => {
  await wrap('ios');
  await ready();
  await fireEvent(screen.getByTestId('grid-card-1'), 'longPress');
  await fireEvent.press(await screen.findByTestId('series-action-convert'));
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith('CollectionMatch', {
      mode: 'convert',
      contentType: 'ebook',
      seriesIds: [1],
    }),
  );
}, 30_000);

it('iOS: manga never offers it', async () => {
  await wrap('ios');
  await ready();
  await fireEvent(screen.getByTestId('grid-card-3'), 'longPress');
  await screen.findByTestId('series-action-open');
  expect(screen.queryByTestId('series-action-convert')).toBeNull();
}, 30_000);

it('Android: the selection bar converts standalone titles of one type', async () => {
  await wrap('android');
  await ready();
  await fireEvent(screen.getByTestId('grid-card-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('selection-bar')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('grid-card-2'));
  expect(screen.getByTestId('selection-convert')).toBeTruthy();
  // A manga in the selection rules it out.
  await fireEvent.press(screen.getByTestId('grid-card-3'));
  expect(screen.queryByTestId('selection-convert')).toBeNull();
  await fireEvent.press(screen.getByTestId('grid-card-3'));
  await fireEvent.press(screen.getByTestId('selection-convert'));
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith('CollectionMatch', {
      mode: 'convert',
      contentType: 'ebook',
      seriesIds: [1, 2],
    }),
  );
  expect(screen.queryByTestId('selection-bar')).toBeNull();
}, 30_000);
