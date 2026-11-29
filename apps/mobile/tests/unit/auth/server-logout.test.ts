/**
 * MP7-8: a sign-out while offline (or with no answer) is kept in the Keychain
 * and sent the next time the phone is online, then dropped.
 */
import * as SecureStore from '@/lib/secure-storage';
import {
  PENDING_LOGOUT_KEY,
  flushPendingLogouts,
  forgetQueuedPushToken,
  holdQueuedPushToken,
  revokeOnServer,
  startPendingLogoutSender,
} from '@/auth/server-logout';
import { useConnectivity } from '@/state/connectivityStore';
import type { Credentials } from '@/auth/token-store';

const creds: Credentials = {
  serverUrl: 'https://srv',
  token: 'bearer-a',
  refreshToken: 'r',
  expiresAt: '2999-01-01T00:00:00Z',
  certFingerprint: null,
};

let vault: Record<string, string> = {};
let fetchMock: jest.Mock;
const online = (v: boolean) => useConnectivity.setState({ deviceOnline: v, serverReachable: v });
const queued = () => (vault[PENDING_LOGOUT_KEY] ? JSON.parse(vault[PENDING_LOGOUT_KEY]!) : []);
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vault = {};
  (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => vault[k] ?? null);
  (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
    vault[k] = v;
  });
  (SecureStore.deleteItemAsync as jest.Mock).mockImplementation(async (k: string) => {
    delete vault[k];
  });
  fetchMock = jest.fn(async () => ({ ok: true, status: 200 }));
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  online(true);
});

it('online: sends the logout with the push token, queues nothing', async () => {
  await revokeOnServer(creds, 'fcm-1');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('https://srv/api/mobile/auth/logout');
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer bearer-a');
  expect(JSON.parse(String(init.body))).toEqual({ device_token: 'fcm-1' });
  expect(queued()).toEqual([]);
});

it('offline: queues bearer and push token, sends them once online, then drops them', async () => {
  online(false);
  await revokeOnServer(creds, 'fcm-1');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(queued()).toEqual([
    expect.objectContaining({ serverUrl: 'https://srv', token: 'bearer-a', deviceToken: 'fcm-1' }),
  ]);
  const stop = startPendingLogoutSender();
  online(true);
  for (let i = 0; i < 20 && fetchMock.mock.calls.length === 0; i++) await tick();
  await flushPendingLogouts();
  stop();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({
    device_token: 'fcm-1',
  });
  expect(queued()).toEqual([]);
});

it('no answer keeps it queued; a 401 answer (token already dead) drops it', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await revokeOnServer(creds, null);
  expect(queued()).toHaveLength(1);
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await flushPendingLogouts();
  expect(queued()).toHaveLength(1);
  fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
  await flushPendingLogouts();
  expect(queued()).toEqual([]);
});

it('a queued sign-out older than 30 days is dropped unsent', async () => {
  vault[PENDING_LOGOUT_KEY] = JSON.stringify([
    { serverUrl: 'https://srv', token: 'old', deviceToken: null, at: Date.now() - 31 * 86_400_000 },
  ]);
  await flushPendingLogouts();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(queued()).toEqual([]);
});

// ---- Round 8 ------------------------------------------------------------------

const res = (status: number, retryAfter: string | null = null) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (h: string) => (h.toLowerCase() === 'retry-after' ? retryAfter : null) },
});

it.each([502, 503, 504, 408])(
  'MP8-1: a %s keeps the sign-out queued (the route did not run), on the first send and on a flush',
  async (status) => {
    fetchMock.mockResolvedValue(res(status));
    await revokeOnServer(creds, null);
    expect(queued()).toHaveLength(1);
    await flushPendingLogouts();
    expect(queued()).toHaveLength(1);
    fetchMock.mockResolvedValue(res(200));
    await flushPendingLogouts();
    expect(queued()).toEqual([]);
  },
);

it('MP8-1: a 429 keeps it and waits for Retry-After before sending again', async () => {
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    fetchMock.mockResolvedValueOnce(res(429, '120'));
    await revokeOnServer(creds, null);
    expect(queued()).toEqual([expect.objectContaining({ notBefore: now + 120_000 })]);
    fetchMock.mockClear();
    await flushPendingLogouts();
    expect(fetchMock).not.toHaveBeenCalled();
    clock.mockReturnValue(now + 121_000);
    fetchMock.mockResolvedValueOnce(res(204));
    await flushPendingLogouts();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(queued()).toEqual([]);
  } finally {
    clock.mockRestore();
  }
});

it('MP8-2: a sign-out queued while a flush is sending is not lost', async () => {
  fetchMock.mockResolvedValueOnce(res(503));
  await revokeOnServer({ ...creds, token: 'old' }, null);
  let answer!: (v: unknown) => void;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise((r) => {
        answer = r;
      }),
  );
  const flush = flushPendingLogouts();
  await tick();
  online(false);
  // Queued while the flush runs: it waits for the send in progress.
  const queuing = revokeOnServer({ ...creds, token: 'new' }, null);
  answer(res(200));
  await queuing;
  await flush;
  expect(queued().map((p: { token: string }) => p.token)).toEqual(['new']);
});

// ---- Round 9 ------------------------------------------------------------------

