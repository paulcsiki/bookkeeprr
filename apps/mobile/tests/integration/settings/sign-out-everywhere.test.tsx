// "Sign out everywhere" from the phone: POST /api/auth/logout/all with this
// phone's Bearer token, behind a native confirmation. Success signs this
// phone out the explicit way (queued offline progress dropped) and lands on
// onboarding; a 403 shows an error and keeps the phone signed in.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Text, type AlertButton } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import * as SecureStore from '@/lib/secure-storage';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { MobSessions } from '@/screens/settings/MobSessions';
import { knownDeviceStore } from '@/auth/known-device-store';
import { noteSessionExpired } from '@/auth/sign-out-reason';
import { __resetSessionRefresh } from '@/auth/session-refresh';
import { enqueueProgress, loadQueue } from '@/features/reader/lib/offline-queue';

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

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    ...actual,
    useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => cb(), [cb]);
    },
  };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { tokenStore } = require('@/auth/token-store') as { tokenStore: { clear: jest.Mock } };

let vault: Record<string, string> = {};
let alertSpy: jest.SpyInstance;
/** Which button the next confirmation alert presses. */
let answer: 'confirm' | 'cancel' = 'confirm';

beforeEach(async () => {
  await AsyncStorage.clear();
  vault = {};
  (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => vault[k] ?? null);
  (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
    vault[k] = v;
  });
  tokenStore.clear.mockClear();
  answer = 'confirm';
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
    const list = (buttons ?? []) as AlertButton[];
    const pick =
      answer === 'confirm'
        ? list.find((b) => b.style === 'destructive')
        : list.find((b) => b.style === 'cancel');
    pick?.onPress?.();
  });
  server.use(
    http.get('https://srv/api/auth/sessions', () => HttpResponse.json({ sessions: [] })),
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 1, username: 'a', email: null, displayName: null, role: 'user' }),
    ),
  );
});

afterEach(() => alertSpy.mockRestore());

/** The app's sign-out, so a test can race it like a request that saw a 401. */
let appSignOut: (() => Promise<void>) | null = null;

function Status() {
  const { state, signOut } = useAuth();
  appSignOut = signOut;
  return <Text testID="auth-status">{state.status}</Text>;
}

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Status />
          <MobSessions />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() =>
    expect(screen.getByTestId('auth-status').props.children).toBe('authenticated'),
  );
}

const status = () => screen.getByTestId('auth-status').props.children as string;

const queued = {
  serverUrl: 'https://srv',
  userId: 1,
  readableKey: 'page:file:1',
  body: {
    position: 0.4,
    locator: { page: 4 },
    seriesId: 1,
    volumeId: 1,
    libraryFileId: 1,
    contentType: 'manga' as const,
  },
  at: Date.now() - 60_000,
};

it('confirms with the web copy, then signs out everywhere and lands signed out', async () => {
  const seen: { auth: string | null; device: string | null }[] = [];
  server.use(
    http.post('https://srv/api/auth/logout/all', ({ request }) => {
      seen.push({
        auth: request.headers.get('authorization'),
        device: request.headers.get('x-bookkeeprr-device'),
      });
      return HttpResponse.json({ ok: true, knownDeviceToken: 'kd-fresh' });
    }),
  );
  await knownDeviceStore.save('https://srv', 'kd-old');
  await mount();

  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  await waitFor(() => expect(status()).toBe('unauthenticated'));

  const [title, message] = alertSpy.mock.calls[0] as [string, string];
  expect(title).toBe('Sign out everywhere?');
  expect(message).toMatch(/This iPhone is signed out/);
  expect(message).toMatch(/other phones/);
  expect(message).toMatch(/browser/);
  expect(message).toMatch(/paired device/);
  expect(message).toMatch(/AI agent/);
  expect(message).toMatch(/Pairing codes not used yet stop working/);
  expect(message).toMatch(/calendar feed link is replaced/);

  expect(seen).toEqual([{ auth: 'Bearer phone-token', device: 'kd-old' }]);
  expect(tokenStore.clear).toHaveBeenCalled();
  // The phone stays a known device with the fresh token.
  expect(await knownDeviceStore.get('https://srv')).toBe('kd-fresh');
});

