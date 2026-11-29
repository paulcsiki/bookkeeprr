import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { GET, PATCH } from '@/app/api/auth/forward-auth/config/route';
import { expectShape } from '../../../helpers/assert-spec';
import { ForwardAuthConfigResponse } from '@/server/openapi/schemas/auth';
import {
  forwardAuthConfigSetting,
  type ForwardAuthConfig,
} from '@/server/db/settings/forward-auth';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { runAsAgent } from '@/server/mcp/agent-context';
import { generateApiKey } from '@/server/db/api-keys';

async function adminCookie(): Promise<string> {
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

async function userCookie(): Promise<string> {
  const u = await insertUser({
    username: 'u',
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

describe('GET/PATCH /api/auth/forward-auth/config', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('GET: 401 for unauthenticated callers', async () => {
    const res = await GET(new Request('http://localhost/api/auth/forward-auth/config'));
    expect(res.status).toBe(401);
  });

  it('GET: 403 for non-admin users', async () => {
    const cookie = await userCookie();
    const res = await GET(
      new Request('http://localhost/api/auth/forward-auth/config', { headers: { cookie } }),
    );
    expect(res.status).toBe(403);
  });

  it('GET: returns the config verbatim', async () => {
    const cookie = await adminCookie();
    await forwardAuthConfigSetting.set({
      enabled: false,
      trustedProxies: ['10.0.0.0/8'],
      userHeader: 'Remote-User',
      emailHeader: 'Remote-Email',
      groupsHeader: 'Remote-Groups',
      autoCreateUsers: true,
      allowedGroups: [],
      adminGroups: ['bookkeeprr-admins'],
    });
    const res = await GET(
      new Request('http://localhost/api/auth/forward-auth/config', { headers: { cookie } }),
    );
    expect(res.status).toBe(200);
    await expectShape(ForwardAuthConfigResponse, res, 'GET /api/auth/forward-auth/config');
    const body = (await res.json()) as { config: ForwardAuthConfig };
    expect(body.config.trustedProxies).toEqual(['10.0.0.0/8']);
    expect(body.config.adminGroups).toEqual(['bookkeeprr-admins']);
  });

  it('PATCH: 422 with invalid_cidr when trustedProxies contains a bad entry', async () => {
    const cookie = await adminCookie();
    const res = await PATCH(
      new Request('http://localhost/api/auth/forward-auth/config', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ trustedProxies: ['10.0.0.0/8', 'bad-cidr'] }),
      }),
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: string; invalidCidrs: string[] };
    expect(body.error).toBe('invalid_cidr');
    expect(body.invalidCidrs).toEqual(['bad-cidr']);
  });

  it('PATCH: enabling without satisfying validation returns 422 with diagnostic', async () => {
    const cookie = await adminCookie();
    const res = await PATCH(
      new Request('http://localhost/api/auth/forward-auth/config', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          trustedProxies: ['10.0.0.0/8'],
          userHeader: 'Remote-User',
        }),
      }),
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      ready: boolean;
      peerInTrustedProxies: boolean;
      userHeaderPresent: boolean;
    };
    expect(body.ready).toBe(false);
    const stored = await forwardAuthConfigSetting.get();
    expect(stored.enabled).toBe(false);
  });

  it('PATCH: enabling WITH a valid current request succeeds', async () => {
    const cookie = await adminCookie();
    const res = await PATCH(
      new Request('http://localhost/api/auth/forward-auth/config', {
        method: 'PATCH',
        headers: {
          cookie,
          'content-type': 'application/json',
          'x-bookkeeprr-peer': '10.0.0.42',
          'remote-user': 'admin',
        },
        body: JSON.stringify({
          enabled: true,
          trustedProxies: ['10.0.0.0/8'],
          userHeader: 'Remote-User',
        }),
      }),
    );
    expect(res.status).toBe(200);
    const stored = await forwardAuthConfigSetting.get();
    expect(stored.enabled).toBe(true);
  });

  it('PATCH: tweaking group lists with enabled already true does not re-validate', async () => {
    const cookie = await adminCookie();
    await forwardAuthConfigSetting.set({
      enabled: true,
      trustedProxies: ['10.0.0.0/8'],
      userHeader: 'Remote-User',
      emailHeader: 'Remote-Email',
      groupsHeader: 'Remote-Groups',
      autoCreateUsers: true,
      allowedGroups: ['existing'],
      adminGroups: [],
    });
    const res = await PATCH(
      new Request('http://localhost/api/auth/forward-auth/config', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ allowedGroups: ['updated'] }),
      }),
    );
    expect(res.status).toBe(200);
    await expectShape(ForwardAuthConfigResponse, res, 'PATCH /api/auth/forward-auth/config');
    const stored = await forwardAuthConfigSetting.get();
    expect(stored.allowedGroups).toEqual(['updated']);
    expect(stored.enabled).toBe(true);
  });

  it('PATCH: disabling forward-auth always succeeds', async () => {
    const cookie = await adminCookie();
    await forwardAuthConfigSetting.set({
      enabled: true,
      trustedProxies: ['10.0.0.0/8'],
      userHeader: 'Remote-User',
      emailHeader: 'Remote-Email',
      groupsHeader: 'Remote-Groups',
      autoCreateUsers: true,
      allowedGroups: [],
      adminGroups: [],
    });
    const res = await PATCH(
      new Request('http://localhost/api/auth/forward-auth/config', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      }),
    );
    expect(res.status).toBe(200);
    const stored = await forwardAuthConfigSetting.get();
    expect(stored.enabled).toBe(false);
  });
});

