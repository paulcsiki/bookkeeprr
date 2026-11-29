/**
 * Sign-in routes are rate limited (429 + Retry-After + { message }), TOTP
 * challenges die after too many wrong codes, and over-long passwords are
 * refused before any argon2 work.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { generateSecret, encryptSecret } from '@/server/auth/totp';
import { forwardAuthConfigSetting } from '@/server/db/settings/forward-auth';
import { resetSignInLimits } from '@/server/auth/sign-in-limiter';
import { signInClientIp } from '@/server/auth/sign-in-guard';
import { withCookiesShim } from '../../helpers/cookies-shim';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { POST as webLogin } from '@/app/api/auth/login/route';
import { POST as webLoginTotp } from '@/app/api/auth/login/totp/route';
import { POST as mobileLogin } from '@/app/api/mobile/auth/login/route';
import { POST as mobileLoginTotp } from '@/app/api/mobile/auth/login/totp/route';
import { POST as mobileChangePassword } from '@/app/api/mobile/auth/change-password/route';
import { POST as webChangePassword } from '@/app/api/auth/change-password/route';
import { POST as webRegister } from '@/app/api/auth/register-first-admin/route';
import { POST as mobileRegister } from '@/app/api/mobile/auth/register-first-admin/route';
import { POST as createUser } from '@/app/api/users/route';
import { POST as resetPassword } from '@/app/api/users/[id]/reset-password/route';
import { DELETE as deleteMe } from '@/app/api/auth/me/route';
import { DELETE as disableTotp } from '@/app/api/auth/me/totp/route';
import { issueMobileToken } from '@/server/mobile/tokens';
import { getUser } from '@/server/db/users';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';
const LONG = 'x'.repeat(1025);

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
  resetSignInLimits();
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
  delete process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT;
  delete process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP;
});

function req(path: string, body: unknown, ip = '203.0.113.7'): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bookkeeprr-peer': ip },
    body: JSON.stringify(body),
  });
}

async function makeUser(username: string, extra: { admin?: boolean } = {}) {
  return insertUser({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role: extra.admin ? 'admin' : 'user',
    mustChangePassword: false,
  });
}

/** The known-device token a successful sign-in handed out (cookie or body). */
async function deviceTokenOf(res: Response): Promise<string> {
  const cookie = res.headers
    .getSetCookie()
    .find((c) => c.startsWith('bookkeeprr_device='))
    ?.split(';')[0]
    ?.slice('bookkeeprr_device='.length);
  if (cookie) return cookie;
  const body = (await res.clone().json()) as { knownDeviceToken?: string };
  if (!body.knownDeviceToken) throw new Error('no known-device token');
  return body.knownDeviceToken;
}

/** Send a known-device token the way the web (cookie) and the app (header) do. */
function withDevice(r: Request, token: string): Request {
  if (r.url.includes('/api/mobile/')) r.headers.set('x-bookkeeprr-device', token);
  else r.headers.set('cookie', `bookkeeprr_device=${token}`);
  return r;
}

async function expect429(res: Response, hint: string): Promise<void> {
  expect(res.status).toBe(429);
  const retry = Number(res.headers.get('retry-after'));
  expect(retry).toBeGreaterThan(0);
  const body = await expectShape(MessageResponse, res, hint);
  expect(body.message).toMatch(/^Too many attempts\. Try again in \d+ (second|minute)s?\.$/);
}

const loginRoutes = [
  { name: 'web', path: '/api/auth/login', handler: webLogin },
  { name: 'mobile', path: '/api/mobile/auth/login', handler: mobileLogin },
] as const;

