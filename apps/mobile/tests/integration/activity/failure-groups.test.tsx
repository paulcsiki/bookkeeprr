import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import Activity from '@/screens/Activity';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';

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
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: jest.fn(),
    getParent: () => undefined,
    addListener: () => () => undefined,
    setParams: jest.fn(),
  }),
  useFocusEffect: (cb: () => void) => cb(),
}));

const DISMISS_KEY = 'bookkeeprr.activity.failBannerDismissed';

function failed(id: number, errorKind: string | null | undefined, error: string, hash?: string) {
  return {
    id,
    qbtHash: hash ?? `hash-${id}`,
    status: 'failed',
    addedAt: `2026-06-10T00:00:0${id}Z`,
    completedAt: null,
    importedAt: null,
    error,
    ...(errorKind === undefined ? {} : { errorKind }),
    release: null,
    series: { id: 3, title: `Series ${id}` },
  };
}

// 2 stalled (one via errorKind, one old-server fallback on the raw error),
// 1 health rejected, 1 missing.
const FAILED = [
  failed(11, 'stalled', 'stalled-60m'),
  failed(12, undefined, 'stalled-1440m', '12:34'),
  failed(13, 'health_rejected', 'health check: empty file'),
  failed(14, 'missing', 'not found in client'),
];

function serve(downloads: unknown[]) {
  server.use(http.get('https://srv/api/downloads', () => HttpResponse.json({ downloads })));
}
async function renderBlocked() {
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
  await waitFor(() => expect(screen.getByTestId('tab-blocked')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-blocked'));
}

beforeEach(async () => {
  await AsyncStorage.clear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  (tokenStore.clear as jest.Mock).mockClear();
  serve(FAILED);
});

it('groups in fixed order with counts, falling back to failureKind(error)', async () => {
  await renderBlocked();
  await waitFor(() => expect(screen.getAllByTestId('failure-group-label').length).toBe(3));
  const labels = screen.getAllByTestId('failure-group-label').map((n) => n.props.children);
  expect(labels).toEqual(['Stalled', 'Failed the file check', 'Disappeared from the client']);
  const counts = screen.getAllByTestId('failure-group-count').map((n) => n.props.children);
  expect(counts.map(String)).toEqual(['2', '1', '1']);
});

it('shows the banner summary copy', async () => {
  await renderBlocked();
  await waitFor(() =>
    expect(screen.getByText('4 downloads need attention.', { exact: false })).toBeTruthy(),
  );
  // A re-search only blocks a release that failed the file check, so the
  // banner must not promise it blocks every bad release.
  await waitFor(() => expect(screen.getByText(/Search again to find a release\./)).toBeTruthy());
  expect(screen.queryByText(/blocks the bad release/)).toBeNull();
});

it('dismissal persists the count and reappears when the count changes', async () => {
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('failure-banner-dismiss')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('failure-banner-dismiss'));
  await waitFor(() => expect(screen.queryByTestId('failure-banner')).toBeNull());
  expect(await AsyncStorage.getItem(DISMISS_KEY)).toBe('4');
});

it('a stored count equal to the failed count hides the banner; a different one shows it', async () => {
  await AsyncStorage.setItem(DISMISS_KEY, '4');
  await renderBlocked();
  await waitFor(() => expect(screen.getAllByTestId('failure-group-label').length).toBe(3));
  expect(screen.queryByTestId('failure-banner')).toBeNull();
});

it('a stale stored count (different) still shows the banner', async () => {
  await AsyncStorage.setItem(DISMISS_KEY, '3');
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('failure-banner')).toBeTruthy());
});

it('a throwing AsyncStorage still renders the banner', async () => {
  const get = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('boom'));
  const set = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('boom'));
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('failure-banner')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('failure-banner-dismiss'));
  await waitFor(() => expect(screen.queryByTestId('failure-banner')).toBeNull());
  get.mockRestore();
  set.mockRestore();
});

it('Search again POSTs the encoded Suwayomi ref', async () => {
  let path = '';
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', ({ request }) => {
      path = new URL(request.url).pathname;
      return HttpResponse.json({ queued: true, rejected: false });
    }),
  );
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('blocked-retry-12')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('blocked-retry-12'));
  await waitFor(() => expect(path).toBe('/api/downloads/12%3A34/retry'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain(
      'Re-search queued for Series 12',
    ),
  );
});

it('409 shows Already retried', async () => {
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () =>
      HttpResponse.json({}, { status: 409 }),
    ),
  );
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('blocked-retry-11')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('blocked-retry-11'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Already retried'),
  );
});

it('403 shows the permission toast and does not sign out', async () => {
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () =>
      HttpResponse.json({}, { status: 403 }),
    ),
  );
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('blocked-retry-11')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('blocked-retry-11'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain(
      "You don't have permission to retry downloads",
    ),
  );
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('offline: no request, offline toast', async () => {
  const hit = jest.fn();
  server.use(
    http.post('https://srv/api/downloads/:hash/retry', () => {
      hit();
      return HttpResponse.json({ queued: true, rejected: false });
    }),
  );
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('blocked-retry-11')).toBeTruthy());
  await act(async () => {
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  });
  await fireEvent.press(screen.getByTestId('blocked-retry-11'));
  expect(hit).not.toHaveBeenCalled();
  expect(useToasts.getState().toasts.at(-1)?.message).toBe('Unavailable offline');
});

it('group header Retry all posts the kind', async () => {
  let body: unknown;
  server.use(
    http.post('https://srv/api/downloads/retry-failed', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ retried: 2, searches: 2 });
    }),
  );
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('failure-group-retry-stalled')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('failure-group-retry-stalled'));
  await waitFor(() => expect(body).toEqual({ kind: 'stalled' }));
});

it('top Retry all failed button posts an empty body', async () => {
  let body: unknown;
  server.use(
    http.post('https://srv/api/downloads/retry-failed', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ retried: 4, searches: 4 });
    }),
  );
  await renderBlocked();
  await waitFor(() => expect(screen.getByTestId('btn-retry-all-failed')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-retry-all-failed'));
  await waitFor(() => expect(body).toEqual({}));
});
