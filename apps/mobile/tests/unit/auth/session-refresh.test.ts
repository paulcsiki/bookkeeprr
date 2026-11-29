/**
 * Token refresh (P-12): single flight, save before use, rotation reuse rules
 * and the live-session check (MP-7).
 */
import { tokenStore, type Credentials } from '@/auth/token-store';
import { getLiveCreds, setLiveCreds } from '@/auth/live-session';
import {
  __resetSessionRefresh,
  onCredentialsRotated,
  refreshSession,
  sessionEndKind,
  shouldRefreshAhead,
  tokenExpired,
} from '@/auth/session-refresh';
import { deviceLabel } from '@/auth/device-label';
import { useToasts } from '@/state/toastStore';
import { useConnectivity } from '@/state/connectivityStore';

jest.mock('@/auth/token-store', () => {
  const actual = jest.requireActual('@/auth/token-store');
  return {
    ...actual,
    tokenStore: { save: jest.fn(async () => {}), load: jest.fn(), clear: jest.fn(async () => {}) },
  };
});
const save = tokenStore.save as jest.Mock;
const clear = tokenStore.clear as jest.Mock;

const DAY = 86_400_000;
const creds = (over: Partial<Credentials> = {}): Credentials => ({
  serverUrl: 'https://srv',
  token: 'tok-1',
  refreshToken: 'ref-1',
  expiresAt: new Date(Date.now() + 10 * DAY).toISOString(),
  certFingerprint: null,
  installId: 'install-a',
  ...over,
});

type Reply = { status: number; body?: unknown; retryAfter?: string };
let fetchMock: jest.Mock;
function reply({ status, body, retryAfter }: Reply) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (h: string) => (h.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null),
    },
    json: async () => body ?? {},
  };
}
const pair = (n: number, expiresAt = new Date(Date.now() + 90 * DAY).toISOString()) => ({
  token: `tok-${n}`,
  refreshToken: `ref-${n}`,
  expiresAt,
});

beforeEach(() => {
  __resetSessionRefresh();
  save.mockReset().mockResolvedValue(undefined);
  clear.mockReset().mockResolvedValue(undefined);
  fetchMock = jest.fn();
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  setLiveCreds(null);
});

it('posts the refresh token and this device name, saves, then publishes the new pair', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(reply({ status: 200, body: pair(2) }));
  const heard: Credentials[] = [];
  onCredentialsRotated((n) => heard.push(n));

  const r = await refreshSession(c);

  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('https://srv/api/mobile/auth/refresh');
  expect(JSON.parse(String(init.body))).toEqual({
    refreshToken: 'ref-1',
    device_name: deviceLabel(),
  });
  expect(r).toEqual({ kind: 'ok', creds: expect.objectContaining({ token: 'tok-2' }) });
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ token: 'tok-2', refreshToken: 'ref-2', installId: 'install-a' }),
  );
  expect(getLiveCreds()?.token).toBe('tok-2');
  expect(heard.map((h) => h.token)).toEqual(['tok-2']);
});

it('no request uses the new pair before it is saved', async () => {
  const c = creds();
  setLiveCreds(c);
  let release: () => void = () => undefined;
  save.mockImplementationOnce(
    () =>
      new Promise<void>((r) => {
        release = r;
      }),
  );
  fetchMock.mockResolvedValueOnce(reply({ status: 200, body: pair(2) }));
  const p = refreshSession(c);
  await new Promise((r) => setTimeout(r, 0));
  // Saving: the live session still holds the old pair.
  expect(save).toHaveBeenCalled();
  expect(getLiveCreds()?.token).toBe('tok-1');
  release();
  await p;
  expect(getLiveCreds()?.token).toBe('tok-2');
});

it('concurrent callers share one refresh (single flight)', async () => {
  const c = creds();
  setLiveCreds(c);
  let answer: (v: unknown) => void = () => undefined;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise((r) => {
        answer = r;
      }),
  );
  const all = Promise.all([refreshSession(c), refreshSession(c), refreshSession({ ...c })]);
  answer(reply({ status: 200, body: pair(2) }));
  const results = await all;
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(results.map((r) => (r.kind === 'ok' ? r.creds.token : r.kind))).toEqual([
    'tok-2',
    'tok-2',
    'tok-2',
  ]);
});

