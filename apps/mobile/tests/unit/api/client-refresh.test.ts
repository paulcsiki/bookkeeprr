/**
 * The API client's 401 path with token refresh (P-12): refresh once, retry
 * once, single flight across concurrent requests, never sign out on a
 * transient refresh failure, and tell a lifetime end from a revocation.
 */
import { createApiClient, ApiError, SessionNotRenewedError, isSignedOut401 } from '@/api/client';
import { getLiveCreds, setLiveCreds } from '@/auth/live-session';
import { __resetSessionRefresh } from '@/auth/session-refresh';
import { takeSessionExpiry } from '@/auth/sign-out-reason';
import { tokenStore, type Credentials } from '@/auth/token-store';

jest.mock('@/auth/token-store', () => {
  const actual = jest.requireActual('@/auth/token-store');
  return {
    ...actual,
    tokenStore: { save: jest.fn(async () => {}), load: jest.fn(), clear: jest.fn(async () => {}) },
  };
});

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

const res = (status: number, body: unknown = {}, retryAfter: string | null = null) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => retryAfter },
  json: async () => body,
});

/** A fetch double: the refresh route answers `refresh`, others by bearer token. */
function serve(opts: {
  refresh: () => ReturnType<typeof res> | Promise<ReturnType<typeof res>>;
  validToken?: string;
}) {
  const calls: { url: string; auth: string | null }[] = [];
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization ?? null;
    calls.push({ url, auth });
    if (url.endsWith('/api/mobile/auth/refresh')) return opts.refresh();
    return auth === `Bearer ${opts.validToken ?? 'tok-2'}` ? res(200, { ok: 1 }) : res(401);
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock as unknown as jest.Mock;
  return { calls, refreshes: () => calls.filter((c) => c.url.endsWith('/refresh')).length };
}

const fresh = {
  token: 'tok-2',
  refreshToken: 'ref-2',
  expiresAt: new Date(Date.now() + 90 * DAY).toISOString(),
};

beforeEach(() => {
  __resetSessionRefresh();
  takeSessionExpiry();
  (tokenStore.save as jest.Mock).mockClear();
});
afterEach(() => setLiveCreds(null));

it('a 401 refreshes once and retries the request with the new token', async () => {
  const c = creds();
  setLiveCreds(c);
  const s = serve({ refresh: () => res(200, fresh) });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).resolves.toEqual({ ok: 1 });
  expect(s.refreshes()).toBe(1);
  expect(s.calls.at(-1)?.auth).toBe('Bearer tok-2');
  expect(onAuthFail).not.toHaveBeenCalled();
  expect(getLiveCreds()?.token).toBe('tok-2');
  expect(tokenStore.save).toHaveBeenCalledWith(expect.objectContaining({ token: 'tok-2' }));
});

it('concurrent 401s share one refresh and all retry', async () => {
  const c = creds();
  setLiveCreds(c);
  let answer: (v: ReturnType<typeof res>) => void = () => undefined;
  const s = serve({
    refresh: () =>
      new Promise((r) => {
        answer = r;
      }),
  });
  const client = createApiClient(c);
  const all = Promise.all([client.get('/a'), client.get('/b'), client.post('/c', {})]);
  await new Promise((r) => setTimeout(r, 0));
  answer(res(200, fresh));
  await expect(all).resolves.toEqual([{ ok: 1 }, { ok: 1 }, { ok: 1 }]);
  expect(s.refreshes()).toBe(1);
});

it('a request still holding the rotated-out token retries with the current one, no refresh', async () => {
  const c = creds();
  setLiveCreds({ ...c, ...fresh });
  const s = serve({ refresh: () => res(500) });
  await expect(createApiClient(c).get('/api/x')).resolves.toEqual({ ok: 1 });
  expect(s.refreshes()).toBe(0);
});

it('a refused refresh signs out (revoked)', async () => {
  const c = creds();
  setLiveCreds(c);
  serve({ refresh: () => res(401, { error: 'invalid_refresh_token' }) });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).rejects.toBeInstanceOf(ApiError);
  expect(onAuthFail).toHaveBeenCalledTimes(1);
  expect(takeSessionExpiry()).toBe('revoked');
});

