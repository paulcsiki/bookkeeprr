import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import * as tokens from '@/server/mobile/tokens';
import type * as TokensModule from '@/server/mobile/tokens';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { withCookiesShim } from '../../helpers/cookies-shim';
import { expectShape } from '../../helpers/assert-spec';
import { POST as MINT } from '@/app/api/mobile/pair-code/route';
import { POST as STATUS } from '@/app/api/mobile/pair-code/status/route';
import { POST as EXCHANGE } from '@/app/api/mobile/exchange/route';
import { createExchangeCode } from '@/server/mobile/exchange-codes';
import {
  derivePairDevice,
  getPairRedemption,
  recordPairScanned,
  resetPairStatusForTests,
} from '@/server/mobile/pair-status';
import { PairStatusResponse } from '@/server/openapi/schemas/auth';

vi.mock('@/server/mobile/tokens', async (importOriginal) => {
  const actual = await importOriginal<typeof TokensModule>();
  return { ...actual, issueMobileToken: vi.fn(actual.issueMobileToken) };
});

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  resetPairStatusForTests();
});
afterEach(() => h.cleanup());

async function makeUser(username: string): Promise<{ userId: number; cookie: string }> {
  const user = await insertUser({
    username,
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  const session = await createSession({ userId: user.id, userAgent: 'Browser', ipAddress: null });
  return { userId: user.id, cookie: `bookkeeprr_session=${session.token}` };
}

async function mint(cookie: string): Promise<string> {
  const res = await MINT(
    withCookiesShim(
      new Request('http://localhost/api/mobile/pair-code', {
        method: 'POST',
        headers: { cookie },
      }),
    ),
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { code: string }).code;
}

function statusReq(cookie: string | null, body: unknown): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie !== null) headers.cookie = cookie;
  return withCookiesShim(
    new Request('http://localhost/api/mobile/pair-code/status', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
}

async function status(
  cookie: string,
  code: string,
): Promise<{ status: string; device: string | null }> {
  const res = await STATUS(statusReq(cookie, { code }));
  expect(res.status).toBe(200);
  return (await res.json()) as { status: string; device: string | null };
}

function exchange(
  code: string,
  extra: Record<string, unknown> = {},
  ua?: string,
): Promise<Response> {
  return EXCHANGE(
    new Request('http://localhost/api/mobile/exchange', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(ua ? { 'user-agent': ua } : {}) },
      body: JSON.stringify({ exchange_code: code, ...extra }),
    }),
  );
}

