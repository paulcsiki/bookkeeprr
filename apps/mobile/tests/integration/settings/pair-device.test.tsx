/**
 * "Sign in another device" screen. The QR it shows is a full-account sign-in
 * credential, so beyond rendering these tests pin down when a code is minted,
 * when the old one is revoked (`replaces`), that the timer stops off-screen,
 * and that the code never reaches a log.
 */
import { AppState, type AppStateStatus } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import * as QRCode from 'qrcode';
import { buildPairLink } from '@bookkeeprr/logic';
import { server } from '../../mocks/server';
import MobPairDevice, { SCANNED_TIMEOUT_MS } from '@/screens/settings/MobPairDevice';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { __resetSessionRefresh } from '@/auth/session-refresh';
import * as SecureStore from '@/lib/secure-storage';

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

// Spy on the QR encoder while keeping the real implementation.
jest.mock('qrcode', () => {
  const actual = jest.requireActual('qrcode');
  return { ...actual, create: jest.fn((...args: unknown[]) => actual.create(...args)) };
});

// A focus-aware useFocusEffect: the callback runs while "focused" and its
// cleanup runs on blur, like the real one. Tests flip focus with setFocused().
let mockFocused = true;
const mockFocusListeners = new Set<(v: boolean) => void>();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    ...actual,
    useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      const [focused, setFocused] = React.useState(mockFocused);
      React.useEffect(() => {
        mockFocusListeners.add(setFocused);
        return () => {
          mockFocusListeners.delete(setFocused);
        };
      }, []);
      React.useEffect(() => (focused ? cb() : undefined), [focused, cb]);
    },
  };
});

async function setFocused(v: boolean) {
  mockFocused = v;
  await act(async () => {
    mockFocusListeners.forEach((l) => l(v));
  });
}

/**
 * Advance fake time in 1 s steps, letting requests settle between steps (the
 * status poll's request would otherwise hit its client timeout inside one big
 * jump and mark the server unreachable).
 */
async function tick(ms: number) {
  for (let left = ms; left > 0; left -= 1000) {
    await act(async () => {
      jest.advanceTimersByTime(Math.min(1000, left));
    });
  }
}

const PAIR_URL = 'https://srv/api/mobile/pair-code';
let bodies: unknown[] = [];
let seq = 0;

function servePairCodes() {
  server.use(
    http.post(PAIR_URL, async ({ request }) => {
      bodies.push(await request.json().catch(() => null));
      seq += 1;
      return HttpResponse.json({
        code: `code-${seq}`,
        expires_at: new Date(Date.now() + 300_000).toISOString(),
      });
    }),
  );
}

async function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <MobPairDevice />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const createMock = QRCode.create as unknown as jest.Mock;

beforeEach(() => {
  bodies = [];
  seq = 0;
  mockFocused = true;
  createMock.mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  (tokenStore.clear as jest.Mock).mockClear();
  servePairCodes();
});

afterEach(() => {
  jest.useRealTimers();
});

it('mints on focus and renders a QR carrying buildPairLink(serverUrl, code)', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  expect(bodies).toEqual([{}]);
  const payloads = createMock.mock.calls.map((c) => c[0]);
  expect(payloads[payloads.length - 1]).toBe(buildPairLink('https://srv', 'code-1'));
  expect(createMock.mock.calls[0][1]).toEqual({ errorCorrectionLevel: 'M' });
});

it('shows the title, the instructions, the security notice and the server URL', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  expect(screen.getAllByText('Sign in another device').length).toBeGreaterThan(0);
  expect(
    screen.getByText('On the other device, open bookkeeprr and tap Scan QR code.'),
  ).toBeTruthy();
  expect(screen.getByTestId('pair-security-notice')).toBeTruthy();
  expect(
    screen.getByText(
      /Security notice.*Anyone who scans this code signs in as you with full account access\. Do not share this screen\./,
    ),
  ).toBeTruthy();
  expect(screen.getByTestId('pair-server-url').props.value).toBe('https://srv');
});

