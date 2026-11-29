import { AppState, Platform } from 'react-native';
import { http, HttpResponse } from 'msw';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PushService, registerRotatedToken } from '@/push/PushService';
import { pushSettings } from '@/lib/pushSettings';
import { server } from '../../mocks/server';
import {
  __emitTokenRefresh,
  __resetFirebaseMessaging,
  __setPermissionStatus,
  __setToken,
} from '../../mocks/firebase-messaging';
import { setLiveCreds } from '@/auth/live-session';
import { startPushLifecycle } from '@/push/pushLifecycle';
import { useConnectivity } from '@/state/connectivityStore';

beforeEach(async () => {
  __resetFirebaseMessaging();
  await AsyncStorage.clear();
});

describe('PushService.enable', () => {
  it('requests permission, gets token, posts to server, persists state', async () => {
    const captured: { url: string; headers: Headers; body: unknown }[] = [];
    server.use(
      http.post('https://srv/api/mobile/push/register', async ({ request }) => {
        captured.push({
          url: request.url,
          headers: request.headers,
          body: await request.json(),
        });
        return HttpResponse.json(
          { id: 'srv-1', registered_at: '2026-05-26T00:00:00Z' },
          { status: 201 },
        );
      }),
    );

    const svc = new PushService({
      serverUrl: 'https://srv',
      accessToken: 'bearer-abc',
    });
    const result = await svc.enable();

    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.deviceId).toBe('srv-1');
    }
    expect(captured).toHaveLength(1);
    const first = captured[0]!;
    expect(first.url).toBe('https://srv/api/mobile/push/register');
    expect(first.headers.get('Authorization')).toBe('Bearer bearer-abc');
    expect(first.body).toEqual({
      device_token: 'mock-fcm-token',
      platform: Platform.OS,
    });
    expect(await pushSettings.get()).toMatchObject({
      userOptedIn: true,
      registeredToken: 'mock-fcm-token',
    });
  });

  it('returns permission_denied if user denies', async () => {
    let registerCalled = false;
    server.use(
      http.post('https://srv/api/mobile/push/register', () => {
        registerCalled = true;
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      }),
    );
    __setPermissionStatus('DENIED');
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    const result = await svc.enable();
    expect(result.kind).toBe('permission_denied');
    expect(registerCalled).toBe(false);
    expect(await pushSettings.get()).toEqual({ userOptedIn: false, registeredToken: null });
  });

  it('returns server_error on non-2xx', async () => {
    server.use(
      http.post(
        'https://srv/api/mobile/push/register',
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    const result = await svc.enable();
    expect(result.kind).toBe('server_error');
    if (result.kind === 'server_error') {
      expect(result.status).toBe(500);
    }
    expect(await pushSettings.get()).toEqual({ userOptedIn: false, registeredToken: null });
  });

  it('returns server_error when network rejects', async () => {
    server.use(http.post('https://srv/api/mobile/push/register', () => HttpResponse.error()));
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    const result = await svc.enable();
    expect(result.kind).toBe('server_error');
    expect(await pushSettings.get()).toEqual({ userOptedIn: false, registeredToken: null });
  });

  it('uses the latest mocked token (not a cached value)', async () => {
    __setToken('rotated-token-zzz');
    let receivedBody: { device_token?: string } = {};
    server.use(
      http.post('https://srv/api/mobile/push/register', async ({ request }) => {
        receivedBody = (await request.json()) as { device_token?: string };
        return HttpResponse.json({ id: 'srv-2' }, { status: 201 });
      }),
    );
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    const result = await svc.enable();
    expect(result.kind).toBe('ok');
    expect(receivedBody.device_token).toBe('rotated-token-zzz');
    expect((await pushSettings.get()).registeredToken).toBe('rotated-token-zzz');
  });
});