describe('POST /api/mobile/pair-code/status', () => {
  it('reports pending for a fresh code', async () => {
    const { cookie } = await makeUser('pending-user');
    const code = await mint(cookie);
    const res = await STATUS(statusReq(cookie, { code }));
    expect(res.status).toBe(200);
    await expectShape(PairStatusResponse, res, 'POST /api/mobile/pair-code/status');
    expect(await status(cookie, code)).toEqual({ status: 'pending', device: null });
  });

  it('reports done with a device name once the phone redeems the code', async () => {
    const { cookie } = await makeUser('done-user');
    const code = await mint(cookie);
    const ex = await exchange(code, { device_name: 'Pixel 9' });
    expect(ex.status).toBe(200);
    expect(await status(cookie, code)).toEqual({ status: 'done', device: 'Pixel 9' });
  });

  it('guesses the platform from the user agent when the app sends no name', async () => {
    const { cookie } = await makeUser('ua-user');
    const code = await mint(cookie);
    await exchange(code, {}, 'bookkeeprr/42 CFNetwork/1568.100.1 Darwin/24.0.0');
    expect(await status(cookie, code)).toEqual({ status: 'done', device: 'iPhone or iPad' });
  });

  it('a junk device_name never breaks the exchange', async () => {
    const { cookie } = await makeUser('junk-user');
    const code = await mint(cookie);
    const ex = await exchange(code, { device_name: { evil: true } }, 'okhttp/4.12.0');
    expect(ex.status).toBe(200);
    expect(await status(cookie, code)).toEqual({ status: 'done', device: 'Android phone' });
  });

  it('reports scanned while the code is consumed but no token is issued yet', async () => {
    const { userId, cookie } = await makeUser('scan-user');
    const code = await createExchangeCode(userId, { ttlMs: 60_000 });
    recordPairScanned(code, userId, 'iPhone or iPad');
    expect(await status(cookie, code)).toEqual({ status: 'scanned', device: 'iPhone or iPad' });
  });

  it('reports failed (account_disabled) and refuses a token when the user is disabled', async () => {
    const { userId, cookie } = await makeUser('disabled-user');
    const code = await mint(cookie);
    await updateUser(userId, { disabled: true });
    const ex = await exchange(code, { device_name: 'Pixel 9' });
    expect(ex.status).toBe(403);
    const body = (await ex.json()) as { error: string; message: string; token?: string };
    expect(body.error).toBe('account_disabled');
    expect(body.message).toMatch(/disabled/i);
    expect(body.token).toBeUndefined();
    // The status route itself refuses a disabled user's session, so check the
    // store the dialog reads: it must not be left on "scanned".
    expect(getPairRedemption(code, userId)).toMatchObject({
      state: 'failed',
      device: 'Pixel 9',
      reason: 'account_disabled',
    });
  });

  it('reports failed (must_change_password) and issues no token for a temporary password', async () => {
    const { userId, cookie } = await makeUser('temp-pw-user');
    const code = await mint(cookie);
    await updateUser(userId, { mustChangePassword: true });
    const ex = await exchange(code, {}, 'okhttp/4.12.0');
    expect(ex.status).toBe(403);
    const body = (await ex.json()) as { error: string; message: string; token?: string };
    expect(body.error).toBe('must_change_password');
    expect(body.message).toMatch(/password/i);
    expect(body.token).toBeUndefined();
    expect(await status(cookie, code)).toEqual({
      status: 'failed',
      device: 'Android phone',
      reason: 'must_change_password',
    });
  });

  it('reports failed (error) when issuing the token throws', async () => {
    const { cookie } = await makeUser('issue-fail-user');
    const code = await mint(cookie);
    vi.mocked(tokens.issueMobileToken).mockRejectedValueOnce(new Error('db locked'));
    const ex = await exchange(code, { device_name: 'Pixel 9' });
    expect(ex.status).toBe(500);
    expect(((await ex.json()) as { error: string }).error).toBe('token_issue_failed');
    const res = await STATUS(statusReq(cookie, { code }));
    await expectShape(PairStatusResponse, res, 'POST /api/mobile/pair-code/status');
    expect(await status(cookie, code)).toEqual({
      status: 'failed',
      device: 'Pixel 9',
      reason: 'error',
    });
  });

  it('reports expired for an expired code', async () => {
    const { userId, cookie } = await makeUser('expired-user');
    const code = await createExchangeCode(userId, {
      expiresAtOverride: new Date(Date.now() - 1000),
    });
    expect(await status(cookie, code)).toEqual({ status: 'expired', device: null });
  });

  it("never reveals another user's code", async () => {
    const owner = await makeUser('owner');
    const other = await makeUser('other');
    const code = await mint(owner.cookie);
    expect(await status(other.cookie, code)).toEqual({ status: 'expired', device: null });
    await exchange(code, { device_name: 'Pixel 9' });
    expect(await status(other.cookie, code)).toEqual({ status: 'expired', device: null });
  });

  it('401 without credentials, 400 without a code', async () => {
    const { cookie } = await makeUser('bad-req');
    expect((await STATUS(statusReq(null, { code: 'x' }))).status).toBe(401);
    expect((await STATUS(statusReq(cookie, {}))).status).toBe(400);
  });
});

describe('derivePairDevice', () => {
  it('prefers a trimmed, short device_name', () => {
    expect(derivePairDevice('  My Phone  ', null)).toBe('My Phone');
    expect(derivePairDevice('x'.repeat(200), 'okhttp/4')).toBe('Android phone');
    expect(derivePairDevice('', null)).toBeNull();
    expect(derivePairDevice(undefined, 'Mozilla/5.0')).toBeNull();
  });
});