it('Regenerate POSTs replaces with the current code and shows the new one', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-pair-regenerate'));
  await waitFor(() => expect(bodies).toEqual([{}, { replaces: 'code-1' }]));
  await waitFor(() =>
    expect(createMock.mock.calls.map((c) => c[0])).toContain(
      buildPairLink('https://srv', 'code-2'),
    ),
  );
});

it('auto-refreshes once the refresh threshold is reached, replacing the old code', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  expect(bodies).toEqual([{}]);
  // 4 minutes in: still more than the threshold left, no refresh yet.
  await tick(239_000);
  expect(bodies).toEqual([{}]);
  await tick(2_000);
  await waitFor(() => expect(bodies).toEqual([{}, { replaces: 'code-1' }]));
});

it('stops ticking on blur and leaves no act() warnings after unmount', async () => {
  const errors = jest.spyOn(console, 'error');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  const view = await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  await setFocused(false);
  // Past the refresh threshold while blurred: nothing is minted.
  await act(async () => {
    jest.advanceTimersByTime(250_000);
  });
  expect(bodies).toEqual([{}]);
  await view.unmount();
  await act(async () => {
    jest.advanceTimersByTime(10_000);
  });
  expect(bodies).toEqual([{}]);
  expect(errors.mock.calls.filter((c) => String(c[0]).includes('act('))).toEqual([]);
  errors.mockRestore();
});

it('mints again when re-focused after the code expired', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  await setFocused(false);
  await act(async () => {
    jest.advanceTimersByTime(400_000);
  });
  expect(bodies).toEqual([{}]);
  await setFocused(true);
  // Leaving dropped (and revoked) code-1, so this is a fresh mint.
  await waitFor(() => expect(bodies).toEqual([{}, {}]));
  await waitFor(() =>
    expect(createMock.mock.calls.map((c) => c[0])).toContain(
      buildPairLink('https://srv', 'code-2'),
    ),
  );
});

it('a 403 toasts, does not sign out, and offers Try again', async () => {
  server.use(
    http.post(PAIR_URL, () => HttpResponse.json({ error: 'forbidden' }, { status: 403 }), {
      once: true,
    }),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());
  expect(screen.queryByTestId('pair-qr')).toBeNull();
  expect(tokenStore.clear).not.toHaveBeenCalled();
  expect(useToasts.getState().toasts.map((x) => x.tone)).toContain('err');
  // Recovery: Try again mints successfully.
  await fireEvent.press(screen.getByTestId('btn-pair-retry'));
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
});

// MR2-1: a mint whose 401 could not be renewed (refresh rate limited) says
// why and keeps the phone signed in.
it('a mint 401 the app could not renew says why, without signing out', async () => {
  __resetSessionRefresh();
  server.use(
    http.post(PAIR_URL, () => HttpResponse.json({ error: 'unauthorized' }, { status: 401 })),
    http.post('https://srv/api/mobile/auth/refresh', () =>
      HttpResponse.json({ message: 'Too many' }, { status: 429, headers: { 'Retry-After': '30' } }),
    ),
  );
  await renderScreen();
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain(
      'Could not create a sign-in code',
    ),
  );
  const t = useToasts
    .getState()
    .toasts.find((x) => x.message === 'Could not create a sign-in code');
  expect(t?.sub).toBe('Too many attempts. Try again in 30 seconds.');
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('offline: does not mint and shows the offline message', async () => {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
  expect(bodies).toEqual([]);
  expect(screen.queryByTestId('pair-qr')).toBeNull();
});

it('marks an invalid server URL and re-renders the QR for a valid edit', async () => {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('pair-server-url'), 'not a url');
  await waitFor(() => expect(screen.getByTestId('pair-server-url-error')).toBeTruthy());
  expect(screen.queryByTestId('pair-qr')).toBeNull();
  await fireEvent.changeText(screen.getByTestId('pair-server-url'), 'http://10.0.0.5:8080/');
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  expect(screen.queryByTestId('pair-server-url-error')).toBeNull();
  expect(createMock.mock.calls.map((c) => c[0])).toContain(
    buildPairLink('http://10.0.0.5:8080', 'code-1'),
  );
  // Editing the URL never mints.
  expect(bodies).toEqual([{}]);
});