it('is an explicit sign-out: queued offline progress is dropped, even after a stray 401', async () => {
  server.use(
    http.post('https://srv/api/auth/logout/all', () => {
      // A request in flight saw its token die a moment before the reply.
      noteSessionExpired();
      return HttpResponse.json({ ok: true });
    }),
  );
  await enqueueProgress(queued);
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  await waitFor(() => expect(status()).toBe('unauthenticated'));
  await waitFor(async () => expect(await loadQueue()).toEqual([]));
});

it('drops queued progress even when a 401 elsewhere already signed out the expiry way', async () => {
  server.use(
    http.post('https://srv/api/auth/logout/all', async () => {
      // Another request saw its token die and signed out first, through the
      // expiry path (which keeps the queue), before this reply arrived.
      noteSessionExpired();
      await appSignOut?.();
      return HttpResponse.json({ ok: true });
    }),
  );
  await enqueueProgress(queued);
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  await waitFor(() => expect(status()).toBe('unauthenticated'));
  await waitFor(async () => expect(await loadQueue()).toEqual([]));
});

it('a 200 with no JSON body (a proxy page) still signs the phone out', async () => {
  server.use(
    http.post('https://srv/api/auth/logout/all', () => new HttpResponse('', { status: 200 })),
  );
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  await waitFor(() => expect(status()).toBe('unauthenticated'));
  expect(tokenStore.clear).toHaveBeenCalled();
});

it('a double confirm sends one request', async () => {
  let calls = 0;
  server.use(
    http.post('https://srv/api/auth/logout/all', () => {
      calls += 1;
      return HttpResponse.json({ ok: true });
    }),
  );
  alertSpy.mockImplementation((_title, _msg, buttons) => {
    const go = ((buttons ?? []) as AlertButton[]).find((b) => b.style === 'destructive');
    go?.onPress?.();
    go?.onPress?.();
  });
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  await waitFor(() => expect(status()).toBe('unauthenticated'));
  expect(calls).toBe(1);
});

it('a 403 shows an error and keeps the phone signed in', async () => {
  server.use(
    http.post('https://srv/api/auth/logout/all', () =>
      HttpResponse.json(
        { message: 'Signing out everywhere is only possible while signed in.' },
        { status: 403 },
      ),
    ),
  );
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  await waitFor(() =>
    expect(alertSpy).toHaveBeenCalledWith(
      'Could not sign out everywhere',
      'Signing out everywhere is only possible while signed in.',
    ),
  );
  expect(status()).toBe('authenticated');
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

// MR2-1: a renewal that failed for now (refresh rate limited) is not "already
// signed out": the alert says why and the phone stays signed in.
it('a 401 the app could not renew shows why and keeps the phone signed in', async () => {
  __resetSessionRefresh();
  server.use(
    http.post('https://srv/api/auth/logout/all', () =>
      HttpResponse.json({ error: 'unauthorized' }, { status: 401 }),
    ),
    http.post('https://srv/api/mobile/auth/refresh', () =>
      HttpResponse.json({ message: 'Too many' }, { status: 429, headers: { 'Retry-After': '30' } }),
    ),
  );
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  await waitFor(() =>
    expect(alertSpy).toHaveBeenCalledWith(
      'Could not sign out everywhere',
      'Too many attempts. Try again in 30 seconds.',
    ),
  );
  expect(status()).toBe('authenticated');
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('Cancel sends nothing', async () => {
  let calls = 0;
  server.use(
    http.post('https://srv/api/auth/logout/all', () => {
      calls += 1;
      return HttpResponse.json({ ok: true });
    }),
  );
  answer = 'cancel';
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-everywhere'));
  });
  expect(alertSpy).toHaveBeenCalledTimes(1);
  expect(calls).toBe(0);
  expect(status()).toBe('authenticated');
});

it('"Sign out all browsers" keeps its own, clearer confirmation', async () => {
  server.use(
    http.get('https://srv/api/auth/sessions', () =>
      HttpResponse.json({
        sessions: [
          {
            id: 'abc123def456',
            createdAt: new Date().toISOString(),
            lastSeenAt: new Date().toISOString(),
            userAgent: 'Firefox',
            ipAddress: null,
            current: false,
          },
        ],
      }),
    ),
  );
  answer = 'cancel';
  await mount();
  await waitFor(() => expect(screen.getByTestId('btn-signout-others')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-signout-others'));
  });
  const [title, message] = alertSpy.mock.calls[0] as [string, string];
  expect(title).toBe('Sign out all browsers?');
  expect(message).toMatch(/This iPhone stays signed in/);
});