describe('PushService.enable e2eAutogrant short-circuit', () => {
  it('skips requestPermission AND getToken when e2eAutogrant=true', async () => {
    // Force-deny the OS permission and break `getToken` so any accidental call
    // would surface as permission_denied or token_error; the short-circuit must
    // bypass both entirely. In real e2e runs the stub `google-services.json`
    // makes the native `getToken()` throw a Firebase API-key error.
    __setPermissionStatus('DENIED');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const messaging = require('@react-native-firebase/messaging').default;
    messaging().getToken.mockRejectedValueOnce(new Error('Please set a valid API key'));
    let receivedBody: { device_token?: string } = {};
    server.use(
      http.post('https://srv/api/mobile/push/register', async ({ request }) => {
        receivedBody = (await request.json()) as { device_token?: string };
        return HttpResponse.json({ id: 'srv-autogrant' }, { status: 201 });
      }),
    );
    const svc = new PushService({
      serverUrl: 'https://srv',
      accessToken: 'bearer-abc',
      e2eAutogrant: true,
    });
    const result = await svc.enable();
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.deviceId).toBe('srv-autogrant');
    }
    expect(messaging().requestPermission).not.toHaveBeenCalled();
    expect(messaging().getToken).not.toHaveBeenCalled();
    expect(receivedBody.device_token).toBe('e2e-fcm-token');
    expect(await pushSettings.get()).toMatchObject({
      userOptedIn: true,
      registeredToken: 'e2e-fcm-token',
    });
  });
});

describe('PushService.disable', () => {
  it('clears opt-in state and deletes token', async () => {
    await pushSettings.setEnabled(true, 'mock-fcm-token');
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    await svc.disable();
    expect(await pushSettings.get()).toEqual({ userOptedIn: false, registeredToken: null });
  });

  it('clears local state even when deleteToken throws', async () => {
    await pushSettings.setEnabled(true, 'mock-fcm-token');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const messaging = require('@react-native-firebase/messaging').default;
    messaging().deleteToken.mockRejectedValueOnce(new Error('boom'));
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    await svc.disable();
    expect(await pushSettings.get()).toEqual({ userOptedIn: false, registeredToken: null });
  });
});

describe('PushService.refreshToken', () => {
  it('re-registers with the current token when previously opted-in', async () => {
    await pushSettings.setEnabled(true, 'old-token');
    __setToken('new-token');
    server.use(
      http.post('https://srv/api/mobile/push/register', () =>
        HttpResponse.json({ id: 'srv-3' }, { status: 201 }),
      ),
    );
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    const result = await svc.refreshToken();
    expect(result.kind).toBe('ok');
    expect((await pushSettings.get()).registeredToken).toBe('new-token');
  });

  it('is a no-op when user has not opted in', async () => {
    let called = false;
    server.use(
      http.post('https://srv/api/mobile/push/register', () => {
        called = true;
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      }),
    );
    const svc = new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-abc' });
    const result = await svc.refreshToken();
    expect(result.kind).toBe('not_enabled');
    expect(called).toBe(false);
  });
});

