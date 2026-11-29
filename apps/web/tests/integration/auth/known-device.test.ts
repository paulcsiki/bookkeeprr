/**
 * Known-device tokens end to end: issued after a full sign-in (web cookie,
 * mobile body), honoured while the account is locked, never for another user
 * or when forged, and revoked by a password change/reset and by sign out
 * everywhere (the device that asked keeps a fresh one).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertOidcUser, insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { generateSecret, encryptSecret } from '@/server/auth/totp';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { withCookiesShim } from '../../helpers/cookies-shim';
import { POST as webLogin } from '@/app/api/auth/login/route';
import { POST as webLoginTotp } from '@/app/api/auth/login/totp/route';
import { POST as mobileLogin } from '@/app/api/mobile/auth/login/route';
import { POST as mobileLoginTotp } from '@/app/api/mobile/auth/login/totp/route';
import { POST as mobileChangePassword } from '@/app/api/mobile/auth/change-password/route';
import { POST as webChangePassword } from '@/app/api/auth/change-password/route';
import { POST as logoutAll } from '@/app/api/auth/logout/all/route';
import { POST as webRegisterFirstAdmin } from '@/app/api/auth/register-first-admin/route';
import { POST as mobileRegisterFirstAdmin } from '@/app/api/mobile/auth/register-first-admin/route';
import { GET as webMe } from '@/app/api/auth/me/route';
import { GET as mobileMe } from '@/app/api/mobile/me/route';
import { POST as pairCode } from '@/app/api/mobile/pair-code/route';
import { POST as exchange } from '@/app/api/mobile/exchange/route';
import { issueMobileToken, rotateRefreshToken } from '@/server/mobile/tokens';
import { signKnownDeviceToken, stableDeviceId } from '@/server/auth/known-device';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';
const ATTACKER = '203.0.113.66';
const HOME = '198.51.100.4';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});
afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

function req(path: string, body: unknown, ip = HOME, headers: Record<string, string> = {}) {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bookkeeprr-peer': ip, ...headers },
    body: JSON.stringify(body),
  });
}

function webDevice(token: string): Record<string, string> {
  return { cookie: `bookkeeprr_device=${token}` };
}
function mobileDevice(token: string): Record<string, string> {
  return { 'x-bookkeeprr-device': token };
}

function deviceCookie(res: Response): string | undefined {
  return res.headers.getSetCookie().find((c) => c.startsWith('bookkeeprr_device='));
}
function cookieToken(res: Response): string {
  const c = deviceCookie(res);
  if (!c) throw new Error('no known-device cookie');
  return c.split(';')[0]!.slice('bookkeeprr_device='.length);
}

async function makeUser(username: string) {
  return insertUser({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role: 'user',
    mustChangePassword: false,
  });
}

async function lockOut(username: string, login = webLogin, path = '/api/auth/login') {
  for (let i = 0; i < 5; i++) {
    await login(req(path, { username, password: `guess${i}` }, ATTACKER));
  }
  const locked = await login(req(path, { username, password: PASSWORD }, HOME));
  expect(locked.status).toBe(429);
}

describe('issuing', () => {
  it('web first-admin registration sets the cookie, honoured while the account is locked', async () => {
    const res = await webRegisterFirstAdmin(
      req('/api/auth/register-first-admin', { email: 'owner@example.com', password: PASSWORD }),
    );
    expect(res.status).toBe(201);
    const c = deviceCookie(res)!;
    expect(c).toContain('HttpOnly');
    expect(c).toContain('Path=/api/auth');
    await lockOut('owner@example.com');
    const ok = await webLogin(
      req(
        '/api/auth/login',
        { username: 'owner@example.com', password: PASSWORD },
        HOME,
        webDevice(cookieToken(res)),
      ),
    );
    expect(ok.status).toBe(200);
  });

  it('mobile first-admin registration returns knownDeviceToken, honoured while locked', async () => {
    const res = await mobileRegisterFirstAdmin(
      req('/api/mobile/auth/register-first-admin', {
        email: 'owner@example.com',
        password: PASSWORD,
      }),
    );
    expect(res.status).toBe(201);
    const { knownDeviceToken } = (await res.json()) as { knownDeviceToken?: string };
    expect(typeof knownDeviceToken).toBe('string');
    await lockOut('owner@example.com', mobileLogin, '/api/mobile/auth/login');
    const ok = await mobileLogin(
      req(
        '/api/mobile/auth/login',
        { username: 'owner@example.com', password: PASSWORD },
        HOME,
        mobileDevice(knownDeviceToken!),
      ),
    );
    expect(ok.status).toBe(200);
  });

  it('web login sets an HttpOnly, SameSite=Lax cookie scoped to /api/auth (Secure on HTTPS)', async () => {
    await makeUser('ann');
    const res = await webLogin(req('/api/auth/login', { username: 'ann', password: PASSWORD }));
    expect(res.status).toBe(200);
    const c = deviceCookie(res)!;
    expect(c).toContain('HttpOnly');
    expect(c).toContain('SameSite=Lax');
    expect(c).toContain('Path=/api/auth');
    expect(c).toMatch(/Max-Age=\d+/);
    const https = await webLogin(
      req('/api/auth/login', { username: 'ann', password: PASSWORD }, HOME, {
        'x-forwarded-proto': 'https',
      }),
    );
    expect(deviceCookie(https)).toContain('Secure');
  });

  it('a wrong password or a pending second factor issues nothing', async () => {
    const u = await makeUser('ben');
    const bad = await webLogin(req('/api/auth/login', { username: 'ben', password: 'nope-nope' }));
    expect(deviceCookie(bad)).toBeUndefined();
    await updateUser(u.id, {
      totpSecretEncrypted: encryptSecret(generateSecret()),
      totpEnabledAt: new Date(),
    });
    const pending = await webLogin(req('/api/auth/login', { username: 'ben', password: PASSWORD }));
    expect(deviceCookie(pending)).toBeUndefined();
    const mobile = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'ben', password: PASSWORD }),
    );
    expect(((await mobile.json()) as Record<string, unknown>).knownDeviceToken).toBeUndefined();
  });

  it('the TOTP step issues it once both factors pass (web cookie + mobile body)', async () => {
    const u = await makeUser('cy');
    const secret = generateSecret();
    await updateUser(u.id, {
      totpSecretEncrypted: encryptSecret(secret),
      totpEnabledAt: new Date(),
    });
    const code = (timestamp = Date.now()) =>
      new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate({
        timestamp,
      });

    const w1 = await webLogin(req('/api/auth/login', { username: 'cy', password: PASSWORD }));
    const { challengeToken: wc } = (await w1.json()) as { challengeToken: string };
    const w2 = await webLoginTotp(
      req('/api/auth/login/totp', { challengeToken: wc, code: code() }),
    );
    expect(w2.status).toBe(200);
    expect(deviceCookie(w2)).toBeDefined();

    const m1 = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'cy', password: PASSWORD }),
    );
    const { challengeToken: mc } = (await m1.json()) as { challengeToken: string };
    // The current code was just spent on the web and cannot be replayed; the
    // next step's code is inside the verifier window.
    const m2 = await mobileLoginTotp(
      req('/api/mobile/auth/login/totp', { challengeToken: mc, code: code(Date.now() + 30_000) }),
    );
    expect(m2.status).toBe(200);
    expect(typeof ((await m2.json()) as { knownDeviceToken?: string }).knownDeviceToken).toBe(
      'string',
    );
  });

  it('a known device also gets through the TOTP step while the account is locked', async () => {
    const u = await makeUser('dee');
    const secret = generateSecret();
    // Sign in once without 2FA to get the device token, then turn 2FA on.
    const first = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'dee', password: PASSWORD }),
    );
    const device = ((await first.json()) as { knownDeviceToken: string }).knownDeviceToken;
    await updateUser(u.id, {
      totpSecretEncrypted: encryptSecret(secret),
      totpEnabledAt: new Date(),
    });
    await lockOut('dee', mobileLogin, '/api/mobile/auth/login');
    const m1 = await mobileLogin(
      req(
        '/api/mobile/auth/login',
        { username: 'dee', password: PASSWORD },
        HOME,
        mobileDevice(device),
      ),
    );
    expect(m1.status).toBe(200);
    const { challengeToken } = (await m1.json()) as { challengeToken: string };
    const code = new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate();
    const unknown = await mobileLoginTotp(
      req('/api/mobile/auth/login/totp', { challengeToken, code }),
    );
    expect(unknown.status).toBe(429);
    const known = await mobileLoginTotp(
      req('/api/mobile/auth/login/totp', { challengeToken, code }, HOME, mobileDevice(device)),
    );
    expect(known.status).toBe(200);
  });
});

describe('without a client IP (server started without the wrapper)', () => {
  function noIp(body: unknown, headers: Record<string, string> = {}): Request {
    return new Request('http://localhost/api/mobile/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  it('there is no shared lockout, and a known device gets past an account lockout', async () => {
    await makeUser('nia');
    await makeUser('ole');
    const first = await mobileLogin(noIp({ username: 'nia', password: PASSWORD }));
    const device = ((await first.json()) as { knownDeviceToken: string }).knownDeviceToken;
    for (let i = 0; i < 25; i++) {
      await mobileLogin(noIp({ username: i < 5 ? 'nia' : `x${i}`, password: 'wrong-pw' }));
    }
    // Other accounts are unaffected (no shared "no IP" bucket)...
    expect((await mobileLogin(noIp({ username: 'ole', password: PASSWORD }))).status).toBe(200);
    // ...the guessed-at account waits, unless it is a known device.
    expect((await mobileLogin(noIp({ username: 'nia', password: PASSWORD }))).status).toBe(429);
    const back = await mobileLogin(
      noIp({ username: 'nia', password: PASSWORD }, mobileDevice(device)),
    );
    expect(back.status).toBe(200);
  });
});

describe('rejecting', () => {
  it("another user's token does not lift the lockout", async () => {
    await makeUser('eve');
    await makeUser('fay');
    const other = await webLogin(req('/api/auth/login', { username: 'fay', password: PASSWORD }));
    await lockOut('eve');
    const res = await webLogin(
      req(
        '/api/auth/login',
        { username: 'eve', password: PASSWORD },
        HOME,
        webDevice(cookieToken(other)),
      ),
    );
    expect(res.status).toBe(429);
  });

  it('a forged token does not lift the lockout', async () => {
    await makeUser('gil');
    const first = await webLogin(req('/api/auth/login', { username: 'gil', password: PASSWORD }));
    const [hh, p, sig] = cookieToken(first).split('.');
    const forged = `${hh}.${p}.${sig!.slice(0, -2)}xx`;
    await lockOut('gil');
    const res = await webLogin(
      req('/api/auth/login', { username: 'gil', password: PASSWORD }, HOME, webDevice(forged)),
    );
    expect(res.status).toBe(429);
  });

  it('a known device has its own failure budget', async () => {
    await makeUser('hal');
    const first = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'hal', password: PASSWORD }),
    );
    const device = ((await first.json()) as { knownDeviceToken: string }).knownDeviceToken;
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await mobileLogin(
        req(
          '/api/mobile/auth/login',
          { username: 'hal', password: `typo${i}` },
          HOME,
          mobileDevice(device),
        ),
      );
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
  });
});

describe('revoking', () => {
  function cookieReq(sessionToken: string, body: unknown, extra = ''): Request {
    return withCookiesShim(
      new Request('http://localhost/api/auth/x', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `bookkeeprr_session=${sessionToken}${extra}`,
          'x-bookkeeprr-peer': HOME,
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it('a password change revokes old tokens; the device that changed it gets a fresh one', async () => {
    const u = await makeUser('ivy');
    const first = await webLogin(req('/api/auth/login', { username: 'ivy', password: PASSWORD }));
    const old = cookieToken(first);
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const NEW = 'brand-new-password-1';
    const changed = await webChangePassword(
      cookieReq(
        s.token,
        { currentPassword: PASSWORD, newPassword: NEW },
        `; bookkeeprr_device=${old}`,
      ),
    );
    expect(changed.status).toBe(200);
    const fresh = cookieToken(changed);
    for (let i = 0; i < 5; i++) {
      await webLogin(req('/api/auth/login', { username: 'ivy', password: `guess${i}` }, ATTACKER));
    }
    const withOld = await webLogin(
      req('/api/auth/login', { username: 'ivy', password: NEW }, HOME, webDevice(old)),
    );
    expect(withOld.status).toBe(429);
    const withFresh = await webLogin(
      req('/api/auth/login', { username: 'ivy', password: NEW }, HOME, webDevice(fresh)),
    );
    expect(withFresh.status).toBe(200);
  });

  it('an admin reset (or any signOutEverywhere) revokes every token of the user', async () => {
    const u = await makeUser('jon');
    const first = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'jon', password: PASSWORD }),
    );
    const device = ((await first.json()) as { knownDeviceToken: string }).knownDeviceToken;
    await signOutEverywhere(u.id, {}, { rotateCalendarFeed: true });
    await lockOut('jon', mobileLogin, '/api/mobile/auth/login');
    const res = await mobileLogin(
      req(
        '/api/mobile/auth/login',
        { username: 'jon', password: PASSWORD },
        HOME,
        mobileDevice(device),
      ),
    );
    expect(res.status).toBe(429);
  });

  it('sign out everywhere keeps the browser that asked known, nobody else', async () => {
    const u = await makeUser('kim');
    const a = cookieToken(
      await webLogin(req('/api/auth/login', { username: 'kim', password: PASSWORD })),
    );
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const out = await logoutAll(cookieReq(s.token, {}));
    expect(out.status).toBe(200);
    const kept = cookieToken(out);
    await lockOut('kim');
    const stale = await webLogin(
      req('/api/auth/login', { username: 'kim', password: PASSWORD }, HOME, webDevice(a)),
    );
    expect(stale.status).toBe(429);
    const ok = await webLogin(
      req('/api/auth/login', { username: 'kim', password: PASSWORD }, HOME, webDevice(kept)),
    );
    expect(ok.status).toBe(200);
  });

  it('the mobile forced change hands back a token that works', async () => {
    await insertUser({
      username: 'lou',
      passwordHash: await hashPassword(PASSWORD),
      role: 'user',
      mustChangePassword: true,
    });
    const login = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'lou', password: PASSWORD }),
    );
    const { changeToken } = (await login.json()) as { changeToken: string };
    const NEW = 'my-own-password-22';
    const done = await mobileChangePassword(
      req('/api/mobile/auth/change-password', { changeToken, newPassword: NEW }),
    );
    expect(done.status).toBe(200);
    const device = ((await done.json()) as { knownDeviceToken: string }).knownDeviceToken;
    await lockOut('lou', mobileLogin, '/api/mobile/auth/login');
    const res = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'lou', password: NEW }, HOME, mobileDevice(device)),
    );
    expect(res.status).toBe(200);
  });
});

describe('signed-in clients without a token get one', () => {
  function meReq(sessionToken: string, extraCookie = ''): Request {
    return withCookiesShim(
      new Request('http://localhost/api/auth/me', {
        headers: {
          cookie: `bookkeeprr_session=${sessionToken}${extraCookie}`,
          'x-bookkeeprr-peer': HOME,
        },
      }),
    );
  }
  function mobileMeReq(bearer: string, headers: Record<string, string> = {}): Request {
    return new Request('http://localhost/api/mobile/me', {
      headers: { authorization: `Bearer ${bearer}`, 'x-bookkeeprr-peer': HOME, ...headers },
    });
  }
  function didOf(token: string): string {
    return (
      JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { did: string }
    ).did;
  }

  it('GET /api/auth/me hands an existing web session a cookie that works during a lockout', async () => {
    const u = await makeUser('ida');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const me = await webMe(meReq(s.token));
    expect(me.status).toBe(200);
    const c = deviceCookie(me);
    expect(c).toMatch(/Path=\/api\/auth/);
    expect(c).toContain('HttpOnly');
    expect(c).toContain('Max-Age=');
    const device = cookieToken(me);
    await lockOut('ida');
    const res = await webLogin(
      req('/api/auth/login', { username: 'ida', password: PASSWORD }, HOME, webDevice(device)),
    );
    expect(res.status).toBe(200);
  });

  it('signs nothing once the browser has a valid cookie', async () => {
    const u = await makeUser('jo');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const device = cookieToken(await webMe(meReq(s.token)));
    const again = await webMe(meReq(s.token, `; bookkeeprr_device=${device}`));
    expect(deviceCookie(again)).toBeUndefined();
  });

  it('the same session always gets the same device (no fresh budget per call)', async () => {
    const u = await makeUser('kim');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const a = cookieToken(await webMe(meReq(s.token)));
    const b = cookieToken(await webMe(meReq(s.token)));
    expect(didOf(a)).toBe(didOf(b));
    const other = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    expect(didOf(cookieToken(await webMe(meReq(other.token))))).not.toBe(didOf(a));
  });

  it('follows the session\'s "keep me signed in" choice', async () => {
    const u = await makeUser('lee');
    const s = await createSession({
      userId: u.id,
      userAgent: null,
      ipAddress: null,
      remember: false,
    });
    expect(deviceCookie(await webMe(meReq(s.token)))).not.toContain('Max-Age');
  });

  it('an account without a local password gets none, nor does a signed-out probe', async () => {
    const u = await insertOidcUser({
      username: 'sso-only',
      role: 'user',
      oidcIssuer: 'https://idp.example',
      oidcSubject: 'sub-1',
      email: null,
    });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    expect(deviceCookie(await webMe(meReq(s.token)))).toBeUndefined();
    expect(deviceCookie(await webMe(meReq('not-a-session')))).toBeUndefined();
  });

  it('GET /api/mobile/me hands an older install a token that works during a lockout', async () => {
    const u = await makeUser('max');
    const issued = await issueMobileToken(u.id);
    const me = await mobileMe(mobileMeReq(issued.token));
    expect(me.status).toBe(200);
    const device = ((await me.json()) as { knownDeviceToken?: string }).knownDeviceToken;
    expect(device).toBeTruthy();
    await lockOut('max', mobileLogin, '/api/mobile/auth/login');
    const res = await mobileLogin(
      req(
        '/api/mobile/auth/login',
        { username: 'max', password: PASSWORD },
        HOME,
        mobileDevice(device!),
      ),
    );
    expect(res.status).toBe(200);
    // Once the app sends it back, nothing new is signed.
    const again = await mobileMe(mobileMeReq(issued.token, mobileDevice(device!)));
    expect(
      ((await again.json()) as { knownDeviceToken?: string }).knownDeviceToken,
    ).toBeUndefined();
  });

  async function meDevice(bearer: string, headers: Record<string, string> = {}) {
    return (
      (await (await mobileMe(mobileMeReq(bearer, headers))).json()) as {
        knownDeviceToken?: string;
      }
    ).knownDeviceToken;
  }

  it('each install gets its own device; asking again or a token refresh keeps it', async () => {
    const u = await makeUser('ned');
    const phone = await issueMobileToken(u.id);
    const tablet = await issueMobileToken(u.id);
    const a = (await meDevice(phone.token))!;
    const b = (await meDevice(tablet.token))!;
    expect(didOf(a)).not.toBe(didOf(b));
    // Asking again without sending it back yields the same device, no fresh budget.
    expect(didOf((await meDevice(phone.token))!)).toBe(didOf(a));
    // A refresh rotates the bearer token, not the install.
    const rotated = (await rotateRefreshToken(phone.refreshToken))!;
    expect(didOf((await meDevice(rotated.token))!)).toBe(didOf(a));
  });

  it('an install that did a full sign-in gets nothing (it keeps its own budget)', async () => {
    const u = await makeUser('ola');
    const first = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'ola', password: PASSWORD }),
    );
    const own = ((await first.json()) as { knownDeviceToken: string }).knownDeviceToken;
    const phone = await issueMobileToken(u.id);
    expect(await meDevice(phone.token, mobileDevice(own))).toBeUndefined();
  });

  it('an install holding the old per-user device token is moved to its own', async () => {
    const u = await makeUser('pia');
    const shared = await signKnownDeviceToken(u, {
      deviceId: await stableDeviceId(`mobile:${u.id}`),
    });
    const phone = await issueMobileToken(u.id);
    const fresh = (await meDevice(phone.token, mobileDevice(shared)))!;
    expect(fresh).toBeTruthy();
    expect(didOf(fresh)).not.toBe(didOf(shared));
    // Once it sends the per-install one, nothing new is signed.
    expect(await meDevice(phone.token, mobileDevice(fresh))).toBeUndefined();
  });
});

describe('opportunistic tokens share one budget per user', () => {
  function sessionReq(path: string, sessionToken: string, method = 'POST'): Request {
    return withCookiesShim(
      new Request(`http://localhost${path}`, {
        method,
        headers: { cookie: `bookkeeprr_session=${sessionToken}`, 'x-bookkeeprr-peer': ATTACKER },
      }),
    );
  }
  async function opportunisticMobileToken(sessionToken: string): Promise<string> {
    const pc = await pairCode(sessionReq('/api/mobile/pair-code', sessionToken));
    expect(pc.status).toBe(200);
    const { code } = (await pc.json()) as { code: string };
    const ex = await exchange(req('/api/mobile/exchange', { exchange_code: code }, ATTACKER));
    const { token } = (await ex.json()) as { token: string };
    const me = await mobileMe(
      new Request('http://localhost/api/mobile/me', {
        headers: { authorization: `Bearer ${token}`, 'x-bookkeeprr-peer': ATTACKER },
      }),
    );
    const { knownDeviceToken } = (await me.json()) as { knownDeviceToken?: string };
    expect(typeof knownDeviceToken).toBe('string');
    return knownDeviceToken!;
  }
  function changePasswordReq(sessionToken: string, current: string, device?: string): Request {
    return withCookiesShim(
      new Request('http://localhost/api/auth/change-password', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `bookkeeprr_session=${sessionToken}`,
          'x-bookkeeprr-peer': ATTACKER,
          ...(device !== undefined ? mobileDevice(device) : {}),
        },
        body: JSON.stringify({ currentPassword: current, newPassword: 'whatever-new-1' }),
      }),
    );
  }

  it('a stolen session looping pair-code -> exchange -> me gets one shared budget, then 429', async () => {
    const u = await makeUser('eve-target');
    await lockOut('eve-target');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const statuses: number[] = [];
    for (let round = 0; round < 4; round++) {
      const device = await opportunisticMobileToken(s.token);
      for (let i = 0; i < 5; i++) {
        const r = await webLogin(
          req(
            '/api/auth/login',
            { username: 'eve-target', password: `r${round}g${i}` },
            ATTACKER,
            mobileDevice(device),
          ),
        );
        statuses.push(r.status);
      }
    }
    expect(statuses.filter((st) => st === 401).length).toBeLessThanOrEqual(5);
    expect(statuses.slice(5).every((st) => st === 429)).toBe(true);
  });

  it('web /api/auth/me cookies of different sessions share it too', async () => {
    const u = await makeUser('eve-web');
    await lockOut('eve-web');
    const statuses: number[] = [];
    for (let round = 0; round < 3; round++) {
      const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
      const device = cookieToken(await webMe(sessionReq('/api/auth/me', s.token, 'GET')));
      for (let i = 0; i < 5; i++) {
        const r = await webLogin(
          req(
            '/api/auth/login',
            { username: 'eve-web', password: `r${round}g${i}` },
            ATTACKER,
            webDevice(device),
          ),
        );
        statuses.push(r.status);
      }
    }
    expect(statuses.filter((st) => st === 401).length).toBeLessThanOrEqual(5);
    expect(statuses.slice(5).every((st) => st === 429)).toBe(true);
  });

  it('confirming the current password with one adds no budget to the signed-in one', async () => {
    const u = await makeUser('eve-confirm');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const device = await opportunisticMobileToken(s.token);
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await webChangePassword(changePasswordReq(s.token, `bad${i}`, device))).status);
    }
    for (let i = 0; i < 3; i++) {
      statuses.push((await webChangePassword(changePasswordReq(s.token, `more${i}`))).status);
    }
    expect(statuses.filter((st) => st === 403).length).toBe(5);
    expect(statuses.slice(5).every((st) => st === 429)).toBe(true);
  });

  it('the owner with a device from a real sign-in still gets in during the lockout and the loop', async () => {
    const u = await makeUser('owner-real');
    const first = await mobileLogin(
      req('/api/mobile/auth/login', { username: 'owner-real', password: PASSWORD }),
    );
    const own = ((await first.json()) as { knownDeviceToken: string }).knownDeviceToken;
    await lockOut('owner-real');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    for (let round = 0; round < 2; round++) {
      const device = await opportunisticMobileToken(s.token);
      for (let i = 0; i < 5; i++) {
        await webLogin(
          req(
            '/api/auth/login',
            { username: 'owner-real', password: `r${round}g${i}` },
            ATTACKER,
            mobileDevice(device),
          ),
        );
      }
    }
    const res = await mobileLogin(
      req(
        '/api/mobile/auth/login',
        { username: 'owner-real', password: PASSWORD },
        HOME,
        mobileDevice(own),
      ),
    );
    expect(res.status).toBe(200);
  });

  it('two installs that each did a full sign-in keep separate budgets', async () => {
    await makeUser('two-phones');
    const login = (password: string, device?: string) =>
      mobileLogin(
        req(
          '/api/mobile/auth/login',
          { username: 'two-phones', password },
          HOME,
          device !== undefined ? mobileDevice(device) : {},
        ),
      );
    const phone = ((await (await login(PASSWORD)).json()) as { knownDeviceToken: string })
      .knownDeviceToken;
    const tablet = ((await (await login(PASSWORD)).json()) as { knownDeviceToken: string })
      .knownDeviceToken;
    for (let i = 0; i < 5; i++) await login(`typo${i}`, phone);
    expect((await login(PASSWORD, phone)).status).toBe(429);
    expect((await login(PASSWORD, tablet)).status).toBe(200);
  });

  it('sign out everywhere from a session alone hands back a token on the shared budget', async () => {
    const u = await makeUser('eve-out');
    await lockOut('eve-out');
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const out = await logoutAll(sessionReq('/api/auth/logout/all', s.token));
    const device = cookieToken(out);
    const s2 = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const other = await opportunisticMobileToken(s2.token);
    const statuses: number[] = [];
    for (const d of [device, other]) {
      for (let i = 0; i < 5; i++) {
        const r = await webLogin(
          req('/api/auth/login', { username: 'eve-out', password: `g${i}` }, ATTACKER, webDevice(d)),
        );
        statuses.push(r.status);
      }
    }
    expect(statuses.filter((st) => st === 401).length).toBe(5);
  });

  it('sign out everywhere from a known device keeps it a full device', async () => {
    const u = await makeUser('kept-full');
    const a = cookieToken(
      await webLogin(req('/api/auth/login', { username: 'kept-full', password: PASSWORD })),
    );
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const out = await logoutAll(
      withCookiesShim(
        new Request('http://localhost/api/auth/logout/all', {
          method: 'POST',
          headers: {
            cookie: `bookkeeprr_session=${s.token}; bookkeeprr_device=${a}`,
            'x-bookkeeprr-peer': HOME,
          },
        }),
      ),
    );
    const kept = cookieToken(out);
    await lockOut('kept-full');
    // Burn the shared opportunistic budget; the full device is unaffected.
    const s2 = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const opp = await opportunisticMobileToken(s2.token);
    for (let i = 0; i < 5; i++) {
      await webLogin(
        req('/api/auth/login', { username: 'kept-full', password: `g${i}` }, ATTACKER, webDevice(opp)),
      );
    }
    const ok = await webLogin(
      req('/api/auth/login', { username: 'kept-full', password: PASSWORD }, HOME, webDevice(kept)),
    );
    expect(ok.status).toBe(200);
  });
});
