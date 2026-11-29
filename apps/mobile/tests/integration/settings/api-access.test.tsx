import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ApiAccess from '@/screens/settings/ApiAccess';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useToasts } from '@/state/toastStore';
import { tokenStore } from '@/auth/token-store';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';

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
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      addListener: jest.fn(() => () => undefined),
    }),
  };
});

const KEY = 'bkk_7f3a9c21d84e4b6f9a01c5e2d7b38f40';
const ON = { enabled: true, key: KEY, createdAt: '2026-06-09T00:00:00Z' };
const OFF = { enabled: false, key: '', createdAt: null };

function setup(state: typeof ON | typeof OFF, role: 'admin' | 'user' = 'admin') {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role }),
    ),
    http.get('https://srv/api/settings/api-key', () => HttpResponse.json(state)),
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
          <ApiAccess />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const press = async (id: string) => {
  const el = await screen.findByTestId(id);
  await act(async () => {
    await fireEvent.press(el);
  });
};

beforeEach(() => {
  mockNavigate.mockClear();
  useToasts.setState({ toasts: [] });
});

it('with no key shows Off and generates one', async () => {
  setup(OFF);
  server.use(http.patch('https://srv/api/settings/api-key', () => HttpResponse.json(ON)));
  await renderScreen();
  await screen.findByText(
    'No key yet. Until you generate one, the API only accepts signed-in requests.',
  );
  expect(within(screen.getByTestId('apikey-status')).getByText('Off')).toBeTruthy();
  await press('apikey-generate');
  await waitFor(() =>
    expect(within(screen.getByTestId('apikey-status')).getByText('Active')).toBeTruthy(),
  );
  // A fresh key is shown so it can be copied straight away.
  expect(screen.getByText(KEY)).toBeTruthy();
});

it('shows non-admin message for standard user', async () => {
  setup(OFF, 'user');
  await renderScreen();
  expect(await screen.findByText('API access requires an administrator account.')).toBeTruthy();
  expect(screen.queryByTestId('apikey-generate')).toBeNull();
});

it('masks the key by default and shows or hides it on tap', async () => {
  setup(ON);
  await renderScreen();
  await screen.findByTestId('apikey-value');
  const masked = `bkk_${'•'.repeat(20)}${KEY.slice(-4)}`;
  expect(screen.getByText(masked)).toBeTruthy();
  expect(screen.queryByText(KEY)).toBeNull();
  await press('apikey-reveal');
  expect(screen.getByText(KEY)).toBeTruthy();
  await press('apikey-reveal');
  expect(screen.getByText(masked)).toBeTruthy();
});

it('Turn off asks in a sheet first, then PATCHes disable and shows Off', async () => {
  let calls = 0;
  let body: unknown = null;
  setup(ON);
  server.use(
    http.patch('https://srv/api/settings/api-key', async ({ request }) => {
      calls += 1;
      body = await request.json();
      return HttpResponse.json(OFF);
    }),
  );
  await renderScreen();
  await press('apikey-disable');
  expect(await screen.findByText('Turn off the API key?')).toBeTruthy();
  expect(calls).toBe(0);
  await press('apikey-disable-sheet-confirm');
  await waitFor(() => expect(calls).toBe(1));
  expect(body).toEqual({ action: 'disable' });
  await waitFor(() =>
    expect(within(screen.getByTestId('apikey-status')).getByText('Off')).toBeTruthy(),
  );
});

it('Regenerate asks in a sheet first, then PATCHes generate', async () => {
  let body: unknown = null;
  setup(ON);
  server.use(
    http.patch('https://srv/api/settings/api-key', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ ...ON, key: 'bkk_new' });
    }),
  );
  await renderScreen();
  await press('apikey-generate');
  expect(await screen.findByText('Regenerate the API key?')).toBeTruthy();
  expect(body).toBeNull();
  await press('apikey-regenerate-sheet-confirm');
  await waitFor(() => expect(body).toEqual({ action: 'generate' }));
});

it('Test shows the server note', async () => {
  setup(ON);
  server.use(
    http.post('https://srv/api/settings/api-key/test', () =>
      HttpResponse.json({ ok: true, note: 'auth disabled - any request would succeed' }),
    ),
  );
  await renderScreen();
  await press('apikey-test');
  const res = await screen.findByTestId('apikey-test-result');
  expect(within(res).getByText('Key is valid')).toBeTruthy();
  expect(within(res).getByText(/auth disabled - any request would succeed/)).toBeTruthy();
});

it('Test sends the key it tests, and a mismatch does not sign the phone out', async () => {
  (tokenStore.clear as jest.Mock).mockClear();
  setup(ON);
  let sent: string | null = null;
  server.use(
    http.post('https://srv/api/settings/api-key/test', ({ request }) => {
      sent = request.headers.get('x-api-key');
      return HttpResponse.json({ ok: false, error: 'key mismatch' }, { status: 401 });
    }),
  );
  await renderScreen();
  await press('apikey-test');
  await screen.findByTestId('apikey-test-result');
  expect(sent).toBe(KEY);
  // The 401 is the test's answer about the key, not an expired session.
  expect(tokenStore.clear).not.toHaveBeenCalled();
  expect(screen.getByTestId('apikey-card')).toBeTruthy();
});

it('Test shows the server error', async () => {
  setup(ON);
  server.use(
    http.post('https://srv/api/settings/api-key/test', () =>
      HttpResponse.json({ ok: false, error: 'key mismatch' }, { status: 401 }),
    ),
  );
  await renderScreen();
  await press('apikey-test');
  const res = await screen.findByTestId('apikey-test-result');
  expect(within(res).getByText('Key is invalid')).toBeTruthy();
  expect(within(res).getByText(/key mismatch/)).toBeTruthy();
});

it('shows a curl example for this server and links to your own keys', async () => {
  setup(ON);
  await renderScreen();
  const curl = await screen.findByTestId('apikey-curl');
  expect(within(curl).getByText(/https:\/\/srv\/api\/readarr\/v1\/system\/status/)).toBeTruthy();
  await press('row-personal-keys');
  expect(mockNavigate).toHaveBeenCalledWith('MyApiKeys');
});

it('a failed load offers a retry', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'admin',
        email: null,
        displayName: null,
        role: 'admin',
      }),
    ),
    http.get('https://srv/api/settings/api-key', () => HttpResponse.json({}, { status: 500 })),
  );
  await renderScreen();
  expect(await screen.findByTestId('apikey-error')).toBeTruthy();
  expect(screen.getByTestId('apikey-retry')).toBeTruthy();
});