// Server-URL writes only (the theme provider also writes to secure storage).
function urlWrites(): string[] {
  return (SecureStore.setItemAsync as jest.Mock).mock.calls
    .filter((c) => c[0] === 'bookkeeprr.pair-server-url.v1')
    .map((c) => c[1] as string);
}

it('persists the edited server URL on blur, not on every keystroke', async () => {
  const setItem = SecureStore.setItemAsync as jest.Mock;
  setItem.mockClear();
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-server-url')).toBeTruthy());
  const input = screen.getByTestId('pair-server-url');
  await fireEvent.changeText(input, 'http://10.0.0.5');
  await fireEvent.changeText(input, 'http://10.0.0.5:8080/');
  expect(urlWrites()).toEqual([]);
  await fireEvent(input, 'blur');
  expect(urlWrites()).toHaveLength(1);
  expect(JSON.parse(urlWrites()[0]!)).toEqual({
    for: 'https://srv',
    url: 'http://10.0.0.5:8080/',
  });
  // A second blur with no new edit writes nothing.
  await fireEvent(input, 'blur');
  expect(urlWrites()).toHaveLength(1);
});

it('does not persist an invalid URL on blur', async () => {
  const setItem = SecureStore.setItemAsync as jest.Mock;
  setItem.mockClear();
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-server-url')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('pair-server-url'), 'not a url');
  await fireEvent(screen.getByTestId('pair-server-url'), 'blur');
  expect(urlWrites()).toEqual([]);
});

it('persists a pending edit when the screen unmounts without a blur', async () => {
  const setItem = SecureStore.setItemAsync as jest.Mock;
  setItem.mockClear();
  const view = await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-server-url')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('pair-server-url'), 'http://10.0.0.5:8080/');
  await view.unmount();
  expect(urlWrites()).toHaveLength(1);
});

it('rapid focus/blur/focus mints only once while a mint is in flight', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  server.use(
    http.post(PAIR_URL, async ({ request }) => {
      bodies.push(await request.json().catch(() => null));
      await gate;
      seq += 1;
      return HttpResponse.json({
        code: `code-${seq}`,
        expires_at: new Date(Date.now() + 300_000).toISOString(),
      });
    }),
  );
  await renderScreen();
  await waitFor(() => expect(bodies.length).toBe(1));
  await setFocused(false);
  await setFocused(true);
  await setFocused(false);
  await setFocused(true);
  release();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  expect(bodies).toEqual([{}]);
});

it('never writes the code to the console', async () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
    jest.spyOn(console, m),
  );
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-pair-regenerate'));
  await waitFor(() => expect(bodies.length).toBe(2));
  for (const spy of spies) {
    const text = JSON.stringify(spy.mock.calls);
    expect(text).not.toContain('code-1');
    expect(text).not.toContain('code-2');
    spy.mockRestore();
  }
  const toastText = JSON.stringify(useToasts.getState().toasts);
  expect(toastText).not.toContain('code-');
});

// ---- Following the code (MP-15) ----------------------------------------

const STATUS_URL = 'https://srv/api/mobile/pair-code/status';
const REVOKE_URL = 'https://srv/api/mobile/pair-code/revoke';
const FAKE: Parameters<typeof jest.useFakeTimers>[0] = {
  doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
};

/** Serve status answers per code and record every status and revoke body. */
function serveStatus(answer: (code: string) => Record<string, unknown> | number) {
  const polled: string[] = [];
  const revoked: string[] = [];
  server.use(
    http.post(STATUS_URL, async ({ request }) => {
      const { code } = (await request.json()) as { code: string };
      polled.push(code);
      const a = answer(code);
      return typeof a === 'number'
        ? HttpResponse.json({ error: 'x' }, { status: a })
        : HttpResponse.json(a);
    }),
    http.post(REVOKE_URL, async ({ request }) => {
      revoked.push(((await request.json()) as { code: string }).code);
      return HttpResponse.json({ ok: true });
    }),
  );
  return { polled, revoked };
}

