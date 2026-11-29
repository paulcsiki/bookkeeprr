/**
 * EPUB can't be saved offline yet. Starting "Download" on an EPUB series must
 * tell the user so, not toast "Downloading for offline" for a download that
 * the store drops at once (which left the user thinking the book was offline).
 */
import { render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useToasts } from '@/state/toastStore';
import { fixtureDetail } from '../../mocks/fixtures';
import { server } from '../../mocks/server';

const BASE = 'https://srv';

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

const mockDownloadReadable = jest.fn();
jest.mock('@/state/readerDownloadsStore', () => {
  const actual = jest.requireActual('@/state/readerDownloadsStore');
  return { ...actual, downloadReadable: (...a: unknown[]) => mockDownloadReadable(...a) };
});

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useRoute: () => ({ params: { seriesId: '3' } }),
  };
});

function withFormat(format: string) {
  server.use(
    http.get(`${BASE}/api/series/3`, () =>
      HttpResponse.json({
        ...fixtureDetail(3),
        files: { count: 18, sizeBytes: 1000, format },
      }),
    ),
  );
}

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <SeriesOverview />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function pickFirstDownloadChoice() {
  await waitFor(() => expect(screen.getByTestId('btn-download-phone')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-download-phone'));
  await waitFor(() => expect(screen.getByTestId('download-choice-0')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('download-choice-0'));
}

const messages = () => useToasts.getState().toasts.map((t) => t.message);

beforeEach(() => {
  mockDownloadReadable.mockReset();
  useToasts.setState({ toasts: [] });
});

it('EPUB-only series: downloads like any other format', async () => {
  withFormat('EPUB');
  mockDownloadReadable.mockResolvedValue({ ok: true });
  await renderScreen();
  await pickFirstDownloadChoice();
  await waitFor(() => expect(mockDownloadReadable).toHaveBeenCalled());
  expect(messages().some((m) => m.startsWith('Downloading'))).toBe(true);
  expect(useToasts.getState().toasts.filter((t) => t.tone === 'err')).toHaveLength(0);
});

it('an older server without the EPUB entries route: says to update it', async () => {
  withFormat('EPUB / PDF');
  mockDownloadReadable.mockResolvedValue({ ok: false, reason: 'epub-server-outdated' });
  await renderScreen();
  await pickFirstDownloadChoice();
  await waitFor(() => expect(mockDownloadReadable).toHaveBeenCalled());
  await waitFor(() =>
    expect(
      useToasts
        .getState()
        .toasts.some((t) => t.tone === 'err' && /Update the server/.test(t.sub ?? '')),
    ).toBe(true),
  );
  const errs = useToasts.getState().toasts.filter((t) => t.tone === 'err');
  expect(errs).toHaveLength(1);
});

it('PDF series: downloads as before, no error toast', async () => {
  withFormat('PDF');
  mockDownloadReadable.mockResolvedValue({ ok: true });
  await renderScreen();
  await pickFirstDownloadChoice();
  await waitFor(() => expect(mockDownloadReadable).toHaveBeenCalled());
  expect(messages().some((m) => m.startsWith('Downloading'))).toBe(true);
  expect(messages()).not.toContain("EPUB books can't be saved offline yet");
});
