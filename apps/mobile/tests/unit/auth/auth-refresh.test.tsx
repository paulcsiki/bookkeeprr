/**
 * AuthProvider and token refresh (P-12): install ids, refresh ahead of expiry
 * at launch, rotated pairs re-render, and a sign-in that reached the end of
 * its lifetime (single sign-on, 7 days) asks for a new code.
 */
import { AppState, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { tokenStore, type Credentials } from '@/auth/token-store';
import { __resetSessionRefresh } from '@/auth/session-refresh';
import { noteSessionExpired } from '@/auth/sign-out-reason';
import { useOnboarding } from '@/state/onboardingStore';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { pushSettings } from '@/lib/pushSettings';

jest.mock('@/auth/token-store', () => {
  const actual = jest.requireActual('@/auth/token-store');
  return {
    ...actual,
    tokenStore: { save: jest.fn(async () => {}), load: jest.fn(), clear: jest.fn(async () => {}) },
  };
});
const load = tokenStore.load as jest.Mock;
const save = tokenStore.save as jest.Mock;

const DAY = 86_400_000;
const stored = (over: Partial<Credentials> = {}): Credentials => ({
  serverUrl: 'https://srv',
  token: 'tok-1',
  refreshToken: 'ref-1',
  expiresAt: new Date(Date.now() + 80 * DAY).toISOString(),
  certFingerprint: null,
  ...over,
});

let fetchMock: jest.Mock;
const res = (status: number, body: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  json: async () => body,
});

let auth: ReturnType<typeof useAuth> | null = null;
function Probe() {
  auth = useAuth();
  const s = auth.state;
  return (
    <Text testID="probe">
      {s.status === 'authenticated' ? `${s.status}:${s.creds.token}` : s.status}
    </Text>
  );
}
const mount = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
const probe = () => String(screen.getByTestId('probe').props.children);

beforeEach(() => {
  __resetSessionRefresh();
  save.mockReset().mockResolvedValue(undefined);
  load.mockReset();
  fetchMock = jest.fn();
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  useOnboarding.getState().setSessionEnded(null);
  useToasts.setState({ toasts: [] });
});

it('credentials from an older build get an install id at launch and keep it', async () => {
  load.mockResolvedValue(stored());
  await mount();
  await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ installId: expect.any(String) }));
  expect(fetchMock).not.toHaveBeenCalled(); // 80 days left: no refresh yet
});

it('a sign-in gets a new install id', async () => {
  load.mockResolvedValue(null);
  await mount();
  await waitFor(() => expect(probe()).toBe('unauthenticated'));
  await act(async () => {
    await auth!.signIn(stored({ expiresAt: new Date(Date.now() + 80 * DAY).toISOString() }));
  });
  const saved = save.mock.calls.at(-1)![0] as Credentials;
  expect(saved.installId).toEqual(expect.any(String));
});

it('refreshes ahead at launch when under 30 days are left, and renders the new pair', async () => {
  load.mockResolvedValue(
    stored({ installId: 'i1', expiresAt: new Date(Date.now() + 5 * DAY).toISOString() }),
  );
  fetchMock.mockResolvedValue(
    res(200, {
      token: 'tok-2',
      refreshToken: 'ref-2',
      expiresAt: new Date(Date.now() + 90 * DAY).toISOString(),
    }),
  );
  await mount();
  await waitFor(() => expect(probe()).toBe('authenticated:tok-2'));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ token: 'tok-2', installId: 'i1' }));
});

it('a refused refresh ahead of expiry signs out', async () => {
  load.mockResolvedValue(
    stored({ installId: 'i1', expiresAt: new Date(Date.now() + 5 * DAY).toISOString() }),
  );
  fetchMock.mockResolvedValue(res(401, { error: 'invalid_refresh_token' }));
  await mount();
  await waitFor(() => expect(probe()).toBe('unauthenticated'));
});

it('offline at launch: no refresh', async () => {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  load.mockResolvedValue(
    stored({ installId: 'i1', expiresAt: new Date(Date.now() + 5 * DAY).toISOString() }),
  );
  await mount();
  await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
  expect(fetchMock).not.toHaveBeenCalled();
});