// MP6-1 / MP6-2: unregister on disable, live bearer, token rotation.
describe('push registration follows the session', () => {
  const creds = (token: string) => ({
    serverUrl: 'https://srv',
    token,
    refreshToken: 'r',
    expiresAt: '2999-01-01T00:00:00Z',
    certFingerprint: null,
    installId: 'i1',
  });
  afterEach(() => setLiveCreds(null));

  it('disable() unregisters the registered token on the server with the live bearer', async () => {
    await pushSettings.setEnabled(true, 'fcm-1');
    setLiveCreds(creds('bearer-new'));
    const deletes: { url: string; auth: string | null }[] = [];
    server.use(
      http.delete('https://srv/api/mobile/push/register/:token', ({ request }) => {
        deletes.push({ url: request.url, auth: request.headers.get('Authorization') });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-old' }).disable();
    expect(deletes).toEqual([
      { url: 'https://srv/api/mobile/push/register/fcm-1', auth: 'Bearer bearer-new' },
    ]);
    expect(await pushSettings.get()).toEqual({ userOptedIn: false, registeredToken: null });
  });

  it('disable() still clears locally when the server is unreachable', async () => {
    await pushSettings.setEnabled(true, 'fcm-1');
    server.use(
      http.delete('https://srv/api/mobile/push/register/:token', () => HttpResponse.error()),
    );
    await new PushService({ serverUrl: 'https://srv', accessToken: 'b' }).disable();
    expect((await pushSettings.get()).userOptedIn).toBe(false);
  });

  it('the lifecycle re-registers at start and on every FCM token rotation, with the live bearer', async () => {
    await pushSettings.setEnabled(true, 'mock-fcm-token');
    setLiveCreds(creds('bearer-1'));
    useConnectivity.setState({ deviceOnline: true, serverReachable: true });
    const posts: { token: unknown; auth: string | null }[] = [];
    server.use(
      http.post('https://srv/api/mobile/push/register', async ({ request }) => {
        const body = (await request.json()) as { device_token: unknown };
        posts.push({ token: body.device_token, auth: request.headers.get('Authorization') });
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      }),
    );
    const stop = startPushLifecycle();
    await waitForCalls(() => posts.length >= 1);
    setLiveCreds(creds('bearer-2')); // a token refresh rotated the bearer
    __emitTokenRefresh('fcm-rotated');
    await waitForCalls(() => posts.length >= 2);
    stop();
    expect(posts[0]).toEqual({ token: 'mock-fcm-token', auth: 'Bearer bearer-1' });
    expect(posts[1]).toEqual({ token: 'fcm-rotated', auth: 'Bearer bearer-2' });
    expect(await pushSettings.get()).toMatchObject({
      userOptedIn: true,
      registeredToken: 'fcm-rotated',
    });
  });

  // The server drops every push registration of an account on "sign out
  // everywhere", a password change and an admin reset: the phone gets its
  // pushes back by re-registering at launch AND on a return to the
  // foreground, while the opt-in is this account's; an unchanged token
  // registered under an hour ago is not re-sent (R11-1).
  it('the lifecycle re-registers at launch and on a foreground an hour later', async () => {
    await pushSettings.setEnabled(true, 'mock-fcm-token');
    setLiveCreds(creds('bearer-1'));
    useConnectivity.setState({ deviceOnline: true, serverReachable: true });
    let posts = 0;
    server.use(
      http.post('https://srv/api/mobile/push/register', () => {
        posts += 1;
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      }),
    );
    const listeners: ((s: string) => void)[] = [];
    let clock: jest.SpyInstance | undefined;
    const original = AppState.addEventListener;
    (AppState as unknown as { addEventListener: unknown }).addEventListener = (
      _type: string,
      cb: (s: string) => void,
    ) => {
      listeners.push(cb);
      return { remove: () => undefined };
    };
    try {
      const stop = startPushLifecycle();
      await waitForCalls(() => posts >= 1); // launch
      listeners.forEach((cb) => cb('background'));
      await new Promise((r) => setTimeout(r, 20));
      expect(posts).toBe(1);
      listeners.forEach((cb) => cb('active')); // foreground, minutes later
      await new Promise((r) => setTimeout(r, 30));
      expect(posts).toBe(1);
      const later = Date.now() + 61 * 60 * 1000;
      clock = jest.spyOn(Date, 'now').mockReturnValue(later);
      listeners.forEach((cb) => cb('active')); // an hour later
      await waitForCalls(() => posts >= 2);
      stop();
    } finally {
      clock?.mockRestore();
      (AppState as unknown as { addEventListener: unknown }).addEventListener = original;
    }
  });

  it('a rotation while not opted in registers nothing', async () => {
    setLiveCreds(creds('bearer-1'));
    let posted = 0;
    server.use(
      http.post('https://srv/api/mobile/push/register', () => {
        posted += 1;
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      }),
    );
    const stop = startPushLifecycle();
    __emitTokenRefresh('fcm-rotated');
    await new Promise((r) => setTimeout(r, 20));
    stop();
    expect(posted).toBe(0);
  });
});

async function waitForCalls(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(cond()).toBe(true);
}

// MP7-4: turning pushes off clears the opt-in first and serializes with a
// rotation; a rotation unregisters the token it replaced.
describe('serialized push changes (MP7-4)', () => {
  it('disable clears the opt-in before the server and FCM calls', async () => {
    await pushSettings.setEnabled(true, 'fcm-1');
    let optInAtDelete: boolean | null = null;
    server.use(
      http.delete('https://srv/api/mobile/push/register/:token', async () => {
        optInAtDelete = (await pushSettings.get()).userOptedIn;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await new PushService({ serverUrl: 'https://srv', accessToken: 'b' }).disable();
    expect(optInAtDelete).toBe(false);
  });

  it('a rotation that lands while pushes are being turned off registers nothing', async () => {
    await pushSettings.setEnabled(true, 'fcm-1');
    let posted = 0;
    server.use(
      http.delete(
        'https://srv/api/mobile/push/register/:token',
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.post('https://srv/api/mobile/push/register', () => {
        posted += 1;
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      }),
    );
    const off = new PushService({ serverUrl: 'https://srv', accessToken: 'b' }).disable();
    const rotated = registerRotatedToken('https://srv', 'b', 'fcm-2');
    await Promise.all([off, rotated]);
    expect(posted).toBe(0);
    expect((await pushSettings.get()).userOptedIn).toBe(false);
  });

  it('a rotation unregisters the token it replaced', async () => {
    await pushSettings.setEnabled(true, 'fcm-1');
    const deleted: string[] = [];
    server.use(
      http.post('https://srv/api/mobile/push/register', () =>
        HttpResponse.json({ id: 'x' }, { status: 201 }),
      ),
      http.delete('https://srv/api/mobile/push/register/:token', ({ params }) => {
        deleted.push(String(params.token));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await registerRotatedToken('https://srv', 'b', 'fcm-2');
    expect(deleted).toEqual(['fcm-1']);
    expect((await pushSettings.get()).registeredToken).toBe('fcm-2');
  });
});

// ---- Round 11 -----------------------------------------------------------------

describe('round 11', () => {
  const live = (installId: string) => ({
    serverUrl: 'https://srv',
    token: 'bearer-1',
    refreshToken: 'r',
    expiresAt: '2999-01-01T00:00:00Z',
    certFingerprint: null,
    installId,
    userId: 1,
  });
  let posts: string[] = [];
  beforeEach(() => {
    posts = [];
    server.use(
      http.post('https://srv/api/mobile/push/register', async ({ request }) => {
        posts.push(((await request.json()) as { device_token: string }).device_token);
        return HttpResponse.json({ id: 'x' }, { status: 201 });
      }),
    );
  });
  afterEach(() => setLiveCreds(null));
  const svc = () => new PushService({ serverUrl: 'https://srv', accessToken: 'bearer-1' });

  it('R11-1: an unchanged token registered under an hour ago is not re-sent', async () => {
    setLiveCreds(live('i1'));
    await pushSettings.setEnabled(
      true,
      'mock-fcm-token',
      { serverUrl: 'https://srv', userId: 1, installId: 'i1' },
      Date.now() - 50 * 60 * 1000,
    );
    expect((await svc().refreshToken()).kind).toBe('ok');
    expect(posts).toEqual([]);
  });

  it('R11-1: a new token or a new sign-in always registers', async () => {
    setLiveCreds(live('i2')); // signed in again: another install id
    await pushSettings.setEnabled(
      true,
      'mock-fcm-token',
      { serverUrl: 'https://srv', userId: 1, installId: 'i1' },
      Date.now(), // registered moments ago, under the previous sign-in
    );
    await svc().refreshToken();
    expect(posts).toEqual(['mock-fcm-token']);
    __setToken('fcm-new'); // FCM issued another token
    await svc().refreshToken();
    expect(posts).toEqual(['mock-fcm-token', 'fcm-new']);
  });

  it('R11-1: a hung register gives up after 15 s, and a later turn-off is not blocked', async () => {
    await pushSettings.setEnabled(true, 'old');
    const original = globalThis.fetch;
    const fetchMock = jest.fn(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_r, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    jest.useFakeTimers();
    try {
      const pending = registerRotatedToken('https://srv', 'bearer-1', 'fcm-hung');
      let turnedOff = false;
      const off = svc()
        .disable()
        .then(() => {
          turnedOff = true;
        });
      await jest.advanceTimersByTimeAsync(14_000);
      expect(turnedOff).toBe(false);
      await jest.advanceTimersByTimeAsync(1_500);
      expect(await pending).toEqual({ kind: 'server_error' });
      await jest.advanceTimersByTimeAsync(16_000); // the unregister has the same ceiling
      await off;
      expect(turnedOff).toBe(true);
      expect((await pushSettings.get()).userOptedIn).toBe(false);
    } finally {
      jest.useRealTimers();
      (globalThis as unknown as { fetch: unknown }).fetch = original;
    }
  });
});