it('an SSO sign-in past its 7-day lifetime ends as "lifetime" (re-pair)', async () => {
  const c = creds({ expiresAt: new Date(Date.now() - 1000).toISOString(), lifetimeCapped: true });
  setLiveCreds(c);
  serve({ refresh: () => res(401, { error: 'invalid_refresh_token' }) });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).rejects.toBeInstanceOf(ApiError);
  expect(onAuthFail).toHaveBeenCalledTimes(1);
  expect(takeSessionExpiry()).toBe('lifetime');
});

it('a not-yet-expired sign-in the server ends with sso-lifetime asks to re-pair', async () => {
  const c = creds();
  setLiveCreds(c);
  serve({ refresh: () => res(401, { error: 'invalid_refresh_token', code: 'sso-lifetime' }) });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).rejects.toBeInstanceOf(ApiError);
  expect(onAuthFail).toHaveBeenCalledTimes(1);
  expect(takeSessionExpiry()).toBe('lifetime');
});

it.each([
  ['a 429', () => res(429, { message: 'slow' }, '30')],
  ['a server error', () => res(502)],
])('%s on the refresh keeps the session', async (_n, make) => {
  const c = creds();
  setLiveCreds(c);
  serve({ refresh: make });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).rejects.toMatchObject({
    status: 401,
  });
  expect(onAuthFail).not.toHaveBeenCalled();
  expect(getLiveCreds()).toBe(c);
});

it('a 401 on the retry signs out without a second refresh', async () => {
  const c = creds();
  setLiveCreds(c);
  const s = serve({ refresh: () => res(200, fresh), validToken: 'none' });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).rejects.toBeInstanceOf(ApiError);
  expect(s.refreshes()).toBe(1);
  expect(onAuthFail).toHaveBeenCalledTimes(1);
});

it('a late 401 from a replaced session neither refreshes nor signs out', async () => {
  const c = creds();
  setLiveCreds(creds({ installId: 'install-b', token: 'other' }));
  const s = serve({ refresh: () => res(200, fresh) });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).rejects.toBeInstanceOf(ApiError);
  expect(s.refreshes()).toBe(0);
  expect(onAuthFail).not.toHaveBeenCalled();
});

it('MR-2: a refusal that lands after a new sign-in does not sign the new session out', async () => {
  const c = creds();
  setLiveCreds(c);
  serve({
    refresh: async () => {
      setLiveCreds(creds({ installId: 'install-b', token: 'tok-b', refreshToken: 'ref-b' }));
      return res(401, { error: 'invalid_refresh_token' });
    },
  });
  const onAuthFail = jest.fn();
  await expect(createApiClient(c, { onAuthFail }).get('/api/x')).rejects.toBeInstanceOf(ApiError);
  expect(onAuthFail).not.toHaveBeenCalled();
  expect(getLiveCreds()?.installId).toBe('install-b');
});

it('MR-3: while the refresh backs off, more 401s do not hit the refresh route, and the error says why', async () => {
  const c = creds();
  setLiveCreds(c);
  const s = serve({ refresh: () => res(429, { message: 'slow' }, '30') });
  const client = createApiClient(c);
  const errors = await Promise.all(
    ['/a', '/b', '/c'].map((p) => client.get(p).catch((e: unknown) => e)),
  );
  const later = await client.get('/d').catch((e: unknown) => e);
  expect(s.refreshes()).toBe(1);
  for (const e of [...errors, later]) {
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).body).toEqual({
      message: expect.stringMatching(/^Too many attempts\. Try again in \d+ seconds\.$/),
    });
  }
  expect(getLiveCreds()).toBe(c);
});

it('MR2-1: a 401 the app could not renew is a SessionNotRenewedError, not a sign-out 401', async () => {
  const c = creds();
  setLiveCreds(c);
  serve({ refresh: () => res(502) });
  const err = await createApiClient(c)
    .get('/api/x')
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(SessionNotRenewedError);
  expect(isSignedOut401(err)).toBe(false);
  expect((err as ApiError).body).toEqual({
    message: 'Couldn’t renew your sign-in. Try again in a moment.',
  });
});

it('MR2-1: a refused refresh is still a sign-out 401', async () => {
  const c = creds();
  setLiveCreds(c);
  serve({ refresh: () => res(401, { error: 'invalid_refresh_token' }) });
  const err = await createApiClient(c, { onAuthFail: jest.fn() })
    .get('/api/x')
    .catch((e: unknown) => e);
  expect(isSignedOut401(err)).toBe(true);
});