for (const r of loginRoutes) {
  describe(`${r.name} login rate limit`, () => {
    it('locks the account after 5 wrong passwords for the guessing IP, even with the right one', async () => {
      await makeUser('ann');
      for (let i = 0; i < 5; i++) {
        const res = await r.handler(req(r.path, { username: 'ann', password: 'wrong-pw' }));
        expect(res.status).toBe(401);
      }
      const blocked = await r.handler(req(r.path, { username: 'ann', password: PASSWORD }));
      await expect429(blocked, `POST ${r.path} 429`);
    });

    it('an attacker locking the account does not lock out the owner on a known device', async () => {
      await makeUser('owen');
      // The owner signed in on this device before: it got a known-device token.
      const first = await r.handler(
        req(r.path, { username: 'owen', password: PASSWORD }, '198.51.100.4'),
      );
      expect(first.status).toBe(200);
      const device = await deviceTokenOf(first);
      const attacker = '203.0.113.66';
      for (let i = 0; i < 5; i++) {
        await r.handler(req(r.path, { username: 'owen', password: `guess${i}` }, attacker));
      }
      // Without the token the owner waits like everyone else...
      const unknown = await r.handler(
        req(r.path, { username: 'OWEN', password: PASSWORD }, '198.51.100.4'),
      );
      expect(unknown.status).toBe(429);
      // ...with it, signed in.
      const owner = await r.handler(
        withDevice(req(r.path, { username: 'OWEN', password: PASSWORD }, '198.51.100.4'), device),
      );
      expect(owner.status).toBe(200);
      // The attacker keeps guessing: still throttled.
      for (let i = 0; i < 3; i++) {
        const res = await r.handler(
          req(r.path, { username: 'owen', password: `more${i}` }, attacker),
        );
        expect(res.status).toBe(429);
      }
    });

    it('unknown clients against a locked account are capped account-wide', async () => {
      await makeUser('lia');
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const res = await r.handler(
          req(r.path, { username: 'lia', password: `guess${i}` }, `198.51.100.${10 + i}`),
        );
        statuses.push(res.status);
      }
      expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429, 429, 429, 429]);
    });

    it('behind an untrusted proxy, one guesser does not lock everyone out', async () => {
      const proxy = '172.17.0.1';
      await makeUser('house');
      await makeUser('victim');
      const first = await r.handler(req(r.path, { username: 'victim', password: PASSWORD }, proxy));
      const device = await deviceTokenOf(first);
      // 20 failures through the proxy use up its IP budget (and victim's).
      for (let i = 0; i < 20; i++) {
        const username = i < 5 ? 'victim' : `nobody${i}`;
        await r.handler(req(r.path, { username, password: `wrong${i}` }, proxy));
      }
      // Another account behind the same proxy still signs in...
      const house = await r.handler(req(r.path, { username: 'house', password: PASSWORD }, proxy));
      expect(house.status).toBe(200);
      // ...the guessed-at account is locked for unknown clients...
      const locked = await r.handler(
        req(r.path, { username: 'victim', password: PASSWORD }, proxy),
      );
      expect(locked.status).toBe(429);
      // ...and its owner gets back in from a known device.
      const back = await r.handler(
        withDevice(req(r.path, { username: 'victim', password: PASSWORD }, proxy), device),
      );
      expect(back.status).toBe(200);
    });

    it('parallel wrong guesses cannot outrun the account budget', async () => {
      await makeUser('par');
      const res = await Promise.all(
        Array.from({ length: 40 }, (_, i) =>
          r.handler(req(r.path, { username: 'par', password: `wrong${i}` }, `198.51.100.${i}`)),
        ),
      );
      const counts = { 401: 0, 429: 0, other: 0 };
      for (const x of res) {
        if (x.status === 401) counts[401] += 1;
        else if (x.status === 429) counts[429] += 1;
        else counts.other += 1;
      }
      expect(counts[401]).toBeLessThanOrEqual(5);
      expect(counts[429]).toBe(40 - counts[401]);
      expect(counts.other).toBe(0);
    });

    it('a successful sign-in resets the account counter', async () => {
      await makeUser('bea');
      for (let i = 0; i < 4; i++) {
        await r.handler(req(r.path, { username: 'bea', password: 'wrong-pw' }));
      }
      const ok = await r.handler(req(r.path, { username: 'bea', password: PASSWORD }));
      expect(ok.status).toBe(200);
      for (let i = 0; i < 4; i++) {
        const res = await r.handler(req(r.path, { username: 'bea', password: 'wrong-pw' }));
        expect(res.status).toBe(401);
      }
    });

    it('locks a client IP that sprays usernames', async () => {
      process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
      for (let i = 0; i < 3; i++) {
        await r.handler(req(r.path, { username: `nobody${i}`, password: 'wrong-pw' }));
      }
      const blocked = await r.handler(req(r.path, { username: 'nobody9', password: 'x' }));
      expect(blocked.status).toBe(429);
      const elsewhere = await r.handler(
        req(r.path, { username: 'nobody9', password: 'x' }, '198.51.100.4'),
      );
      expect(elsewhere.status).toBe(401);
    });

    it('400s an over-long username before any hashing or limiter work', async () => {
      const res = await r.handler(req(r.path, { username: 'a'.repeat(321), password: 'x' }));
      expect(res.status).toBe(400);
      const ok = await r.handler(req(r.path, { username: 'a'.repeat(320), password: 'x' }));
      expect(ok.status).toBe(401);
    });

    it('400s an over-long password', async () => {
      await makeUser('cy');
      const res = await r.handler(req(r.path, { username: 'cy', password: LONG }));
      expect(res.status).toBe(400);
    });
  });
}

