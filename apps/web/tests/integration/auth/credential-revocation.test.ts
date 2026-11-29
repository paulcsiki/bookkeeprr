/**
 * Password resets and changes revoke mobile bearer tokens as well as web
 * sessions, AI agent grants and unredeemed exchange / QR pair codes. A
 * user's own change, and an admin resetting their own password, keep the
 * device that made it signed in; an admin reset of someone else (and "sign
 * out everywhere") keeps nothing.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import {
  createSession,
  getSessionByToken,
  hashSessionToken,
  listSessionsForUser,
} from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import {
  countMobileTokensForUser,
  issueMobileToken,
  validateBearerToken,
} from '@/server/mobile/tokens';
import { withCookiesShim } from '../../helpers/cookies-shim';
import {
  consumeExchangeCode,
  createExchangeCode,
  PAIR_CODE_TTL_MS,
} from '@/server/mobile/exchange-codes';
import { POST as resetPassword } from '@/app/api/users/[id]/reset-password/route';
import { POST as webChangePassword } from '@/app/api/auth/change-password/route';
import { POST as logoutAll } from '@/app/api/auth/logout/all/route';
import { POST as mobileLogin } from '@/app/api/mobile/auth/login/route';
import { POST as mobileChangePassword } from '@/app/api/mobile/auth/change-password/route';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

async function makeUser(username: string, opts: { admin?: boolean; temp?: boolean } = {}) {
  return insertUser({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role: opts.admin ? 'admin' : 'user',
    mustChangePassword: opts.temp ?? false,
  });
}

function cookieReq(token: string, body: unknown = {}): Request {
  return withCookiesShim(
    new Request('http://localhost/api/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `bookkeeprr_session=${token}` },
      body: JSON.stringify(body),
    }),
  );
}

function jsonReq(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function sessionTokenFrom(res: Response): string {
  const m = /bookkeeprr_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '');
  if (!m) throw new Error('no session cookie');
  return m[1]!;
}

describe('admin password reset', () => {
  it("revokes the target's mobile bearer tokens and sessions", async () => {
    const admin = await makeUser('admin', { admin: true });
    const adminSession = await createSession({
      userId: admin.id,
      userAgent: null,
      ipAddress: null,
    });
    const u = await makeUser('victim');
    const phone = await issueMobileToken(u.id, { label: 'phone' });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });

    const r = await resetPassword(cookieReq(adminSession.token, { newPassword: 'newpassword12' }), {
      params: Promise.resolve({ id: String(u.id) }),
    });
    expect(r.status).toBe(200);
    expect(await validateBearerToken(phone.token)).toBeNull();
    expect(await countMobileTokensForUser(u.id)).toBe(0);
    expect(await getSessionByToken(s.token)).toBeNull();
    // The admin's own session is untouched.
    expect(await getSessionByToken(adminSession.token)).not.toBeNull();
  });
});

describe("a user's own web password change", () => {
  it('revokes other devices (mobile tokens, sessions) but keeps this browser', async () => {
    const u = await makeUser('self');
    const phone = await issueMobileToken(u.id, { label: 'phone' });
    const other = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const current = await createSession({ userId: u.id, userAgent: null, ipAddress: null });

    const r = await webChangePassword(
      cookieReq(current.token, { currentPassword: PASSWORD, newPassword: 'newpassword12' }),
    );
    expect(r.status).toBe(200);
    expect(await validateBearerToken(phone.token)).toBeNull();
    expect(await getSessionByToken(other.token)).toBeNull();
    const fresh = sessionTokenFrom(r);
    expect(await getSessionByToken(fresh)).not.toBeNull();
    expect((await listSessionsForUser(u.id)).map((x) => x.token)).toEqual([
      hashSessionToken(fresh),
    ]);
  });
});

describe('mobile forced password change', () => {
  it("revokes the user's other mobile tokens and sessions, keeps the new token", async () => {
    const u = await makeUser('temp', { temp: true });
    const oldPhone = await issueMobileToken(u.id, { label: 'old phone' });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const loginRes = await mobileLogin(
      jsonReq('/api/mobile/auth/login', { username: 'temp', password: PASSWORD }),
    );
    const { changeToken } = (await loginRes.json()) as { changeToken: string };
    const r = await mobileChangePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'newpassword12' }),
    );
    expect(r.status).toBe(200);
    const { token } = (await r.json()) as { token: string };
    expect(await validateBearerToken(oldPhone.token)).toBeNull();
    expect(await getSessionByToken(s.token)).toBeNull();
    expect(await validateBearerToken(token)).toBe(u.id);
    expect(await countMobileTokensForUser(u.id)).toBe(1);
  });
});

describe('sign out everywhere', () => {
  it('also revokes mobile bearer tokens', async () => {
    const u = await makeUser('everywhere');
    const phone = await issueMobileToken(u.id, { label: 'phone' });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const r = await logoutAll(cookieReq(s.token));
    expect(r.status).toBe(200);
    expect(await validateBearerToken(phone.token)).toBeNull();
    expect(await getSessionByToken(s.token)).toBeNull();
  });
});

describe('admin resetting their own password', () => {
  it('keeps the browser session that made the reset, revokes the rest', async () => {
    const admin = await makeUser('selfadmin', { admin: true });
    const current = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
    const other = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
    const phone = await issueMobileToken(admin.id, { label: 'phone' });

    const r = await resetPassword(
      cookieReq(current.token, { newPassword: 'newpassword12', mustChangePassword: false }),
      { params: Promise.resolve({ id: String(admin.id) }) },
    );
    expect(r.status).toBe(200);
    expect(await getSessionByToken(other.token)).toBeNull();
    expect(await validateBearerToken(phone.token)).toBeNull();
    // This browser stays signed in: either the same session or a fresh cookie.
    const setCookie = r.headers.get('set-cookie') ?? '';
    const kept =
      (await getSessionByToken(current.token)) !== null ||
      (/bookkeeprr_session=([^;]+)/.test(setCookie) &&
        (await getSessionByToken(sessionTokenFrom(r))) !== null);
    expect(kept).toBe(true);
  });

  it('keeps the mobile token that made the reset', async () => {
    const admin = await makeUser('mobileadmin', { admin: true });
    const phone = await issueMobileToken(admin.id, { label: 'phone' });
    const tablet = await issueMobileToken(admin.id, { label: 'tablet' });
    const r = await resetPassword(
      new Request('http://localhost/api/x', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${phone.token}`,
        },
        body: JSON.stringify({ newPassword: 'newpassword12', mustChangePassword: false }),
      }),
      { params: Promise.resolve({ id: String(admin.id) }) },
    );
    expect(r.status).toBe(200);
    expect(await validateBearerToken(phone.token)).toBe(admin.id);
    expect(await validateBearerToken(tablet.token)).toBeNull();
  });
});

describe('pending one-time codes', () => {
  it('sign out everywhere voids unredeemed exchange and QR pair codes', async () => {
    const u = await makeUser('codes');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const exchange = await createExchangeCode(u.id);
    const pair = await createExchangeCode(u.id, { ttlMs: PAIR_CODE_TTL_MS });
    const r = await logoutAll(cookieReq(s.token));
    expect(r.status).toBe(200);
    expect(await consumeExchangeCode(exchange)).toBeNull();
    expect(await consumeExchangeCode(pair)).toBeNull();
  });

  it("an admin password reset voids the target user's pending codes", async () => {
    const admin = await makeUser('codeadmin', { admin: true });
    const adminSession = await createSession({
      userId: admin.id,
      userAgent: null,
      ipAddress: null,
    });
    const u = await makeUser('codetarget');
    const pair = await createExchangeCode(u.id, { ttlMs: PAIR_CODE_TTL_MS });
    const mine = await createExchangeCode(admin.id);
    await resetPassword(cookieReq(adminSession.token, { newPassword: 'newpassword12' }), {
      params: Promise.resolve({ id: String(u.id) }),
    });
    expect(await consumeExchangeCode(pair)).toBeNull();
    // Another user's codes are untouched.
    expect(await consumeExchangeCode(mine)).toBe(admin.id);
  });
});