it('a sign-in that reached its lifetime asks to scan a new code', async () => {
  load.mockResolvedValue(stored({ installId: 'i1', lifetimeCapped: true }));
  await mount();
  await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
  await act(async () => {
    noteSessionExpired('lifetime');
    await auth!.signOut();
  });
  expect(probe()).toBe('unauthenticated');
  expect(useOnboarding.getState().sessionEndedFor).toBe('https://srv');
  expect(useToasts.getState().toasts.at(-1)).toMatchObject({
    message: 'Your sign-in expired',
    sub: 'Scan a new code to sign in again.',
  });
  // The next sign-in clears it.
  await act(async () => {
    await auth!.signIn(stored());
  });
  expect(useOnboarding.getState().sessionEndedFor).toBeNull();
});

it('a revoked sign-in shows no re-pair notice', async () => {
  load.mockResolvedValue(stored({ installId: 'i1' }));
  await mount();
  await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
  await act(async () => {
    noteSessionExpired('revoked');
    await auth!.signOut();
  });
  expect(useOnboarding.getState().sessionEndedFor).toBeNull();
});

// Sign-out on the server (POST /api/mobile/auth/logout): only for a sign-out
// the user chose, best effort, never while offline.
describe('server-side sign-out', () => {
  const logoutCalls = () =>
    fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/api/mobile/auth/logout'));

  async function signedIn() {
    load.mockResolvedValue(stored({ installId: 'i1' }));
    await mount();
    await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
  }

  it('an explicit sign-out revokes this phone with its Bearer token', async () => {
    fetchMock.mockResolvedValue(res(200, { ok: true }));
    await signedIn();
    await act(async () => {
      await auth!.signOut();
    });
    expect(probe()).toBe('unauthenticated');
    expect(logoutCalls()).toHaveLength(1);
    const [, init] = logoutCalls()[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
  });

  it('never waits for the server: a hung logout still signs out at once', async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    await signedIn();
    await act(async () => {
      await auth!.signOut();
    });
    expect(probe()).toBe('unauthenticated');
    expect(logoutCalls()).toHaveLength(1);
  });

  it('a failing logout is ignored', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await signedIn();
    await act(async () => {
      await auth!.signOut();
    });
    expect(probe()).toBe('unauthenticated');
  });

  it('offline: signs out locally and sends nothing', async () => {
    await signedIn();
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    await act(async () => {
      await auth!.signOut();
    });
    expect(probe()).toBe('unauthenticated');
    expect(logoutCalls()).toHaveLength(0);
  });

  it('a 401 / expiry sign-out does not call the server', async () => {
    await signedIn();
    await act(async () => {
      noteSessionExpired('revoked');
      await auth!.signOut();
    });
    expect(logoutCalls()).toHaveLength(0);
  });

  it('MP6-1: an opted-in phone sends its push token so the server drops its registration', async () => {
    fetchMock.mockResolvedValue(res(200, { ok: true }));
    await pushSettings.setEnabled(true, 'fcm-1');
    await signedIn();
    await act(async () => {
      await auth!.signOut();
    });
    const [, init] = logoutCalls()[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ device_token: 'fcm-1' });
  });

  it('not opted in: the logout body names no push token', async () => {
    fetchMock.mockResolvedValue(res(200, { ok: true }));
    await pushSettings.setEnabled(false);
    await signedIn();
    await act(async () => {
      await auth!.signOut();
    });
    const [, init] = logoutCalls()[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({});
  });

  it('MP7-1: an expiry sign-out leaves the push registration alone (no logout call)', async () => {
    await pushSettings.setEnabled(true, 'fcm-1', {
      serverUrl: 'https://srv',
      userId: 1,
      installId: 'i1',
    });
    await signedIn();
    await act(async () => {
      noteSessionExpired('lifetime');
      await auth!.signOut();
    });
    expect(logoutCalls()).toHaveLength(0);
  });

  it('Sign out everywhere / account deleted (already revoked) does not call it', async () => {
    await signedIn();
    await act(async () => {
      await auth!.signOut({ serverRevoked: true });
    });
    expect(probe()).toBe('unauthenticated');
    expect(logoutCalls()).toHaveLength(0);
  });
});

