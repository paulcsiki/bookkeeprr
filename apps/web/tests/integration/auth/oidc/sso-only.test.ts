import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { expectShape } from '../../../helpers/assert-spec';
import { getUser, insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { signChallengeToken } from '@/server/auth/totp-challenge';
import { encryptSecret } from '@/server/auth/totp';
import {
  oidcConfigSetting,
  isLocalLoginDisabled,
  type OidcConfig,
} from '@/server/db/settings/oidc';
import { GET as infoGET } from '@/app/api/auth/oidc/info/route';
import { GET as configGET, PATCH as configPATCH } from '@/app/api/auth/oidc/config/route';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { POST as totpPOST } from '@/app/api/auth/login/totp/route';
import { POST as mobileTotpPOST } from '@/app/api/mobile/auth/login/totp/route';
import { GET as handshakeGET } from '@/app/api/mobile/handshake/route';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { OidcConfigResponse, OidcInfoResponse } from '@/server/openapi/schemas/auth';

const PASSWORD = 'hunter22-correct';
const SSO_ONLY_MESSAGE = 'Password sign-in is turned off on this server. Use single sign-on.';

const CONFIGURED: OidcConfig = {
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
};

async function makeAdmin(): Promise<{ id: number; cookie: string }> {
  const u = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return { id: u.id, cookie: `bookkeeprr_session=${s.token}` };
}

function loginReq(): Request {
  return new Request('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: PASSWORD }),
  });
}