describe('forward-auth shared secret', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  function patch(cookie: string, body: unknown, headers: Record<string, string> = {}) {
    return PATCH(
      new Request('http://localhost/api/auth/forward-auth/config', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
    );
  }

  it('stores the secret but never echoes it (PATCH and GET are masked)', async () => {
    const cookie = await adminCookie();
    const res = await patch(cookie, {
      secretHeaderName: 'X-Proxy-Secret',
      secretValue: 'super-secret-value',
    });
    expect(res.status).toBe(200);
    const body = await expectShape(
      ForwardAuthConfigResponse,
      res,
      'PATCH /api/auth/forward-auth/config',
    );
    expect(body.config.secretValue).toBe('••••••••');
    expect(JSON.stringify(body)).not.toContain('super-secret-value');
    const got = await GET(
      new Request('http://localhost/api/auth/forward-auth/config', { headers: { cookie } }),
    );
    const gotText = await got.text();
    expect(gotText).not.toContain('super-secret-value');
    expect(gotText).toContain('X-Proxy-Secret');
    expect((await forwardAuthConfigSetting.get()).secretValue).toBe('super-secret-value');
  });

  it('"" or the mask keeps the stored secret; null clears it and the header name', async () => {
    const cookie = await adminCookie();
    await patch(cookie, { secretHeaderName: 'X-Proxy-Secret', secretValue: 'keep-me' });
    await patch(cookie, { secretValue: '' });
    await patch(cookie, { secretValue: '••••••••', allowedGroups: ['g'] });
    expect((await forwardAuthConfigSetting.get()).secretValue).toBe('keep-me');
    await patch(cookie, { secretValue: null });
    const stored = await forwardAuthConfigSetting.get();
    expect(stored.secretValue).toBe('');
    expect(stored.secretHeaderName).toBe('');
  });

  it('the full form body with secretValue null and an empty header clears the secret', async () => {
    const cookie = await adminCookie();
    await patch(cookie, { secretHeaderName: 'X-Proxy-Secret', secretValue: 'remove-me' });
    const res = await patch(cookie, {
      enabled: false,
      trustedProxies: ['10.0.0.0/8'],
      userHeader: 'Remote-User',
      emailHeader: 'Remote-Email',
      groupsHeader: 'Remote-Groups',
      autoCreateUsers: true,
      allowedGroups: [],
      adminGroups: [],
      secretHeaderName: '',
      secretValue: null,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      config: { secretValue: string; secretHeaderName: string };
    };
    expect(body.config.secretValue).toBe('');
    expect(body.config.secretHeaderName).toBe('');
    const stored = await forwardAuthConfigSetting.get();
    expect(stored.secretValue).toBe('');
    expect(stored.secretHeaderName).toBe('');
  });

  it('400 when a header name is set without a value', async () => {
    const cookie = await adminCookie();
    const res = await patch(cookie, { secretHeaderName: 'X-Proxy-Secret' });
    expect(res.status).toBe(400);
  });

  it('enabling needs the shared secret on the current request when one is set', async () => {
    const cookie = await adminCookie();
    const body = {
      enabled: true,
      trustedProxies: ['10.0.0.0/8'],
      userHeader: 'Remote-User',
      secretHeaderName: 'X-Proxy-Secret',
      secretValue: 'from-the-proxy',
    };
    const peer = { 'x-bookkeeprr-peer': '10.0.0.42', 'remote-user': 'admin' };
    const without = await patch(cookie, body, peer);
    expect(without.status).toBe(422);
    const report = (await without.json()) as Record<string, unknown>;
    expect(report.secretHeaderRequired).toBe(true);
    expect(report.secretHeaderMatches).toBe(false);
    const withSecret = await patch(cookie, body, { ...peer, 'x-proxy-secret': 'from-the-proxy' });
    expect(withSecret.status).toBe(200);
  });
});

describe('PATCH /api/auth/forward-auth/config with delegated credentials', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  const base: ForwardAuthConfig = {
    enabled: true,
    trustedProxies: ['10.0.0.0/8'],
    userHeader: 'Remote-User',
    emailHeader: 'Remote-Email',
    groupsHeader: 'Remote-Groups',
    autoCreateUsers: true,
    allowedGroups: [],
    adminGroups: [],
  };

  async function makeAdmin() {
    return insertUser({
      username: 'delegating-admin',
      passwordHash: 'x',
      role: 'admin',
      mustChangePassword: false,
    });
  }

  function patchReq(body: unknown, headers: Record<string, string> = {}): Request {
    return new Request('http://localhost/api/auth/forward-auth/config', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  async function asAgent(body: unknown): Promise<Response> {
    const admin = await makeAdmin();
    return runAsAgent(
      {
        userId: admin.id,
        role: 'admin',
        username: admin.username,
        grantId: 1,
        access: 'full',
        clientName: 'Test Agent',
        publicOrigin: 'http://localhost',
      },
      () => PATCH(patchReq(body)),
    );
  }

  it.each([
    ['trustedProxies', { trustedProxies: ['0.0.0.0/0'] }],
    ['userHeader', { userHeader: 'X-Spoofable' }],
    ['allowedGroups', { allowedGroups: ['readers'] }],
    ['adminGroups', { adminGroups: ['everyone'] }],
    ['disabling', { enabled: false }],
  ])('an AI agent gets 403 for %s and nothing is saved', async (_label, body) => {
    await forwardAuthConfigSetting.set(base);
    const res = await asAgent(body);
    expect(res.status).toBe(403);
    expect(await forwardAuthConfigSetting.get()).toEqual(base);
  });

  it('an AI agent gets 403 while forward-auth is disabled too', async () => {
    await forwardAuthConfigSetting.set({ ...base, enabled: false });
    expect((await asAgent({ trustedProxies: ['192.168.0.0/16'] })).status).toBe(403);
    expect((await forwardAuthConfigSetting.get()).trustedProxies).toEqual(['10.0.0.0/8']);
  });

  it('a personal API key gets 403 and nothing is saved', async () => {
    await forwardAuthConfigSetting.set(base);
    const admin = await makeAdmin();
    const key = (await generateApiKey(admin.id, 'ops')).plaintext;
    const res = await PATCH(
      patchReq({ adminGroups: ['everyone'] }, { authorization: `Bearer ${key}` }),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toMatch(/API key/);
    expect(await forwardAuthConfigSetting.get()).toEqual(base);
  });

  it('the admin session cookie can still change trust settings while enabled', async () => {
    await forwardAuthConfigSetting.set(base);
    const cookie = await adminCookie();
    const res = await PATCH(patchReq({ trustedProxies: ['172.16.0.0/12'] }, { cookie }));
    expect(res.status).toBe(200);
  });
});