// MR-6: the foreground trigger and its 10-minute throttle.
describe('refresh ahead on foreground', () => {
  it('refreshes on return to the foreground at most every 10 minutes', async () => {
    const listeners: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, l) => {
      listeners.push(l as (s: string) => void);
      return { remove: jest.fn() } as never;
    });
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      // 5 days left, but the launch check is offline: nothing yet.
      useConnectivity.setState({ deviceOnline: false, serverReachable: false });
      load.mockResolvedValue(
        stored({ installId: 'i1', expiresAt: new Date(now + 5 * DAY).toISOString() }),
      );
      let n = 1;
      fetchMock.mockImplementation(async () => {
        n += 1;
        return res(200, {
          token: `tok-${n}`,
          refreshToken: `ref-${n}`,
          // Still inside the window, so every foreground could ask again.
          expiresAt: new Date(now + (5 + n) * DAY).toISOString(),
        });
      });
      await mount();
      await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
      expect(fetchMock).not.toHaveBeenCalled();
      useConnectivity.setState({ deviceOnline: true, serverReachable: true });
      const foreground = async () =>
        act(async () => {
          listeners.forEach((l) => l('active'));
        });
      await foreground();
      await waitFor(() => expect(probe()).toBe('authenticated:tok-2'));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(now + 5 * 60_000);
      await foreground();
      expect(fetchMock).toHaveBeenCalledTimes(1); // throttled
      clock.mockReturnValue(now + 11 * 60_000);
      await foreground();
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    } finally {
      clock.mockRestore();
      spy.mockRestore();
    }
  });
});

// MR2-3: a 429 on the background refresh at app open stays quiet and tries
// again once Retry-After has passed.
it('a rate-limited refresh at launch is quiet and retried after Retry-After', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    load.mockResolvedValue(
      stored({ installId: 'i1', expiresAt: new Date(Date.now() + 5 * DAY).toISOString() }),
    );
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: { get: (h: string) => (h.toLowerCase() === 'retry-after' ? '20' : null) },
        json: async () => ({ message: 'Too many attempts' }),
      })
      .mockResolvedValueOnce(
        res(200, {
          token: 'tok-2',
          refreshToken: 'ref-2',
          expiresAt: new Date(Date.now() + 90 * DAY).toISOString(),
        }),
      );
    await mount();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(probe()).toBe('authenticated:tok-1');
    expect(useToasts.getState().toasts).toHaveLength(0);
    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(7_000);
    });
    await waitFor(() => expect(probe()).toBe('authenticated:tok-2'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

// N8-1 / N8-2: the session carries the account id and the server id.
describe('identity on the stored session', () => {
  it('an older session without an account id takes it from the cached profile at launch', async () => {
    await AsyncStorage.setItem('profile/v1', JSON.stringify({ id: 42, username: 'a' }));
    load.mockResolvedValue(stored({ installId: 'i1' }));
    await mount();
    await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ userId: 42 }));
    expect((auth!.state as { creds: Credentials }).creds.userId).toBe(42);
  });

  it("a sign-in takes the server id from the address screen's handshake", async () => {
    load.mockResolvedValue(null);
    useOnboarding.getState().setServerUrl('https://srv');
    useOnboarding.getState().setHandshake({
      server_version: '1',
      supported_auth_modes: ['password'],
      brand: 'bookkeeprr',
      push_enabled: false,
      setup_required: false,
      server_id: 'd'.repeat(32),
    });
    await mount();
    await waitFor(() => expect(probe()).toBe('unauthenticated'));
    await act(async () => {
      await auth!.signIn(stored());
    });
    expect((auth!.state as { creds: Credentials }).creds.serverId).toBe('d'.repeat(32));
    useOnboarding.getState().setHandshake(null);
  });

  it('rememberServerId stores it on the live session only', async () => {
    load.mockResolvedValue(stored({ installId: 'i1' }));
    await mount();
    await waitFor(() => expect(probe()).toBe('authenticated:tok-1'));
    await act(async () => {
      await auth!.rememberServerId('someone-else', 'e'.repeat(32));
    });
    expect((auth!.state as { creds: Credentials }).creds.serverId).toBeUndefined();
    await act(async () => {
      await auth!.rememberServerId('tok-1', 'e'.repeat(32));
    });
    expect((auth!.state as { creds: Credentials }).creds.serverId).toBe('e'.repeat(32));
  });
});