const totpRoutes = [
  { name: 'web', login: webLogin, loginPath: '/api/auth/login', totp: webLoginTotp },
  {
    name: 'mobile',
    login: mobileLogin,
    loginPath: '/api/mobile/auth/login',
    totp: mobileLoginTotp,
  },
] as const;

for (const r of totpRoutes) {
  describe(`${r.name} TOTP guess cap`, () => {
    async function setup(username: string) {
      // Leave the account budget out of the way: this tests the challenge cap.
      process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT = '100';
      process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '100';
      const u = await makeUser(username);
      const secret = generateSecret();
      await updateUser(u.id, {
        totpSecretEncrypted: encryptSecret(secret),
        totpEnabledAt: new Date(),
      });
      const first = await r.login(req(r.loginPath, { username, password: PASSWORD }));
      const { challengeToken } = (await first.json()) as { challengeToken: string };
      const code = new TOTP({
        secret: Secret.fromBase32(secret),
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      }).generate();
      const wrong = code === '000000' ? '111111' : '000000';
      return { challengeToken, code, wrong };
    }

    it('5 wrong codes kill the challenge, the right code is then refused', async () => {
      const { challengeToken, code, wrong } = await setup(`dee-${r.name}`);
      for (let i = 0; i < 5; i++) {
        const res = await r.totp(req(`${r.loginPath}/totp`, { challengeToken, code: wrong }));
        expect(res.status).toBe(401);
      }
      const res = await r.totp(req(`${r.loginPath}/totp`, { challengeToken, code }));
      expect(res.status).toBe(401);
      const body = (await res.json()) as { message: string };
      expect(body.message).toMatch(/sign in again/i);
    });

    it('TOTP guesses are capped per account across IPs', async () => {
      const { wrong } = await setup(`tia-${r.name}`);
      delete process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT;
      const username = `tia-${r.name}`;
      let wrongAccepted = 0;
      for (let i = 0; i < 12; i++) {
        const ip = `198.51.100.${50 + i}`;
        const login = await r.login(req(r.loginPath, { username, password: PASSWORD }, ip));
        if (login.status !== 200) continue;
        const { challengeToken } = (await login.json()) as { challengeToken: string };
        const res = await r.totp(req(`${r.loginPath}/totp`, { challengeToken, code: wrong }, ip));
        if (res.status === 401) wrongAccepted += 1;
      }
      // One account-wide budget (5), however many IPs the guesses come from.
      expect(wrongAccepted).toBeLessThanOrEqual(5);
      const fresh = await r.login(
        req(r.loginPath, { username, password: PASSWORD }, '198.51.100.99'),
      );
      expect(fresh.status).toBe(429);
    });

    it('wrong codes count against the account budget too', async () => {
      const { challengeToken, wrong } = await setup(`eli-${r.name}`);
      process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT = '2';
      for (let i = 0; i < 2; i++) {
        await r.totp(req(`${r.loginPath}/totp`, { challengeToken, code: wrong }));
      }
      const res = await r.totp(req(`${r.loginPath}/totp`, { challengeToken, code: wrong }));
      expect(res.status).toBe(429);
    });
  });
}