it('PENDING_MAX: a sixth queued sign-out evicts the oldest', async () => {
  online(false);
  for (let i = 1; i <= 6; i++) await revokeOnServer({ ...creds, token: `t${i}` }, null);
  expect(queued().map((p: { token: string }) => p.token)).toEqual(['t2', 't3', 't4', 't5', 't6']);
});

it('a first send that got a 5xx queues it with the push token', async () => {
  fetchMock.mockResolvedValueOnce(res(503));
  await revokeOnServer(creds, 'fcm-1');
  expect(queued()).toEqual([expect.objectContaining({ token: 'bearer-a', deviceToken: 'fcm-1' })]);
});

const mine = { serverUrl: 'https://srv', userId: 1 };

it('R9-5: a token registered again is dropped from queued sign-outs; the bearer is still revoked', async () => {
  online(false);
  await revokeOnServer({ ...creds, userId: 1 }, 'fcm-1');
  await forgetQueuedPushToken('fcm-1', mine);
  expect(queued()).toEqual([expect.objectContaining({ token: 'bearer-a', deviceToken: null })]);
  online(true);
  await flushPendingLogouts();
  expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toEqual(
    {},
  );
  expect(queued()).toEqual([]);
});

// ---- Round 10 -----------------------------------------------------------------

it.each([
  ['another server', { ...creds, serverUrl: 'https://x', userId: 1 }],
  ['another account', { ...creds, userId: 2 }],
  ['an entry without its account', creds],
  ['another server id at this address', { ...creds, serverId: 'a'.repeat(32), userId: 1 }],
])(
  'R10-1: registering on this server keeps the token of a queued sign-out of %s',
  async (_n, c) => {
    online(false);
    await revokeOnServer(c, 'fcm-1');
    await forgetQueuedPushToken('fcm-1', { ...mine, serverId: 'b'.repeat(32) });
    expect(queued()).toEqual([expect.objectContaining({ deviceToken: 'fcm-1' })]);
  },
);

it('R10-1: the same server by id at another address drops it', async () => {
  online(false);
  await revokeOnServer({ ...creds, serverId: 'b'.repeat(32), userId: 1 }, 'fcm-1');
  await forgetQueuedPushToken('fcm-1', {
    serverUrl: 'http://10.0.0.5',
    serverId: 'b'.repeat(32),
    userId: 1,
  });
  expect(queued()).toEqual([expect.objectContaining({ deviceToken: null })]);
});

it('R10-2: a registration waits for a send of its token in progress; a later entry goes without it', async () => {
  online(false);
  await revokeOnServer({ ...creds, token: 'one', userId: 1 }, 'fcm-1');
  await revokeOnServer({ ...creds, token: 'two', userId: 1 }, 'fcm-1');
  online(true);
  let answer!: (v: unknown) => void;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise((r) => {
        answer = r;
      }),
  );
  const flush = flushPendingLogouts();
  await tick();
  let forgotten = false;
  const forget = forgetQueuedPushToken('fcm-1', mine).then(() => {
    forgotten = true;
  });
  await tick();
  expect(forgotten).toBe(false); // the first send is still out
  answer(res(200));
  await forget;
  await flush;
  const bodies = fetchMock.mock.calls.map((c) =>
    JSON.parse(String((c as [string, RequestInit])[1].body)),
  );
  expect(bodies).toEqual([{ device_token: 'fcm-1' }, {}]);
  expect(queued()).toEqual([]);
});

// ---- Round 11 -----------------------------------------------------------------

it('R11-2: while its token registers, a queued sign-out waits; a failed registration keeps the token', async () => {
  online(false);
  await revokeOnServer({ ...creds, userId: 1 }, 'fcm-1');
  online(true);
  const release = await holdQueuedPushToken('fcm-1');
  await flushPendingLogouts();
  expect(fetchMock).not.toHaveBeenCalled(); // held while the register POST runs
  // The registration failed: nothing was forgotten; release sends it as queued.
  release();
  for (let i = 0; i < 20 && queued().length > 0; i++) await tick();
  const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body));
  expect(body).toEqual({ device_token: 'fcm-1' });
  expect(queued()).toEqual([]);
});

it('R11-2: a successful registration drops the token, then the bearer still goes out', async () => {
  online(false);
  await revokeOnServer({ ...creds, userId: 1 }, 'fcm-1');
  online(true);
  const release = await holdQueuedPushToken('fcm-1');
  await flushPendingLogouts();
  await forgetQueuedPushToken('fcm-1', mine); // the register POST succeeded
  release();
  for (let i = 0; i < 20 && queued().length > 0; i++) await tick();
  const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body));
  expect(body).toEqual({});
});

it('R11-2: holding waits for a send of the token already in progress', async () => {
  online(false);
  await revokeOnServer({ ...creds, userId: 1 }, 'fcm-1');
  online(true);
  let answer!: (v: unknown) => void;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise((r) => {
        answer = r;
      }),
  );
  const flush = flushPendingLogouts();
  await tick();
  let held = false;
  const hold = holdQueuedPushToken('fcm-1').then((rel) => {
    held = true;
    return rel;
  });
  await tick();
  expect(held).toBe(false);
  answer(res(200));
  (await hold)();
  await flush;
  expect(held).toBe(true);
});
