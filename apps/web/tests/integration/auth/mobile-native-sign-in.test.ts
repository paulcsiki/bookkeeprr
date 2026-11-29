/**
 * Integration tests: the native mobile sign-in routes
 * (POST /api/mobile/auth/login, /change-password, /register-first-admin).
 * They return bearer tokens directly and never set a session cookie.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, getUser, updateUser } from '@/server/db/users';
import { hashPassword, verifyPassword } from '@/server/auth/password';
import { generateSecret, encryptSecret } from '@/server/auth/totp';
import { oidcConfigSetting } from '@/server/db/settings/oidc';
import { signChallengeToken } from '@/server/auth/totp-challenge';
import { validateBearerToken } from '@/server/mobile/tokens';
import { POST as login } from '@/app/api/mobile/auth/login/route';
import { POST as loginTotp } from '@/app/api/mobile/auth/login/totp/route';
import { POST as changePassword } from '@/app/api/mobile/auth/change-password/route';
import { POST as registerFirstAdmin } from '@/app/api/mobile/auth/register-first-admin/route';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';
import {
  LoginTotpChallengeResponse,
  MobileMustChangeResponse,
  MobileTokenResponse,
} from '@/server/openapi/schemas/auth';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
  delete process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN;
});

const PASSWORD = 'hunter22-correct';

function jsonReq(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function makeUser(username: string, extra: { mustChangePassword?: boolean } = {}) {
  return insertUser({
    username,
    email: username,
    passwordHash: await hashPassword(PASSWORD),
    role: 'user',
    mustChangePassword: extra.mustChangePassword ?? false,
  });
}

describe('POST /api/mobile/auth/login', () => {
  it('issues a usable bearer token and sets no cookie', async () => {
    const u = await makeUser('ann@example.com');
    const res = await login(
      jsonReq('/api/mobile/auth/login', { username: ' ANN@example.com ', password: PASSWORD }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    const body = await expectShape(MobileTokenResponse, res, 'POST /api/mobile/auth/login');
    expect(await validateBearerToken(body.token)).toBe(u.id);
  });

  it('401s a wrong password with the shared message', async () => {
    await makeUser('bob@example.com');
    const res = await login(
      jsonReq('/api/mobile/auth/login', { username: 'bob@example.com', password: 'nope' }),
    );
    expect(res.status).toBe(401);
    const body = await expectShape(MessageResponse, res, 'POST /api/mobile/auth/login 401');
    expect(body.message).toBe('Invalid username or password');
  });

  it('401s an unknown user and a disabled user', async () => {
    const u = await makeUser('cat@example.com');
    await updateUser(u.id, { disabled: true });
    for (const username of ['nobody@example.com', 'cat@example.com']) {
      const res = await login(jsonReq('/api/mobile/auth/login', { username, password: PASSWORD }));
      expect(res.status).toBe(401);
    }
  });

  it('asks for the second factor when TOTP is on', async () => {
    const u = await makeUser('dan@example.com');
    await updateUser(u.id, {
      totpSecretEncrypted: encryptSecret(generateSecret()),
      totpEnabledAt: new Date(),
    });
    const res = await login(
      jsonReq('/api/mobile/auth/login', { username: 'dan@example.com', password: PASSWORD }),
    );
    expect(res.status).toBe(200);
    await expectShape(LoginTotpChallengeResponse, res, 'POST /api/mobile/auth/login (totp)');
  });

  it('hands a temporary-password user a changeToken, not a token', async () => {
    await makeUser('eve@example.com', { mustChangePassword: true });
    const res = await login(
      jsonReq('/api/mobile/auth/login', { username: 'eve@example.com', password: PASSWORD }),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(
      MobileMustChangeResponse,
      res,
      'POST /api/mobile/auth/login (must change)',
    );
    expect((body as Record<string, unknown>).token).toBeUndefined();
  });

  it('403s when password sign-in is turned off (SSO only)', async () => {
    await makeUser('fay@example.com');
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
    const res = await login(
      jsonReq('/api/mobile/auth/login', { username: 'fay@example.com', password: PASSWORD }),
    );
    expect(res.status).toBe(403);
  });

  it('400s a malformed body', async () => {
    const res = await login(jsonReq('/api/mobile/auth/login', { username: '' }));
    expect(res.status).toBe(400);
  });
});

describe('POST /api/mobile/auth/change-password', () => {
  async function changeTokenFor(username: string): Promise<string> {
    const res = await login(jsonReq('/api/mobile/auth/login', { username, password: PASSWORD }));
    return ((await res.json()) as { changeToken: string }).changeToken;
  }

  it('sets the new password, clears the flag and issues tokens', async () => {
    const u = await makeUser('gil@example.com', { mustChangePassword: true });
    const changeToken = await changeTokenFor('gil@example.com');
    const res = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(
      MobileTokenResponse,
      res,
      'POST /api/mobile/auth/change-password',
    );
    expect(await validateBearerToken(body.token)).toBe(u.id);
    const after = await getUser(u.id);
    expect(after?.mustChangePassword).toBe(false);
    expect(await verifyPassword('brand-new-pw', after!.passwordHash!)).toBe(true);
  });

  it('cannot be replayed once used', async () => {
    await makeUser('hal@example.com', { mustChangePassword: true });
    const changeToken = await changeTokenFor('hal@example.com');
    const first = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(first.status).toBe(200);
    const again = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'another-pw-1' }),
    );
    expect(again.status).toBe(401);
  });

  it('rejects a TOTP challenge token in place of a change token', async () => {
    const u = await makeUser('ida@example.com', { mustChangePassword: true });
    const res = await changePassword(
      jsonReq('/api/mobile/auth/change-password', {
        changeToken: await signChallengeToken((await getUser(u.id))!),
        newPassword: 'brand-new-pw',
      }),
    );
    expect(res.status).toBe(401);
  });

  it('400s a password that fails the policy and changes nothing', async () => {
    const u = await makeUser('jo@example.com', { mustChangePassword: true });
    const changeToken = await changeTokenFor('jo@example.com');
    const res = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'short' }),
    );
    expect(res.status).toBe(400);
    expect((await getUser(u.id))?.mustChangePassword).toBe(true);
  });
});

describe('TOTP then choose password', () => {
  it('a temporary-password user with 2FA finishes via the change token', async () => {
    const u = await makeUser('kim@example.com', { mustChangePassword: true });
    const secret = generateSecret();
    await updateUser(u.id, {
      totpSecretEncrypted: encryptSecret(secret),
      totpEnabledAt: new Date(),
    });
    const first = await login(
      jsonReq('/api/mobile/auth/login', { username: 'kim@example.com', password: PASSWORD }),
    );
    const { challengeToken } = (await first.json()) as { challengeToken: string };
    const code = new TOTP({
      secret: Secret.fromBase32(secret),
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    }).generate();
    const second = await loginTotp(
      jsonReq('/api/mobile/auth/login/totp', { challengeToken, code }),
    );
    const { changeToken } = await expectShape(
      MobileMustChangeResponse,
      second,
      'POST /api/mobile/auth/login/totp (must change)',
    );
    const third = await changePassword(
      jsonReq('/api/mobile/auth/change-password', { changeToken, newPassword: 'brand-new-pw' }),
    );
    expect(third.status).toBe(200);
  });
});

describe('POST /api/mobile/auth/register-first-admin', () => {
  it('creates the admin and returns tokens while no users exist', async () => {
    const res = await registerFirstAdmin(
      jsonReq('/api/mobile/auth/register-first-admin', {
        email: 'owner@example.com',
        password: PASSWORD,
      }),
    );
    expect(res.status).toBe(201);
    expect(res.headers.get('set-cookie')).toBeNull();
    const body = await expectShape(
      MobileTokenResponse,
      res,
      'POST /api/mobile/auth/register-first-admin',
    );
    const userId = await validateBearerToken(body.token);
    const user = await getUser(userId!);
    expect(user?.role).toBe('admin');
    expect(user?.username).toBe('owner@example.com');
  });

  it('409s once any user exists', async () => {
    await makeUser('first@example.com');
    const res = await registerFirstAdmin(
      jsonReq('/api/mobile/auth/register-first-admin', {
        email: 'owner@example.com',
        password: PASSWORD,
      }),
    );
    expect(res.status).toBe(409);
  });

  it('400s a short password or a bad email', async () => {
    for (const body of [
      { email: 'owner@example.com', password: 'short' },
      { email: 'not-an-email', password: PASSWORD },
    ]) {
      const res = await registerFirstAdmin(jsonReq('/api/mobile/auth/register-first-admin', body));
      expect(res.status).toBe(400);
    }
  });
});
