import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { AuthProvider } from '@/auth/AuthContext';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { MobSessions } from '@/screens/settings/MobSessions';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { __resetSessionRefresh } from '@/auth/session-refresh';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 'phone-token',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
      userId: 1,
    }),
    save: jest.fn(),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    ...actual,
    useNavigation: () => ({ goBack: jest.fn(), navigate: mockNavigate }),
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => cb(), [cb]);
    },
  };
});

const now = new Date().toISOString();
const SESSIONS = [
  {
    id: 'aaaaaaaaaaaa',
    createdAt: now,
    lastSeenAt: now,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
    ipAddress: '10.0.0.4',
    current: false,
  },
  {
    id: 'bbbbbbbbbbbb',
    createdAt: now,
    lastSeenAt: now,
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15',
    ipAddress: null,
    current: false,
  },
];

function sessions(list = SESSIONS) {
  server.use(
    http.get('https://srv/api/auth/sessions', () => HttpResponse.json({ sessions: list })),
  );
}

async function mount() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await act(async () => {
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <MobSessions />
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
  });
}

beforeEach(() => {
  mockNavigate.mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('lists browsers by name with their activity, and offers the QR sign-in', async () => {
  sessions();
  await mount();
  await waitFor(() => expect(screen.getByText('Firefox on Linux')).toBeTruthy());
  expect(screen.getByText('Safari on Mac')).toBeTruthy();
  expect(screen.getByText('10.0.0.4 · Active just now')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('row-mob-pair-device'));
  expect(mockNavigate).toHaveBeenCalledWith('MobPairDevice');
});

it('Sign out on a row revokes that session and says so', async () => {
  sessions();
  const revoked: string[] = [];
  server.use(
    http.delete('https://srv/api/auth/sessions/:id', ({ params }) => {
      revoked.push(String(params.id));
      return HttpResponse.json({ ok: true });
    }),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-revoke-aaaaaaaaaaaa')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-revoke-aaaaaaaaaaaa'));
  await waitFor(() => expect(revoked).toEqual(['aaaaaaaaaaaa']));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain(
      'Signed out Firefox on Linux',
    ),
  );
});

it('Sign out all browsers confirms, then revokes every browser', async () => {
  sessions();
  const revoked: string[] = [];
  server.use(
    http.delete('https://srv/api/auth/sessions/:id', ({ params }) => {
      revoked.push(String(params.id));
      return HttpResponse.json({ ok: true });
    }),
  );
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    const confirm = (buttons as AlertButton[]).find((b) => b.style === 'destructive');
    confirm?.onPress?.();
  });
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-signout-others')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-signout-others'));
  await waitFor(() => expect(revoked.sort()).toEqual(['aaaaaaaaaaaa', 'bbbbbbbbbbbb']));
  expect(alertSpy.mock.calls[0]?.[0]).toBe('Sign out all browsers?');
  alertSpy.mockRestore();
});

it('shows an empty note when no browser is signed in', async () => {
  sessions([]);
  await mount();
  await waitFor(() => expect(screen.getByTestId('sessions-empty')).toBeTruthy());
  expect(screen.queryByTestId('btn-signout-others')).toBeNull();
  // The danger card is always there.
  expect(screen.getByTestId('btn-signout-everywhere')).toBeTruthy();
});

it('shows a retry state when the list cannot load', async () => {
  server.use(
    http.get('https://srv/api/auth/sessions', () => HttpResponse.json({}, { status: 500 })),
  );
  await mount();
  await waitFor(() => expect(screen.getByTestId('sessions-error')).toBeTruthy());
  server.use(
    http.get('https://srv/api/auth/sessions', () => HttpResponse.json({ sessions: SESSIONS })),
  );
  await fireEvent.press(screen.getByTestId('sessions-retry'));
  await waitFor(() => expect(screen.getByText('Firefox on Linux')).toBeTruthy());
});

it('offline with nothing loaded shows the offline state and disables the danger action', async () => {
  sessions();
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  await mount();
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
  expect(screen.getByTestId('offline-banner')).toBeTruthy();
  expect(screen.getByTestId('btn-signout-everywhere').props.accessibilityState.disabled).toBe(true);
});

// MR2-1: a 401 the app could not renew (the refresh was rate limited) leaves
// the phone signed in: the failure says why instead of staying silent.
it('a sign-out that hit a refresh rate limit says why and keeps the phone signed in', async () => {
  __resetSessionRefresh();
  sessions();
  server.use(
    http.delete('https://srv/api/auth/sessions/:id', () =>
      HttpResponse.json({ error: 'unauthorized' }, { status: 401 }),
    ),
    http.post('https://srv/api/mobile/auth/refresh', () =>
      HttpResponse.json({ message: 'Too many' }, { status: 429, headers: { 'Retry-After': '30' } }),
    ),
  );
  useToasts.setState({ toasts: [] });
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-revoke-aaaaaaaaaaaa')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-revoke-aaaaaaaaaaaa'));
  });
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain(
      'Could not sign that browser out.',
    ),
  );
  const t = useToasts
    .getState()
    .toasts.find((x) => x.message === 'Could not sign that browser out.');
  expect(t?.sub).toBe('Too many attempts. Try again in 30 seconds.');
  expect(screen.getByTestId('btn-revoke-aaaaaaaaaaaa')).toBeTruthy();
});