describe('mobile change-password rate limit', () => {
  it('429s an IP that keeps posting bad change tokens', async () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    for (let i = 0; i < 3; i++) {
      const res = await mobileChangePassword(
        req('/api/mobile/auth/change-password', { changeToken: 'bogus', newPassword: 'abcdefgh1' }),
      );
      expect(res.status).toBe(401);
    }
    const res = await mobileChangePassword(
      req('/api/mobile/auth/change-password', { changeToken: 'bogus', newPassword: 'abcdefgh1' }),
    );
    await expect429(res, 'POST /api/mobile/auth/change-password 429');
  });

  it('400s an over-long new password', async () => {
    const res = await mobileChangePassword(
      req('/api/mobile/auth/change-password', { changeToken: 'bogus', newPassword: LONG }),
    );
    expect(res.status).toBe(400);
  });
});

describe('register-first-admin', () => {
  it('400s an over-long password (web + mobile)', async () => {
    for (const [handler, path] of [
      [webRegister, '/api/auth/register-first-admin'],
      [mobileRegister, '/api/mobile/auth/register-first-admin'],
    ] as const) {
      const res = await handler(req(path, { email: 'owner@example.com', password: LONG }));
      expect(res.status).toBe(400);
    }
  });

  it('429s an IP that keeps hitting it after setup', async () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '2';
    await makeUser('first');
    for (let i = 0; i < 2; i++) {
      const res = await mobileRegister(
        req('/api/mobile/auth/register-first-admin', {
          email: 'x@example.com',
          password: PASSWORD,
        }),
      );
      expect(res.status).toBe(409);
    }
    const res = await webRegister(
      req('/api/auth/register-first-admin', { email: 'x@example.com', password: PASSWORD }),
    );
    expect(res.status).toBe(429);
  });
});

describe('other password-accepting routes cap the length', () => {
  function cookieReq(token: string, body: unknown): Request {
    return withCookiesShim(
      new Request('http://localhost/api/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `bookkeeprr_session=${token}` },
        body: JSON.stringify(body),
      }),
    );
  }

  it('web change-password, user create and reset-password 400 a 1025-char password', async () => {
    const admin = await makeUser('boss', { admin: true });
    const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
    const target = await makeUser('target');

    const change = await webChangePassword(
      cookieReq(s.token, { currentPassword: LONG, newPassword: 'newpassword12' }),
    );
    expect(change.status).toBe(400);
    const change2 = await webChangePassword(
      cookieReq(s.token, { currentPassword: PASSWORD, newPassword: LONG }),
    );
    expect(change2.status).toBe(400);
    const create = await createUser(
      cookieReq(s.token, { username: 'newbie', password: LONG, role: 'user' }),
    );
    expect(create.status).toBe(400);
    const reset = await resetPassword(cookieReq(s.token, { newPassword: LONG }), {
      params: Promise.resolve({ id: String(target.id) }),
    });
    expect(reset.status).toBe(400);
  });
});

