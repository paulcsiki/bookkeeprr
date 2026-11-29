import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { GET } from '@/app/api/auth/oidc/callback/route';
import { oidcConfigSetting } from '@/server/db/settings/oidc';
import { createTestIdp, mockOpenIdClient } from '@/server/auth/oidc/test-harness';
import { signOidcPendingCookie } from '@/server/auth/oidc/state-cookie';
import { __resetDiscoveryCacheForTests } from '@/server/auth/oidc/discovery';
import { insertOidcUser, updateUser } from '@/server/db/users';
import { getDb } from '@/server/db/client';
import { sessions } from '@/server/db/schema';
import { createSession } from '@/server/db/sessions';

const ISSUER = 'https://idp.example.com/';

async function callback(groups: string[]): Promise<Response> {
  const harness = await createTestIdp({ issuer: ISSUER, clientId: 'cid' });
  harness.setNextClaims({
    sub: 'oidc|alice',
    preferred_username: 'alice',
    email: 'alice@example.com',
    groups,
  });
  mockOpenIdClient(harness);
  const pending = await signOidcPendingCookie({
    codeVerifier: 'v',
    state: 's',
    nonce: 'n',
    issuer: ISSUER,
    next: null,
  });
  return GET(
    new Request('http://localhost:3000/api/auth/oidc/callback?code=abc&state=s', {
      headers: { cookie: `bookkeeprr_oidc_pending=${pending}` },
    }),
  );
}

describe('GET /api/auth/oidc/callback - existing account access checks', () => {
  let h: SeedHandle;
  let userId: number;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
    vi.restoreAllMocks();
    __resetDiscoveryCacheForTests();
    await oidcConfigSetting.set({
      enabled: true,
      issuer: ISSUER,
      clientId: 'cid',
      clientSecret: 'sec',
      scopes: ['openid', 'profile', 'email', 'groups'],
      buttonLabel: 'Sign in',
      usernameClaim: 'preferred_username',
      emailClaim: 'email',
      groupsClaim: 'groups',
      allowedGroups: ['bookkeeprr-users'],
      adminGroups: [],
      autoCreateUsers: true,
    });
    const created = await insertOidcUser({
      username: 'alice',
      role: 'user',
      oidcIssuer: ISSUER,
      oidcSubject: 'oidc|alice',
      email: 'alice@example.com',
    });
    userId = created.id;
  });
  afterEach(() => h.cleanup());

  it('signs in an existing account that is still in an allowed group', async () => {
    const res = await callback(['bookkeeprr-users']);
    expect(res.status).toBe(302);
  });

  it('refuses an existing account removed from every allowed group', async () => {
    const res = await callback(['some-other-group']);
    expect(res.status).toBe(403);
    expect(await getDb().select().from(sessions)).toHaveLength(0);
  });

  it('revokes the live sessions of an account removed from every allowed group', async () => {
    await createSession({ userId, userAgent: null, ipAddress: null });
    expect(await getDb().select().from(sessions)).toHaveLength(1);
    const res = await callback(['some-other-group']);
    expect(res.status).toBe(403);
    expect(await getDb().select().from(sessions)).toHaveLength(0);
  });

  it('refuses a disabled account without creating a session', async () => {
    await updateUser(userId, { disabled: true });
    const res = await callback(['bookkeeprr-users']);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('This account is disabled');
    expect(await getDb().select().from(sessions)).toHaveLength(0);
  });
});
