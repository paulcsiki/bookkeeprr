import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { getUser, insertUser, updateUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { encryptSecret } from '@/server/auth/totp';
import { signChallengeToken } from '@/server/auth/totp-challenge';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { POST as totpPOST } from '@/app/api/auth/login/totp/route';
import { POST as changePasswordPOST } from '@/app/api/auth/change-password/route';
import { getSessionByToken } from '@/server/db/sessions';
import { LoginSuccessResponse } from '@/server/openapi/schemas/auth';
import { expectShape } from '../../helpers/assert-spec';

const PASSWORD = 'hunter22-correct';

async function makeUser(): Promise<number> {
  const u = await insertUser({
    username: 'alice',
    passwordHash: await hashPassword(PASSWORD),
    role: 'user',
    mustChangePassword: false,
  });
  return u.id;
}

function jsonReq(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function sessionCookie(res: Response): string {
  // The response also sets the known-device cookie; look at the session one.
  const c = res.headers.getSetCookie().find((x) => x.startsWith('bookkeeprr_session='));
  if (c === undefined) throw new Error('no session set-cookie header');
  return c;
}

function deviceCookie(res: Response): string {
  const c = res.headers.getSetCookie().find((x) => x.startsWith('bookkeeprr_device='));
  if (c === undefined) throw new Error('no known-device set-cookie header');
  return c;
}

describe('POST /api/auth/login - remember', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('sets a persistent 30-day cookie by default', async () => {
    await makeUser();
    const res = await loginPOST(
      jsonReq('http://localhost/api/auth/login', { username: 'alice', password: PASSWORD }),
    );
    expect(res.status).toBe(200);
    await expectShape(LoginSuccessResponse, res, 'POST /api/auth/login');
    expect(sessionCookie(res)).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
  });

  it('sets a persistent cookie when remember is true', async () => {
    await makeUser();
    const res = await loginPOST(
      jsonReq('http://localhost/api/auth/login', {
        username: 'alice',
        password: PASSWORD,
        remember: true,
      }),
    );
    expect(sessionCookie(res)).toContain('Max-Age=');
  });

  it('sets a browser-session cookie (no Max-Age) when remember is false', async () => {
    await makeUser();
    const res = await loginPOST(
      jsonReq('http://localhost/api/auth/login', {
        username: 'alice',
        password: PASSWORD,
        remember: false,
      }),
    );
    expect(res.status).toBe(200);
    const c = sessionCookie(res);
    expect(c).not.toContain('Max-Age');
    expect(c).not.toContain('Expires');
    expect(c).toContain('HttpOnly');
    // The known-device cookie follows the same choice: no year-long cookie
    // on a browser the user asked not to be remembered on.
    const d = deviceCookie(res);
    expect(d).not.toContain('Max-Age');
    expect(d).not.toContain('Expires');
  });

  it('keeps the known-device cookie for a year when remembered', async () => {
    await makeUser();
    const res = await loginPOST(
      jsonReq('http://localhost/api/auth/login', { username: 'alice', password: PASSWORD }),
    );
    expect(deviceCookie(res)).toContain(`Max-Age=${365 * 24 * 60 * 60}`);
  });

  it('honours remember=false from a classic form post', async () => {
    await makeUser();
    const form = new URLSearchParams({ username: 'alice', password: PASSWORD, remember: 'false' });
    const res = await loginPOST(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: form.toString(),
      }),
    );
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).not.toContain('Max-Age');
  });
});

describe('POST /api/auth/login/totp - remember', () => {
  let h: SeedHandle;
  let secret: Secret;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
    process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars';
    secret = new Secret({ size: 20 });
  });
  afterEach(() => {
    h.cleanup();
    delete process.env.BOOKKEEPRR_SESSION_SECRET;
  });

  async function makeTotpUser(): Promise<number> {
    const id = await makeUser();
    await updateUser(id, {
      totpEnabledAt: new Date(),
      totpSecretEncrypted: encryptSecret(secret.base32),
    });
    return id;
  }

  function currentCode(): string {
    return new TOTP({ secret, digits: 6, period: 30, algorithm: 'SHA1' }).generate();
  }

  it('sets a persistent cookie by default', async () => {
    const id = await makeTotpUser();
    const res = await totpPOST(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await signChallengeToken((await getUser(id))!),
        code: currentCode(),
      }),
    );
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toContain('Max-Age=');
  });

  it('sets a browser-session cookie when remember is false', async () => {
    const id = await makeTotpUser();
    const res = await totpPOST(
      jsonReq('http://localhost/api/auth/login/totp', {
        challengeToken: await signChallengeToken((await getUser(id))!),
        code: currentCode(),
        remember: false,
      }),
    );
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).not.toContain('Max-Age');
    expect(deviceCookie(res)).not.toContain('Max-Age');
  });
});

describe('POST /api/auth/change-password - remember', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  function tokenOf(res: Response): string {
    const m = /bookkeeprr_session=([^;]+)/.exec(sessionCookie(res));
    if (m === null) throw new Error('no session token');
    return m[1]!;
  }

  async function signIn(remember: boolean): Promise<string> {
    await makeUser();
    const res = await loginPOST(
      jsonReq('http://localhost/api/auth/login', {
        username: 'alice',
        password: PASSWORD,
        remember,
      }),
    );
    expect(res.status).toBe(200);
    return tokenOf(res);
  }

  function changeReq(token: string, body: Record<string, unknown>): Request {
    return new Request('http://localhost/api/auth/change-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `bookkeeprr_session=${token}` },
      body: JSON.stringify({
        currentPassword: PASSWORD,
        newPassword: 'a-brand-new-pass-99',
        ...body,
      }),
    });
  }

  it('records the remember choice on the session', async () => {
    expect((await getSessionByToken(await signIn(false)))?.remember).toBe(false);
  });

  it('keeps a browser-session cookie when the body omits remember', async () => {
    const token = await signIn(false);
    const res = await changePasswordPOST(changeReq(token, {}));
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).not.toContain('Max-Age');
    expect(deviceCookie(res)).not.toContain('Max-Age');
    expect((await getSessionByToken(tokenOf(res)))?.remember).toBe(false);
  });

  it('keeps a persistent cookie when the body omits remember', async () => {
    const token = await signIn(true);
    const res = await changePasswordPOST(changeReq(token, {}));
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toContain('Max-Age=');
  });

  it('an explicit remember in the body wins', async () => {
    const token = await signIn(false);
    const res = await changePasswordPOST(changeReq(token, { remember: true }));
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toContain('Max-Age=');
    expect((await getSessionByToken(tokenOf(res)))?.remember).toBe(true);
  });
});