it('a caller with an already rotated token gets the current pair without a request', async () => {
  const c = creds();
  setLiveCreds({ ...c, token: 'tok-9', refreshToken: 'ref-9' });
  const r = await refreshSession(c);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(r).toEqual({ kind: 'ok', creds: expect.objectContaining({ token: 'tok-9' }) });
});

it('refreshes again from the new pair, never replaying an older generation', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock
    .mockResolvedValueOnce(reply({ status: 200, body: pair(2) }))
    .mockResolvedValueOnce(reply({ status: 200, body: pair(3) }));
  const first = await refreshSession(c);
  const second = await refreshSession(first.kind === 'ok' ? first.creds : c);
  const sent = fetchMock.mock.calls.map((x) => JSON.parse(String((x[1] as RequestInit).body)));
  expect(sent.map((b) => b.refreshToken)).toEqual(['ref-1', 'ref-2']);
  expect(second.kind === 'ok' && second.creds.token).toBe('tok-3');
});

it('a 401 (spent, reused, expired or revoked) is invalid', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(reply({ status: 401, body: { error: 'invalid_refresh_token' } }));
  expect(await refreshSession(c)).toEqual({ kind: 'invalid', ssoLifetime: false });
  expect(save).not.toHaveBeenCalled();
});

it.each([
  ['a 429', () => reply({ status: 429, body: { message: 'slow down' }, retryAfter: '42' }), 42],
  ['a 503', () => reply({ status: 503 }), null],
])('%s is transient and keeps the session', async (_n, make, wait) => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(make());
  expect(await refreshSession(c)).toMatchObject({ kind: 'transient', retryAfterSeconds: wait });
  expect(getLiveCreds()).toBe(c);
});

it('no answer is transient', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  expect((await refreshSession(c)).kind).toBe('transient');
});

it('a refresh that answers after a sign-out is dropped, never saved (MP-7)', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockImplementationOnce(async () => {
    setLiveCreds(null); // signed out while the request ran
    return reply({ status: 200, body: pair(2) });
  });
  expect(await refreshSession(c)).toEqual({ kind: 'stale' });
  expect(save).not.toHaveBeenCalled();
  expect(getLiveCreds()).toBeNull();
});

it('a sign-out during the save puts the store back (cleared)', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(reply({ status: 200, body: pair(2) }));
  save.mockImplementationOnce(async () => {
    setLiveCreds(null);
  });
  expect(await refreshSession(c)).toEqual({ kind: 'stale' });
  expect(clear).toHaveBeenCalled();
  expect(getLiveCreds()).toBeNull();
});