async function shownQr() {
  await waitFor(() => expect(screen.getByTestId('pair-qr')).toBeTruthy());
}

it('polls the status every 2 s while focused, and not after blur', async () => {
  jest.useFakeTimers(FAKE);
  const { polled } = serveStatus(() => ({ status: 'pending', device: null }));
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(polled).toEqual(['code-1']));
  await tick(2000);
  await waitFor(() => expect(polled).toEqual(['code-1', 'code-1']));
  await setFocused(false);
  await tick(10_000);
  expect(polled).toHaveLength(2);
});

it('scanned shows "Signing in <device>..." in place of the QR', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus(() => ({ status: 'scanned', device: 'iPad' }));
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-scanned')).toBeTruthy());
  expect(screen.getByText('Signing in iPad...')).toBeTruthy();
  expect(screen.queryByTestId('pair-qr')).toBeNull();
});

it('done names the device, stops auto-renew, and offers Sign in another device', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus((code) =>
    code === 'code-1' ? { status: 'done', device: 'Pixel 8' } : { status: 'pending' },
  );
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-done')).toBeTruthy());
  expect(screen.getByText('Signed in on Pixel 8')).toBeTruthy();
  // Past the renewal threshold: a used code is not renewed.
  await tick(300_000);
  expect(bodies).toEqual([{}]);
  await fireEvent.press(screen.getByTestId('btn-pair-another'));
  await waitFor(() => expect(bodies).toHaveLength(2));
  await shownQr();
}, 90_000);

it('a done code without a device name says "the other device"', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus(() => ({ status: 'done', device: null }));
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByText('Signed in on the other device')).toBeTruthy());
});

it.each([
  ['account_disabled', /This account is disabled, so the other device was not signed in/],
  ['must_change_password', /temporary password\. Change it in the web app/],
  ['error', /could not finish signing the other device in/],
])('failed (%s) shows the reason and New code', async (reason, copy) => {
  jest.useFakeTimers(FAKE);
  serveStatus(() => ({ status: 'failed', device: 'iPad', reason }));
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-failed')).toBeTruthy());
  expect(screen.getByTestId('pair-fail-reason')).toHaveTextContent(copy);
  await fireEvent.press(screen.getByTestId('btn-pair-new-code'));
  await waitFor(() => expect(bodies).toHaveLength(2));
});

it('expired early on the server shows Code expired and New code', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus(() => ({ status: 'expired', device: null }));
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-expired')).toBeTruthy());
  expect(screen.getByText('Code expired')).toBeTruthy();
  expect(screen.queryByTestId('pair-qr')).toBeNull();
});

it('an answer for a replaced code is ignored', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus((code) => (code === 'code-1' ? { status: 'expired' } : { status: 'pending' }));
  await renderScreen();
  await shownQr();
  // Regenerate before the first poll: code-1 is replaced by code-2.
  await fireEvent.press(screen.getByTestId('btn-pair-regenerate'));
  await waitFor(() => expect(bodies).toHaveLength(2));
  await tick(4000);
  expect(screen.queryByTestId('pair-status-expired')).toBeNull();
  await shownQr();
});

it('leaving while waiting revokes the code once; leaving after done does not', async () => {
  jest.useFakeTimers(FAKE);
  const first = serveStatus(() => ({ status: 'pending' }));
  await renderScreen();
  await shownQr();
  await setFocused(false);
  await waitFor(() => expect(first.revoked).toEqual(['code-1']));
  await setFocused(true);
  await waitFor(() => expect(bodies).toHaveLength(2));
  await shownQr();
  // Now the code is used: leaving revokes nothing more.
  server.use(http.post(STATUS_URL, () => HttpResponse.json({ status: 'done', device: 'iPad' })));
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-done')).toBeTruthy());
  await setFocused(false);
  await tick(100);
  expect(first.revoked).toEqual(['code-1']);
});

