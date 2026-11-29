/**
 * Forward-auth identity headers are only trusted from the real TCP peer
 * (the x-bookkeeprr-peer header the server wrapper stamps), never from
 * X-Forwarded-For, which a client reaching the container port directly
 * controls.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { proxy } from '@/proxy';
import {
  forwardAuthConfigSetting,
  type ForwardAuthConfig,
} from '@/server/db/settings/forward-auth';
import { getUserByUsername, insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';

const BASE: ForwardAuthConfig = {
  enabled: true,
  trustedProxies: ['10.0.0.0/8'],
  userHeader: 'Remote-User',
  emailHeader: 'Remote-Email',
  groupsHeader: 'Remote-Groups',
  autoCreateUsers: true,
  allowedGroups: [],
  adminGroups: ['admins'],
};

function apiReq(headers: Record<string, string>): NextRequest {
  return new NextRequest(new URL('http://localhost/api/users'), { headers });
}

describe('forward-auth forgery', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
    // A user must exist so the proxy is past the first-run gate.
    await insertUser({
      username: 'owner',
      passwordHash: await hashPassword('owner-password-1'),
      role: 'admin',
      mustChangePassword: false,
    });
  });
  afterEach(() => h.cleanup());

  it('forged X-Forwarded-For + Remote-User from a non-proxy peer is 401', async () => {
    await forwardAuthConfigSetting.set(BASE);
    const res = await proxy(
      apiReq({
        'x-bookkeeprr-peer': '203.0.113.66',
        'x-forwarded-for': '10.0.0.1',
        'remote-user': 'mallory',
        'remote-groups': 'admins',
      }),
    );
    expect(res.status).toBe(401);
    expect(await getUserByUsername('mallory')).toBe(null);
  });

  it('X-Forwarded-For alone (no peer header, e.g. next dev) is 401', async () => {
    await forwardAuthConfigSetting.set(BASE);
    const res = await proxy(
      apiReq({
        'x-forwarded-for': '10.0.0.1',
        'remote-user': 'mallory',
        'remote-groups': 'admins',
      }),
    );
    expect(res.status).toBe(401);
  });

  it('the same headers from a trusted peer authenticate', async () => {
    await forwardAuthConfigSetting.set(BASE);
    const res = await proxy(
      apiReq({
        'x-bookkeeprr-peer': '10.0.0.7',
        'remote-user': 'alice',
        'remote-groups': 'admins',
      }),
    );
    expect(res.status).toBe(200);
    expect((await getUserByUsername('alice'))?.role).toBe('admin');
  });

  describe('shared secret header', () => {
    const withSecret: ForwardAuthConfig = {
      ...BASE,
      secretHeaderName: 'X-Proxy-Secret',
      secretValue: 's3cret-value-from-the-proxy',
    };

    it('is required from a trusted peer when configured', async () => {
      await forwardAuthConfigSetting.set(withSecret);
      const res = await proxy(apiReq({ 'x-bookkeeprr-peer': '10.0.0.7', 'remote-user': 'alice' }));
      expect(res.status).toBe(401);
    });

    it('a wrong value is refused', async () => {
      await forwardAuthConfigSetting.set(withSecret);
      const res = await proxy(
        apiReq({
          'x-bookkeeprr-peer': '10.0.0.7',
          'remote-user': 'alice',
          'x-proxy-secret': 'nope',
        }),
      );
      expect(res.status).toBe(401);
    });

    it('the right value from a trusted peer authenticates', async () => {
      await forwardAuthConfigSetting.set(withSecret);
      const res = await proxy(
        apiReq({
          'x-bookkeeprr-peer': '10.0.0.7',
          'remote-user': 'alice',
          'x-proxy-secret': 's3cret-value-from-the-proxy',
        }),
      );
      expect(res.status).toBe(200);
    });

    it('the right value from an untrusted peer is still refused', async () => {
      await forwardAuthConfigSetting.set(withSecret);
      const res = await proxy(
        apiReq({
          'x-bookkeeprr-peer': '203.0.113.66',
          'remote-user': 'alice',
          'x-proxy-secret': 's3cret-value-from-the-proxy',
        }),
      );
      expect(res.status).toBe(401);
    });
  });
});