it('credentials of another sign-in are stale', async () => {
  setLiveCreds(creds({ installId: 'install-b', token: 'other' }));
  expect(await refreshSession(creds())).toEqual({ kind: 'stale' });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('marks a sign-in whose refresh did not move expiresAt as lifetime-capped (SSO)', async () => {
  const exp = new Date(Date.now() + 5 * DAY).toISOString();
  const c = creds({ expiresAt: exp });
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(reply({ status: 200, body: pair(2, exp) }));
  const r = await refreshSession(c);
  expect(r.kind === 'ok' && r.creds.lifetimeCapped).toBe(true);
  expect(shouldRefreshAhead(r.kind === 'ok' ? r.creds : c)).toBe(false);
});

it('refreshes ahead inside 30 days, not when capped, and spots an expired token', () => {
  const now = Date.now();
  expect(shouldRefreshAhead(creds({ expiresAt: new Date(now + 10 * DAY).toISOString() }))).toBe(
    true,
  );
  expect(shouldRefreshAhead(creds({ expiresAt: new Date(now + 60 * DAY).toISOString() }))).toBe(
    false,
  );
  expect(
    shouldRefreshAhead(
      creds({ expiresAt: new Date(now + DAY).toISOString(), lifetimeCapped: true }),
    ),
  ).toBe(false);
  expect(tokenExpired(creds({ expiresAt: new Date(now - 1000).toISOString() }))).toBe(true);
  expect(tokenExpired(creds())).toBe(false);
});

it("reads the server's sso-lifetime refusal", async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(
    reply({ status: 401, body: { error: 'invalid_refresh_token', code: 'sso-lifetime' } }),
  );
  expect(await refreshSession(c)).toEqual({ kind: 'invalid', ssoLifetime: true });
});

it('sessionEndKind: the server code first, then the expiry / cap inference', () => {
  const live = creds();
  const expired = creds({ expiresAt: new Date(Date.now() - 1000).toISOString() });
  expect(sessionEndKind(live, { ssoLifetime: true })).toBe('lifetime');
  expect(sessionEndKind(live, { ssoLifetime: false })).toBe('revoked');
  expect(sessionEndKind(expired, { ssoLifetime: false })).toBe('lifetime');
  expect(sessionEndKind(creds({ lifetimeCapped: true }))).toBe('lifetime');
  expect(sessionEndKind(live)).toBe('revoked');
});

// ---- Review fixes (MR-1 to MR-6) -------------------------------------------

it('MR-2: a refusal that lands after the session was replaced is stale, not invalid', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockImplementationOnce(async () => {
    setLiveCreds(creds({ installId: 'install-b', token: 'tok-b', refreshToken: 'ref-b' }));
    return reply({ status: 401, body: { error: 'invalid_refresh_token' } });
  });
  expect(await refreshSession(c)).toEqual({ kind: 'stale' });
});

it('MR-3: after a failed refresh the next callers wait (backoff), no request', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(reply({ status: 503 }));
  expect((await refreshSession(c)).kind).toBe('transient');
  const again = await refreshSession(c);
  expect(again).toEqual({ kind: 'transient', retryAfterSeconds: 5, rateLimited: false });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('MR-3: a 429 waits for Retry-After and says so once', async () => {
  const c = creds();
  setLiveCreds(c);
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    fetchMock
      .mockResolvedValueOnce(reply({ status: 429, retryAfter: '42' }))
      .mockResolvedValueOnce(reply({ status: 200, body: pair(2) }));
    expect(await refreshSession(c)).toMatchObject({
      kind: 'transient',
      retryAfterSeconds: 42,
      rateLimited: true,
    });
    expect(useToasts.getState().toasts.at(-1)).toMatchObject({
      message: 'Couldn’t renew your sign-in',
      sub: 'Too many attempts. Try again in 42 seconds.',
    });
    clock.mockReturnValue(now + 30_000);
    expect(await refreshSession(c)).toMatchObject({ kind: 'transient', retryAfterSeconds: 12 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(now + 43_000);
    expect((await refreshSession(c)).kind).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});

it('MR-3: the backoff doubles to at most 60 s and clears after a success', async () => {
  const c = creds();
  setLiveCreds(c);
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    fetchMock.mockResolvedValue(reply({ status: 502 }));
    let t = now;
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      await refreshSession(c);
      const r = await refreshSession(c);
      waits.push(r.kind === 'transient' ? (r.retryAfterSeconds ?? 0) : -1);
      t += 61_000;
      clock.mockReturnValue(t);
    }
    expect(waits).toEqual([5, 10, 20, 40, 60, 60]);
    fetchMock.mockResolvedValue(reply({ status: 200, body: pair(2) }));
    expect((await refreshSession(c)).kind).toBe('ok');
  } finally {
    clock.mockRestore();
  }
});

it('MR-4: an account id learned during the request is kept in the new pair', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockImplementationOnce(async () => {
    setLiveCreds({ ...c, userId: 7 }); // /me answered meanwhile
    return reply({ status: 200, body: pair(2) });
  });
  const r = await refreshSession(c);
  expect(r.kind === 'ok' && r.creds.userId).toBe(7);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ token: 'tok-2', userId: 7 }));
  expect(getLiveCreds()?.userId).toBe(7);
});