function patchReq(cookie: string, body: unknown): Request {
  return new Request('http://localhost/api/auth/oidc/config', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

describe('SSO only (localLoginDisabled)', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
    process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars';
    delete process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN;
  });
  afterEach(() => {
    h.cleanup();
    delete process.env.BOOKKEEPRR_SESSION_SECRET;
    delete process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN;
  });

  describe('effective value', () => {
    it('is off by default and for an old setting row without the field', async () => {
      expect(await isLocalLoginDisabled()).toBe(false);
      await oidcConfigSetting.set(CONFIGURED);
      expect((await oidcConfigSetting.get()).localLoginDisabled).toBeUndefined();
      expect(await isLocalLoginDisabled()).toBe(false);
    });

    it('is on when set and OIDC is configured', async () => {
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      expect(await isLocalLoginDisabled()).toBe(true);
    });

    it('is off when OIDC is not configured, whatever is stored', async () => {
      await oidcConfigSetting.set({ ...CONFIGURED, enabled: false, localLoginDisabled: true });
      expect(await isLocalLoginDisabled()).toBe(false);
    });

    it('BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1 forces password sign-in back on', async () => {
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN = '1';
      expect(await isLocalLoginDisabled()).toBe(false);
    });
  });

  describe('GET /api/auth/oidc/info', () => {
    it('reports localDisabled=false by default', async () => {
      const res = await infoGET();
      const body = await expectShape(OidcInfoResponse, res, 'GET /api/auth/oidc/info');
      expect(body.localDisabled).toBe(false);
    });

    it('reports the effective localDisabled', async () => {
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      const body = await expectShape(OidcInfoResponse, await infoGET(), 'GET /api/auth/oidc/info');
      expect(body.localDisabled).toBe(true);
      process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN = '1';
      const again = await expectShape(OidcInfoResponse, await infoGET(), 'GET /api/auth/oidc/info');
      expect(again.localDisabled).toBe(false);
    });
  });

  describe('POST /api/auth/login', () => {
    it('403s when password sign-in is turned off', async () => {
      await makeAdmin();
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      const res = await loginPOST(loginReq());
      expect(res.status).toBe(403);
      const body = await expectShape(MessageResponse, res, 'POST /api/auth/login');
      expect(body.message).toBe(SSO_ONLY_MESSAGE);
      expect(res.headers.get('set-cookie')).toBeNull();
    });

    it('works again with the break-glass env var', async () => {
      await makeAdmin();
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN = '1';
      expect((await loginPOST(loginReq())).status).toBe(200);
    });

    it('is unaffected when OIDC is not configured', async () => {
      await makeAdmin();
      await oidcConfigSetting.set({ ...CONFIGURED, enabled: false, localLoginDisabled: true });
      expect((await loginPOST(loginReq())).status).toBe(200);
    });
  });

  describe('POST /api/auth/login/totp', () => {
    it('403s when password sign-in is turned off', async () => {
      const { id } = await makeAdmin();
      await updateUser(id, {
        totpEnabledAt: new Date(),
        totpSecretEncrypted: encryptSecret('JBSWY3DPEHPK3PXP'),
      });
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      const res = await totpPOST(
        new Request('http://localhost/api/auth/login/totp', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            challengeToken: await signChallengeToken((await getUser(id))!),
            code: '000000',
          }),
        }),
      );
      expect(res.status).toBe(403);
      const body = await expectShape(MessageResponse, res, 'POST /api/auth/login/totp');
      expect(body.message).toBe(SSO_ONLY_MESSAGE);
    });
  });

  describe('POST /api/mobile/auth/login/totp', () => {
    it('is refused with the SSO-only 403 when password sign-in is off', async () => {
      const { id } = await makeAdmin();
      await updateUser(id, {
        totpEnabledAt: new Date(),
        totpSecretEncrypted: encryptSecret('JBSWY3DPEHPK3PXP'),
      });
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      const res = await mobileTotpPOST(
        new Request('http://localhost/api/mobile/auth/login/totp', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            challengeToken: await signChallengeToken((await getUser(id))!),
            code: '000000',
          }),
        }),
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as { message: string };
      expect(body.message).toBe(SSO_ONLY_MESSAGE);
    });
  });

  describe('GET /api/mobile/handshake', () => {
    it('omits password when password sign-in is turned off', async () => {
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      const body = (await (await handshakeGET()).json()) as { supported_auth_modes: string[] };
      expect(body.supported_auth_modes).toEqual(['oidc']);
    });

    it('keeps password with the break-glass env var', async () => {
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      process.env.BOOKKEEPRR_ALLOW_LOCAL_LOGIN = '1';
      const body = (await (await handshakeGET()).json()) as { supported_auth_modes: string[] };
      expect(body.supported_auth_modes).toEqual(['password', 'oidc']);
    });
  });

  describe('PATCH /api/auth/oidc/config', () => {
    it('GET always includes localLoginDisabled (false for an old row)', async () => {
      const { cookie } = await makeAdmin();
      await oidcConfigSetting.set(CONFIGURED);
      const res = await configGET(
        new Request('http://localhost/api/auth/oidc/config', { headers: { cookie } }),
      );
      const body = await expectShape(OidcConfigResponse, res, 'GET /api/auth/oidc/config');
      expect(body.config.localLoginDisabled).toBe(false);
    });

    it('saves localLoginDisabled=true when OIDC is configured', async () => {
      const { cookie } = await makeAdmin();
      await oidcConfigSetting.set(CONFIGURED);
      const res = await configPATCH(patchReq(cookie, { localLoginDisabled: true }));
      expect(res.status).toBe(200);
      const body = await expectShape(OidcConfigResponse, res, 'PATCH /api/auth/oidc/config');
      expect(body.config.localLoginDisabled).toBe(true);
      expect(await isLocalLoginDisabled()).toBe(true);
    });

    it('400s localLoginDisabled=true while OIDC is not configured', async () => {
      const { cookie } = await makeAdmin();
      const res = await configPATCH(patchReq(cookie, { localLoginDisabled: true }));
      expect(res.status).toBe(400);
      await expectShape(MessageResponse, res, 'PATCH /api/auth/oidc/config');
      expect((await oidcConfigSetting.get()).localLoginDisabled ?? false).toBe(false);
    });

    it('400s turning SSO only on in the same patch that disables OIDC', async () => {
      const { cookie } = await makeAdmin();
      await oidcConfigSetting.set(CONFIGURED);
      const res = await configPATCH(patchReq(cookie, { enabled: false, localLoginDisabled: true }));
      expect(res.status).toBe(400);
    });

    it('turning OIDC off also turns SSO only off', async () => {
      const { cookie } = await makeAdmin();
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      const res = await configPATCH(patchReq(cookie, { enabled: false }));
      expect(res.status).toBe(200);
      const body = await expectShape(OidcConfigResponse, res, 'PATCH /api/auth/oidc/config');
      expect(body.config.localLoginDisabled).toBe(false);
    });

    it('clearing the client secret also turns SSO only off', async () => {
      const { cookie } = await makeAdmin();
      await oidcConfigSetting.set({ ...CONFIGURED, localLoginDisabled: true });
      const res = await configPATCH(patchReq(cookie, { clientSecret: null }));
      expect(res.status).toBe(200);
      expect((await oidcConfigSetting.get()).localLoginDisabled).toBe(false);
    });
  });
});