it('backgrounding the app while waiting revokes the code; foreground mints a fresh one', async () => {
  const listeners: Array<(s: AppStateStatus) => void> = [];
  // RN's jest preset makes addEventListener a jest.fn; swap it by hand so the
  // original comes back intact afterwards.
  const original = AppState.addEventListener;
  AppState.addEventListener = ((event: string, l: (s: AppStateStatus) => void) => {
    if (event === 'change') listeners.push(l);
    return { remove: () => undefined };
  }) as typeof AppState.addEventListener;
  const { revoked } = serveStatus(() => ({ status: 'pending' }));
  await renderScreen();
  await shownQr();
  await act(async () => listeners.forEach((l) => l('background')));
  await waitFor(() => expect(revoked).toEqual(['code-1']));
  expect(screen.queryByTestId('pair-qr')).toBeNull();
  await act(async () => listeners.forEach((l) => l('active')));
  await waitFor(() => expect(bodies).toEqual([{}, {}]));
  await shownQr();
  AppState.addEventListener = original;
});

it('a status 404 (older server) falls back to the countdown and stops polling', async () => {
  jest.useFakeTimers(FAKE);
  const { polled } = serveStatus(() => 404);
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(polled).toHaveLength(1));
  await tick(10_000);
  expect(polled).toHaveLength(1);
  expect(screen.getByTestId('pair-qr')).toBeTruthy();
  expect(screen.getByTestId('btn-pair-regenerate')).toBeTruthy();
});

it('a status 403 keeps the session and keeps waiting', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus(() => 403);
  await renderScreen();
  await shownQr();
  await tick(4000);
  expect(tokenStore.clear).not.toHaveBeenCalled();
  expect(screen.getByTestId('pair-qr')).toBeTruthy();
});

it('a status 401 signs out', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus(() => 401);
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
});

it('auto-renews at most 3 times, then the code runs out and reads expired', async () => {
  jest.useFakeTimers(FAKE);
  // An older server (no status route), so the renewals alone drive the screen.
  serveStatus(() => 404);
  await renderScreen();
  await shownQr();
  for (let i = 1; i <= 3; i++) {
    await tick(241_000);
    await waitFor(() => expect(bodies).toHaveLength(i + 1));
  }
  expect(bodies.slice(1)).toEqual([
    { replaces: 'code-1' },
    { replaces: 'code-2' },
    { replaces: 'code-3' },
  ]);
  // The fourth code is left to run out.
  await tick(241_000);
  expect(bodies).toHaveLength(4);
  await tick(60_000);
  await waitFor(() => expect(screen.getByTestId('pair-status-expired')).toBeTruthy());
  expect(bodies).toHaveLength(4);
  // New code starts over.
  await fireEvent.press(screen.getByTestId('btn-pair-new-code'));
  await waitFor(() => expect(bodies).toHaveLength(5));
  await shownQr();
}, 90_000);

// ---- Review fixes: late mints, stuck scans, connectivity flaps ----------

/** Hold the next mint until `release()` so a test can leave mid-flight. */
function gateNextMint() {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  server.use(
    http.post(
      PAIR_URL,
      async ({ request }) => {
        bodies.push(await request.json().catch(() => null));
        await gate;
        seq += 1;
        return HttpResponse.json({
          code: `code-${seq}`,
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        });
      },
      { once: true },
    ),
  );
  return () => release();
}

async function setOnline(v: boolean) {
  await act(async () => {
    useConnectivity.setState({ deviceOnline: v, serverReachable: v });
  });
}

it('a code minted after the user left is revoked at once and never shown', async () => {
  const { revoked } = serveStatus(() => ({ status: 'pending' }));
  const release = gateNextMint();
  await renderScreen();
  await waitFor(() => expect(bodies).toHaveLength(1));
  await setFocused(false);
  // Nothing was on screen yet, so leaving had nothing to revoke.
  expect(revoked).toEqual([]);
  release();
  await waitFor(() => expect(revoked).toEqual(['code-1']));
  expect(screen.queryByTestId('pair-qr')).toBeNull();
});

it('a code minted after the screen unmounted (Back) is still revoked', async () => {
  const { revoked } = serveStatus(() => ({ status: 'pending' }));
  const release = gateNextMint();
  const view = await renderScreen();
  await waitFor(() => expect(bodies).toHaveLength(1));
  // Back pops the screen: it unmounts with the mint still in flight.
  await view.unmount();
  expect(revoked).toEqual([]);
  release();
  await waitFor(() => expect(revoked).toEqual(['code-1']));
});

