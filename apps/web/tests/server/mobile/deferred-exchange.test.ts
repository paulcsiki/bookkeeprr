import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { getUser, insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { encryptSecret } from '@/server/auth/totp';
import { signChallengeToken } from '@/server/auth/totp-challenge';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { POST as totpPOST } from '@/app/api/auth/login/totp/route';
import { POST as changePasswordPOST } from '@/app/api/auth/change-password/route';
import { POST as exchangePOST } from '@/app/api/mobile/exchange/route';
import { ChangePasswordResponse, LoginSuccessResponse } from '@/server/openapi/schemas/auth';
import { expectShape } from '../../helpers/assert-spec';

const TEMP_PASSWORD = 'temporary-pass-1';
const NEW_PASSWORD = 'brand-new-password-2';
const RETURN_TO = 'bookkeeprr://auth/callback';

async function makeUser(mustChangePassword: boolean): Promise<number> {
  const u = await insertUser({
    username: 'alice',
    passwordHash: await hashPassword(TEMP_PASSWORD),
    role: 'user',
    mustChangePassword,
  });
  return u.id;
}

function jsonReq(url: string, body: unknown, cookie?: string): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie !== undefined) headers.cookie = cookie;
  return new Request(url, { method: 'POST', headers, body: JSON.stringify(body) });
}

function cookieFrom(res: Response): string {
  const c = res.headers.get('set-cookie');
  if (c === null) throw new Error('no set-cookie');
  return c.split(';')[0]!;
}

function extractExchangeCode(redirectUrl: string): string {
  const url = new URL(redirectUrl.replace('bookkeeprr://', 'http://placeholder/'));
  const code = url.searchParams.get('exchange');
  if (code === null) throw new Error(`no exchange param in ${redirectUrl}`);
  return code;
}

async function exchangeWorks(code: string): Promise<boolean> {
  const res = await exchangePOST(
    jsonReq('http://localhost/api/mobile/exchange', { exchange_code: code }),
  );
  return res.status === 200;
}

describe('temporary-password users in the mobile return_to flow', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
    process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars';
  });
  afterEach(() => {
    h.cleanup();
    delete process.env.BOOKKEEPRR_SESSION_SECRET;
  });

  it('login defers redirect_to while mustChangePassword, but still sets the cookie', async () => {
    await makeUser(true);
    const res = await loginPOST(
      jsonReq('http://localhost/api/auth/login', {
        username: 'alice',
        password: TEMP_PASSWORD,
        return_to: RETURN_TO,
      }),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(LoginSuccessResponse, res, 'POST /api/auth/login');
    expect(body.user.mustChangePassword).toBe(true);
    expect(body.redirect_to).toBeUndefined();
    expect(res.headers.get('set-cookie')).toContain('bookkeeprr_session=');
  });

  it('a no-JS form post does not 302 to the app while mustChangePassword', async () => {
    await makeUser(true);
    const res = await loginPOST(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          username: 'alice',
          password: TEMP_PASSWORD,
          return_to: RETURN_TO,
        }).toString(),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });

  it('login/totp rejects an invalid return_to with 400 before signing in', async () => {
    const id = await makeUser(false);
    const secret = new Secret({ size: 20 });
    await updateUser(id, {
      totpEnabledAt: new Date(),
      totpSecretEncrypted: encryptSecret(secret.base32),
    });
    const code = new TOTP({ secret, digits: 6, period: 30, algorithm: 'SHA1' }).generate();
    const res = await totpPOST(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await signChallengeToken((await getUser(id))!),
        code,
        return_to: 'https://attacker.example/cb',
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid return_to scheme' });
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('login/totp defers redirect_to while mustChangePassword', async () => {
    const id = await makeUser(true);
    const secret = new Secret({ size: 20 });
    await updateUser(id, {
      totpEnabledAt: new Date(),
      totpSecretEncrypted: encryptSecret(secret.base32),
    });
    const code = new TOTP({ secret, digits: 6, period: 30, algorithm: 'SHA1' }).generate();
    const res = await totpPOST(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await signChallengeToken((await getUser(id))!),
        code,
        return_to: RETURN_TO,
      }),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(LoginSuccessResponse, res, 'POST /api/auth/login/totp');
    expect(body.user.mustChangePassword).toBe(true);
    expect(body.redirect_to).toBeUndefined();
  });

  it('login then forced change-password with return_to yields a usable redirect_to', async () => {
    await makeUser(true);
    const login = await loginPOST(
      jsonReq('http://localhost/api/auth/login', {
        username: 'alice',
        password: TEMP_PASSWORD,
        return_to: RETURN_TO,
      }),
    );
    const res = await changePasswordPOST(
      jsonReq(
        'http://localhost/api/auth/change-password',
        { newPassword: NEW_PASSWORD, return_to: RETURN_TO },
        cookieFrom(login),
      ),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(ChangePasswordResponse, res, 'POST /api/auth/change-password');
    expect(body.ok).toBe(true);
    expect(body.redirect_to?.startsWith(`${RETURN_TO}?exchange=`)).toBe(true);
    expect(await exchangeWorks(extractExchangeCode(body.redirect_to!))).toBe(true);
  });

  it('change-password without return_to keeps the bare { ok: true } response', async () => {
    const id = await makeUser(true);
    const session = await createSession({ userId: id, userAgent: null, ipAddress: null });
    const res = await changePasswordPOST(
      jsonReq(
        'http://localhost/api/auth/change-password',
        { newPassword: NEW_PASSWORD },
        `bookkeeprr_session=${session.token}`,
      ),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('a voluntary change with return_to does not mint an exchange code', async () => {
    const id = await makeUser(false);
    const session = await createSession({ userId: id, userAgent: null, ipAddress: null });
    const res = await changePasswordPOST(
      jsonReq(
        'http://localhost/api/auth/change-password',
        { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD, return_to: RETURN_TO },
        `bookkeeprr_session=${session.token}`,
      ),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(ChangePasswordResponse, res, 'POST /api/auth/change-password');
    expect(body.redirect_to).toBeUndefined();
  });

  it('rejects a non-bookkeeprr return_to before changing the password', async () => {
    const id = await makeUser(true);
    const session = await createSession({ userId: id, userAgent: null, ipAddress: null });
    const res = await changePasswordPOST(
      jsonReq(
        'http://localhost/api/auth/change-password',
        { newPassword: NEW_PASSWORD, return_to: 'https://attacker.example/cb' },
        `bookkeeprr_session=${session.token}`,
      ),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid return_to scheme' });
    const user = await getUser(id);
    expect(user?.mustChangePassword).toBe(true);
    expect(await verifyPassword(TEMP_PASSWORD, user!.passwordHash!)).toBe(true);
  });

  it('change-password honours remember=false on the reissued cookie', async () => {
    const id = await makeUser(true);
    const session = await createSession({ userId: id, userAgent: null, ipAddress: null });
    const res = await changePasswordPOST(
      jsonReq(
        'http://localhost/api/auth/change-password',
        { newPassword: NEW_PASSWORD, remember: false },
        `bookkeeprr_session=${session.token}`,
      ),
    );
    expect(res.status).toBe(200);
    const reissued = res.headers.getSetCookie().find((c) => c.startsWith('bookkeeprr_session='));
    expect(reissued).toBeDefined();
    expect(reissued).not.toContain('Max-Age');
  });
});