it('a Keychain write that fails still publishes the new pair in memory', async () => {
  const c = creds();
  setLiveCreds(c);
  save.mockRejectedValueOnce(new Error('keychain locked'));
  fetchMock.mockResolvedValueOnce(reply({ status: 200, body: pair(2) }));
  expect((await refreshSession(c)).kind).toBe('ok');
  expect(getLiveCreds()?.token).toBe('tok-2');
});

it('a 400 from the refresh route is invalid', async () => {
  const c = creds();
  setLiveCreds(c);
  fetchMock.mockResolvedValueOnce(reply({ status: 400, body: { error: 'invalid_body' } }));
  expect(await refreshSession(c)).toEqual({ kind: 'invalid', ssoLifetime: false });
});

it('the 15 s timeout (abort) is transient and keeps the stored pair', async () => {
  const c = creds();
  setLiveCreds(c);
  const abort = new Error('Aborted');
  abort.name = 'AbortError';
  fetchMock.mockRejectedValueOnce(abort);
  expect((await refreshSession(c)).kind).toBe('transient');
  expect(save).not.toHaveBeenCalled();
  expect(getLiveCreds()).toBe(c);
});

// MR-1: the server keeps the previous refresh token valid until its successor
// is used. A crash after the server rotated but before the Keychain write
// leaves the stored (previous) pair, and the next launch refreshes with it.
it('MR-1: after a lost answer or a crash before the save, the stored refresh token is sent again', async () => {
  const stored = creds();
  setLiveCreds(stored);
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await refreshSession(stored); // the server may have rotated; the answer was lost
  __resetSessionRefresh(); // relaunch: no cooldown, the store still holds `stored`
  setLiveCreds(stored);
  fetchMock.mockResolvedValueOnce(reply({ status: 200, body: pair(2) }));
  await refreshSession(stored);
  const sent = fetchMock.mock.calls.map((x) => JSON.parse(String((x[1] as RequestInit).body)));
  expect(sent.map((b) => b.refreshToken)).toEqual(['ref-1', 'ref-1']);
});

// ---- Round 2 (MR2-2, MR2-3) -------------------------------------------------

it('MR2-2: a pair that arrives after a sign-out is revoked on the server, never saved', async () => {
  const c = creds();
  setLiveCreds(c);
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith('/api/mobile/auth/refresh')) {
      setLiveCreds(null); // the user signed out while the refresh ran
      return reply({ status: 200, body: pair(2) });
    }
    return reply({ status: 200, body: { ok: true } });
  });
  expect(await refreshSession(c)).toEqual({ kind: 'stale' });
  await new Promise((r) => setTimeout(r, 0));
  const logout = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/api/mobile/auth/logout'));
  expect(logout).toBeTruthy();
  expect(((logout![1] as RequestInit).headers as Record<string, string>).Authorization).toBe(
    'Bearer tok-2',
  );
  expect(save).not.toHaveBeenCalled();
});

it('MR2-3: a quiet (ahead-of-expiry) refresh that hits a 429 does not toast', async () => {
  const c = creds();
  setLiveCreds(c);
  useToasts.setState({ toasts: [] });
  fetchMock.mockResolvedValueOnce(reply({ status: 429, retryAfter: '20' }));
  expect(await refreshSession(c, { quiet: true })).toMatchObject({
    kind: 'transient',
    rateLimited: true,
    retryAfterSeconds: 20,
  });
  expect(useToasts.getState().toasts).toHaveLength(0);
});

it('a request that joins a quiet background refresh still gets the 429 toast', async () => {
  const c = creds();
  setLiveCreds(c);
  useToasts.setState({ toasts: [] });
  let answer: (v: unknown) => void = () => undefined;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise((r) => {
        answer = r;
      }),
  );
  const quiet = refreshSession(c, { quiet: true });
  const loud = refreshSession(c);
  answer(reply({ status: 429, retryAfter: '20' }));
  await Promise.all([quiet, loud]);
  expect(useToasts.getState().toasts.map((t) => t.message)).toEqual([
    'Couldn’t renew your sign-in',
  ]);
});
