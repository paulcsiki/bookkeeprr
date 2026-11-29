/**
 * Edge cases of the native mobile sign-in routes that the first round of
 * tests did not pin down: SSO-only and the break-glass env var, disabled
 * users on change-password, and a temporary-password browser session poking
 * the anonymous mobile routes.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, getUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { oidcConfigSetting } from '@/server/db/settings/oidc';
import { firstRunCompleteSetting } from '@/server/db/settings/first-run';
import { signPasswordChangeToken } from '@/server/auth/password-change-token';
import { countMobileTokensForUser, validateBearerToken } from '@/server/mobile/tokens';
import { withCookiesShim } from '../../helpers/cookies-shim';
import { proxy } from '@/proxy';
import { POST as mobileLogin } from '@/app/api/mobile/auth/login/route';
import { POST as mobileLoginTotp } from '@/app/api/mobile/auth/login/totp/route';
import { POST as mobileChangePassword } from '@/app/api/mobile/auth/change-password/route';
import { POST as mobileRegister } from '@/app/api/mobile/auth/register-first-admin/route';
import { POST as webChangePassword } from '@/app/api/auth/change-password/route';

let h: SeedHandle;
const PASSWORD = 'hunter22-correct';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
  delete process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN;
});

function jsonReq(path: string, body: unknown, cookie?: string): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(cookie !== undefined ? { cookie: `bookkeeprr_session=${cookie}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function makeUser(username: string, temp = false) {
  return insertUser({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role: 'user',
    mustChangePassword: temp,
  });
}

async function ssoOnly(): Promise<void> {
  await oidcConfigSetting.set({
    enabled: true,
    issuer: 'https://idp.example.com/',
    clientId: 'cid',
    clientSecret: 'sec',
    scopes: ['openid'],
    buttonLabel: 'Sign in with SSO',
    usernameClaim: 'preferred_username',
    emailClaim: 'email',
    groupsClaim: 'groups',
    allowedGroups: [],
    adminGroups: [],
    autoCreateUsers: true,
    localLoginDisabled: true,
  });
}

async function changeTokenFor(username: string): Promise<string> {
  const res = await mobileLogin(
    jsonReq('/api/mobile/auth/login', { username, password: PASSWORD }),
  );
  return ((await res.json()) as { changeToken: string }).changeToken;
}

describe('POST /api/mobile/auth/change-password in SSO-only mode', () => {
  it('403s even with a valid change token and changes nothing', async () => {
    const u = await makeUser('sso-temp', true);
    const changeToken = await changeTokenFor('sso-temp');
    await ssoOnly();
    const res = await mobileChangePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toMatch(/single sign-on/);
    const after = await getUser(u.id);
    expect(after?.mustChangePassword).toBe(true);
    expect(await verifyPassword(PASSWORD, after!.passwordHash!)).toBe(true);
    expect(await countMobileTokensForUser(u.id)).toBe(0);
  });
});

describe('change-password refuses a disabled user', () => {
  it('mobile: a change token issued before the account was disabled is refused', async () => {
    const u = await makeUser('soon-off', true);
    const changeToken = await changeTokenFor('soon-off');
    await updateUser(u.id, { disabled: true });
    const res = await mobileChangePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(res.status).toBe(401);
    expect((await getUser(u.id))?.mustChangePassword).toBe(true);
    expect(await countMobileTokensForUser(u.id)).toBe(0);
  });

  it('mobile: refused even with a freshly signed token for the disabled user', async () => {
    const u = await makeUser('off-now', true);
    await updateUser(u.id, { disabled: true });
    const changeToken = await signPasswordChangeToken(u.id, (await getUser(u.id))!.passwordHash!);
    const res = await mobileChangePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(res.status).toBe(401);
  });

  it('web: a disabled user’s session cannot change the password', async () => {
    const u = await makeUser('web-off', true);
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    await updateUser(u.id, { disabled: true });
    const res = await webChangePassword(
      withCookiesShim(
        jsonReq('/api/auth/change-password', { newPassword: 'brand-new-pw' }, s.token),
      ),
    );
    expect(res.status).toBe(401);
    expect(await verifyPassword(PASSWORD, (await getUser(u.id))!.passwordHash!)).toBe(true);
  });
});

describe('break-glass BOOKKEEPRR_ALLOW_LOCAL_LOGIN on the mobile routes', () => {
  it('SSO-only blocks mobile password sign-in until the env var is set', async () => {
    const u = await makeUser('ops');
    await ssoOnly();
    const blocked = await mobileLogin(
      jsonReq('/api/mobile/auth/login', { username: 'ops', password: PASSWORD }),
    );
    expect(blocked.status).toBe(403);

    process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN = '1';
    const res = await mobileLogin(
      jsonReq('/api/mobile/auth/login', { username: 'ops', password: PASSWORD }),
    );
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    expect(await validateBearerToken(token)).toBe(u.id);
  });

  it('also lets a temporary-password user finish choosing a password', async () => {
    await makeUser('ops-temp', true);
    await ssoOnly();
    process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN = 'true';
    const changeToken = await changeTokenFor('ops-temp');
    const res = await mobileChangePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(res.status).toBe(200);
  });
});

describe('a temporary-password browser session on the mobile sign-in routes', () => {
  let tempId: number;
  let cookie: string;

  beforeEach(async () => {
    await makeUser('admin');
    await firstRunCompleteSetting.set(true);
    const temp = await makeUser('temp-browser', true);
    tempId = temp.id;
    cookie = (await createSession({ userId: temp.id, userAgent: null, ipAddress: null })).token;
  });

  const cases = [
    {
      path: '/api/mobile/auth/login',
      handler: mobileLogin,
      body: { username: 'x', password: 'y' },
    },
    {
      path: '/api/mobile/auth/login/totp',
      handler: mobileLoginTotp,
      body: { challengeToken: 'not-a-token', code: '123456' },
    },
    {
      path: '/api/mobile/auth/change-password',
      handler: mobileChangePassword,
      body: { changeToken: 'not-a-token', newPassword: 'brand-new-pw' },
    },
    {
      path: '/api/mobile/auth/register-first-admin',
      handler: mobileRegister,
      body: { email: 'evil@example.com', password: 'brand-new-pw' },
    },
  ] as const;

  for (const c of cases) {
    it(`${c.path}: the cookie grants nothing`, async () => {
      // The proxy lets the anonymous route through (it is pre-auth)...
      const gate = await proxy(
        new NextRequest(`http://localhost${c.path}`, {
          method: 'POST',
          headers: { cookie: `bookkeeprr_session=${cookie}` },
        }),
      );
      expect([200, 403]).toContain(gate.status);
      // ...and the handler ignores the session: no token, no cookie, no change.
      const res = await c.handler(jsonReq(c.path, c.body, cookie));
      expect([400, 401, 409]).toContain(res.status);
      expect(res.headers.get('set-cookie')).toBeNull();
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.token).toBeUndefined();
      expect(body.changeToken).toBeUndefined();
      const after = await getUser(tempId);
      expect(after?.mustChangePassword).toBe(true);
      expect(await verifyPassword(PASSWORD, after!.passwordHash!)).toBe(true);
      expect(await countMobileTokensForUser(tempId)).toBe(0);
    });
  }
});