describe('current-password checks on signed-in routes are rate limited', () => {
  function cookieReq(token: string, body: unknown, method = 'POST'): Request {
    return withCookiesShim(
      new Request('http://localhost/api/x', {
        method,
        headers: {
          'content-type': 'application/json',
          cookie: `bookkeeprr_session=${token}`,
          'x-bookkeeprr-peer': '203.0.113.7',
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it('change-password: wrong current passwords are throttled (403 then 429)', async () => {
    const u = await makeUser('chg');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await webChangePassword(
        cookieReq(s.token, { currentPassword: `wrong${i}`, newPassword: 'newpassword12' }),
      );
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([403, 403, 403, 403, 403]);
    expect(statuses[5]).toBe(429);
    // Even the right one is refused while locked out.
    const right = await webChangePassword(
      cookieReq(s.token, { currentPassword: PASSWORD, newPassword: 'newpassword12' }),
    );
    await expect429(right, 'POST /api/auth/change-password 429');
  });

  it('delete-account: wrong current passwords are throttled too', async () => {
    const u = await makeUser('del');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await deleteMe(cookieReq(s.token, { currentPassword: `wrong${i}` }, 'DELETE'));
      statuses.push(res.status);
    }
    expect(statuses[5]).toBe(429);
  });
});

describe('signed-in users can still confirm their password during an attack', () => {
  /** Someone else locks the account by guessing at the sign-in form. */
  async function lockOut(username: string): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await webLogin(req('/api/auth/login', { username, password: 'wrong-pw' }, '203.0.113.66'));
    }
    const locked = await webLogin(req('/api/auth/login', { username, password: PASSWORD }));
    expect(locked.status).toBe(429);
  }

  function sessionReq(token: string, body: unknown, method = 'POST'): Request {
    return withCookiesShim(
      new Request('http://localhost/api/x', {
        method,
        headers: {
          'content-type': 'application/json',
          // A session from before known-device cookies existed: no device cookie.
          cookie: `bookkeeprr_session=${token}`,
          'x-bookkeeprr-peer': '198.51.100.9',
        },
        body: JSON.stringify(body),
      }),
    );
  }

  function bearerReq(token: string, body: unknown, method = 'POST'): Request {
    return withCookiesShim(
      new Request('http://localhost/api/x', {
        method,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          'x-bookkeeprr-peer': '198.51.100.9',
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it('change-password works from an existing session while the account is locked', async () => {
    const u = await makeUser('lockchg');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    await lockOut('lockchg');
    const res = await webChangePassword(
      sessionReq(s.token, { currentPassword: PASSWORD, newPassword: 'a-new-password-1' }),
    );
    expect(res.status).toBe(200);
  });

  it('disabling 2FA works from a mobile Bearer token while the account is locked', async () => {
    const u = await makeUser('locktotp');
    await updateUser(u.id, {
      totpEnabledAt: new Date(),
      totpSecretEncrypted: encryptSecret(generateSecret()),
    });
    const issued = await issueMobileToken(u.id);
    await lockOut('locktotp');
    const res = await disableTotp(
      bearerReq(issued.token, { password: PASSWORD }, 'DELETE') as Parameters<
        typeof disableTotp
      >[0],
    );
    expect(res.status).toBe(200);
    expect((await getUser(u.id))?.totpEnabledAt).toBeNull();
  });

  it('delete-account works from an existing session while the account is locked', async () => {
    const u = await makeUser('lockdel');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    await lockOut('lockdel');
    const res = await deleteMe(sessionReq(s.token, { currentPassword: PASSWORD }, 'DELETE'));
    expect(res.status).toBe(200);
  });

  it('a signed-in session has its own small budget: wrong passwords still lock it', async () => {
    const u = await makeUser('lockown');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    await lockOut('lockown');
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await webChangePassword(
        sessionReq(s.token, { currentPassword: `wrong${i}`, newPassword: 'a-new-password-1' }),
      );
      statuses.push(res.status);
    }
    expect(statuses).toEqual([403, 403, 403, 403, 403, 429]);
  });
});

describe('client IP for rate limiting', () => {
  function ipReq(peer: string | null, xff: string | null = null): Request {
    const headers: Record<string, string> = {};
    if (peer !== null) headers['x-bookkeeprr-peer'] = peer;
    if (xff !== null) headers['x-forwarded-for'] = xff;
    return new Request('http://localhost/api/auth/login', { method: 'POST', headers });
  }

  it('is the TCP peer; a client-sent X-Forwarded-For is ignored without trusted proxies', async () => {
    expect(await signInClientIp(ipReq('203.0.113.7', '1.1.1.1, 9.9.9.9'))).toBe('203.0.113.7');
    expect(await signInClientIp(ipReq(null, '1.1.1.1'))).toBeNull();
  });

  it('behind a trusted proxy, takes the rightmost untrusted forwarded entry', async () => {
    await forwardAuthConfigSetting.set({
      enabled: false,
      trustedProxies: ['10.0.0.0/8'],
      userHeader: 'Remote-User',
      emailHeader: 'Remote-Email',
      groupsHeader: 'Remote-Groups',
      autoCreateUsers: true,
      allowedGroups: [],
      adminGroups: [],
    });
    expect(await signInClientIp(ipReq('10.1.2.3', '9.9.9.9, 203.0.113.7, 10.0.0.2'))).toBe(
      '203.0.113.7',
    );
    expect(await signInClientIp(ipReq('10.0.0.2'))).toBe('10.0.0.2');
  });

  it('rotating X-Forwarded-For from a direct client does not dodge the IP budget', async () => {
    process.env.BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP = '3';
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await webLogin(
        new Request('http://localhost/api/auth/login', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-bookkeeprr-peer': '203.0.113.50',
            'x-forwarded-for': `198.51.100.${i}`,
          },
          body: JSON.stringify({ username: `nobody${i}`, password: 'wrong-password' }),
        }),
      );
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  });
});
