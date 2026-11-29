import { ExchangeError, exchangeCode, exchangeErrorMessage } from '@/auth/browser-handoff';

beforeEach(() => {
  (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn();
});

it('exchangeCode posts and returns credentials envelope', async () => {
  (fetch as unknown as jest.Mock).mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({ token: 't', refresh_token: 'r', expires_at: '2026-08-25T00:00:00Z' }),
  });
  const r = await exchangeCode('https://srv', 'abc123', null);
  expect(r).toEqual({
    serverUrl: 'https://srv',
    token: 't',
    refreshToken: 'r',
    expiresAt: '2026-08-25T00:00:00Z',
    certFingerprint: null,
  });
});

it('throws on bad response', async () => {
  (fetch as unknown as jest.Mock).mockResolvedValueOnce({
    ok: false,
    status: 400,
    json: async () => ({ error: 'no' }),
  });
  await expect(exchangeCode('https://srv', 'abc', null)).rejects.toThrow();
});

it('throws the server message when the exchange is refused', async () => {
  (fetch as unknown as jest.Mock).mockResolvedValueOnce({
    ok: false,
    status: 403,
    json: async () => ({
      error: 'account_disabled',
      message: 'This account is disabled. Ask an admin to enable it, then sign in again.',
    }),
  });
  await expect(exchangeCode('https://srv', 'abc', null)).rejects.toMatchObject({
    status: 403,
    code: 'account_disabled',
    message: 'This account is disabled. Ask an admin to enable it, then sign in again.',
  });
});

it('sends a device name so the web can label the paired phone', async () => {
  (fetch as unknown as jest.Mock).mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({ token: 't', refresh_token: 'r', expires_at: '2026-08-25T00:00:00Z' }),
  });
  await exchangeCode('https://srv', 'abc', null);
  const init = (fetch as unknown as jest.Mock).mock.calls[0]![1] as RequestInit;
  const body = JSON.parse(String(init.body)) as { exchange_code: string; device_name?: string };
  expect(body.exchange_code).toBe('abc');
  expect(typeof body.device_name).toBe('string');
  expect(body.device_name!.length).toBeGreaterThan(0);
});

it('a stalled exchange times out instead of spinning forever', async () => {
  jest.useFakeTimers();
  try {
    (fetch as unknown as jest.Mock).mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const e = new Error('Aborted');
            e.name = 'AbortError';
            reject(e);
          });
        }),
    );
    const p = exchangeCode('https://srv', 'abc', null);
    const settled = expect(p).rejects.toMatchObject({ status: 0 });
    jest.advanceTimersByTime(15_000);
    await settled;
  } finally {
    jest.useRealTimers();
  }
});

it('maps exchange failures to user sentences (never "exchange failed: 401")', () => {
  expect(exchangeErrorMessage(new ExchangeError(401, 'invalid_or_expired_code', null))).toBe(
    'This sign-in expired. Try again.',
  );
  expect(exchangeErrorMessage(new ExchangeError(0, 'unreachable', null))).toMatch(
    /Couldn't reach the server/,
  );
  expect(exchangeErrorMessage(new ExchangeError(403, 'account_disabled', 'Disabled.'))).toBe(
    'Disabled.',
  );
  expect(exchangeErrorMessage(new ExchangeError(500, null, 'stack'))).toBe(
    'Sign-in failed. Try again.',
  );
});

it('a 429 from the exchange reads as too many attempts with the wait, never a sign-out', () => {
  expect(exchangeErrorMessage(new ExchangeError(429, null, 'Too many', 90))).toBe(
    'Too many attempts. Try again in 2 minutes.',
  );
  expect(exchangeErrorMessage(new ExchangeError(429, null, null, 20))).toBe(
    'Too many attempts. Try again in 20 seconds.',
  );
  expect(exchangeErrorMessage(new ExchangeError(429, null, null))).toBe(
    'Too many attempts. Try again in a few minutes.',
  );
});

it('exchangeCode carries the 429 Retry-After', async () => {
  (fetch as unknown as jest.Mock).mockResolvedValueOnce({
    ok: false,
    status: 429,
    headers: { get: (h: string) => (h.toLowerCase() === 'retry-after' ? '30' : null) },
    json: async () => ({ message: 'Too many attempts' }),
  });
  await expect(exchangeCode('https://srv', 'abc', null)).rejects.toMatchObject({
    status: 429,
    retryAfterSeconds: 30,
  });
});