it('a code minted after the app went to the background is revoked at once', async () => {
  const listeners: Array<(s: AppStateStatus) => void> = [];
  const original = AppState.addEventListener;
  AppState.addEventListener = ((event: string, l: (s: AppStateStatus) => void) => {
    if (event === 'change') listeners.push(l);
    return { remove: () => undefined };
  }) as typeof AppState.addEventListener;
  try {
    const { revoked } = serveStatus(() => ({ status: 'pending' }));
    const release = gateNextMint();
    await renderScreen();
    await waitFor(() => expect(bodies).toHaveLength(1));
    await act(async () => listeners.forEach((l) => l('background')));
    release();
    await waitFor(() => expect(revoked).toEqual(['code-1']));
    expect(screen.queryByTestId('pair-qr')).toBeNull();
  } finally {
    AppState.addEventListener = original;
  }
});

it('a scanned code the server forgets reads expired with New code', async () => {
  jest.useFakeTimers(FAKE);
  let answer: Record<string, unknown> = { status: 'scanned', device: 'iPad' };
  serveStatus(() => answer);
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-scanned')).toBeTruthy());
  answer = { status: 'expired', device: null };
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-expired')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-pair-new-code'));
  await waitFor(() => expect(bodies).toHaveLength(2));
});

it('a scan that never finishes times out to expired', async () => {
  jest.useFakeTimers(FAKE);
  const { polled } = serveStatus(() => ({ status: 'scanned', device: 'iPad' }));
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-scanned')).toBeTruthy());
  await tick(SCANNED_TIMEOUT_MS - 4000);
  expect(screen.getByTestId('pair-status-scanned')).toBeTruthy();
  await tick(5000);
  await waitFor(() => expect(screen.getByTestId('pair-status-expired')).toBeTruthy());
  // Expired stops the polling.
  const n = polled.length;
  await tick(6000);
  expect(polled).toHaveLength(n);
  expect(bodies).toEqual([{}]);
});

it('going offline and back keeps a scanned code on screen and mints nothing', async () => {
  jest.useFakeTimers(FAKE);
  const { revoked } = serveStatus(() => ({ status: 'done', device: 'iPad' }));
  server.use(
    http.post(STATUS_URL, () => HttpResponse.json({ status: 'scanned', device: 'iPad' }), {
      once: true,
    }),
  );
  await renderScreen();
  await shownQr();
  await tick(2000);
  await waitFor(() => expect(screen.getByTestId('pair-status-scanned')).toBeTruthy());
  await setOnline(false);
  await tick(3000);
  await setOnline(true);
  await tick(2000);
  // The user still sees the sign-in finish.
  await waitFor(() => expect(screen.getByTestId('pair-status-done')).toBeTruthy());
  expect(bodies).toEqual([{}]);
  expect(revoked).toEqual([]);
}, 90_000);

it('a connectivity flap does not reset the auto-renew cap', async () => {
  jest.useFakeTimers(FAKE);
  serveStatus(() => 404);
  await renderScreen();
  await shownQr();
  await tick(241_000);
  await waitFor(() => expect(bodies).toHaveLength(2));
  await setOnline(false);
  await tick(2000);
  await setOnline(true);
  await tick(1000);
  // The code survived the flap: no fresh mint.
  expect(bodies).toHaveLength(2);
  await shownQr();
  for (let i = 3; i <= 4; i++) {
    await tick(241_000);
    await waitFor(() => expect(bodies).toHaveLength(i));
  }
  // Three renewals in this visit: the fourth code is left to run out.
  await tick(241_000);
  expect(bodies).toHaveLength(4);
}, 90_000);

it('opened offline, the screen mints once the connection returns', async () => {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
  expect(bodies).toEqual([]);
  await setOnline(true);
  await waitFor(() => expect(bodies).toEqual([{}]));
  await shownQr();
}, 90_000);
