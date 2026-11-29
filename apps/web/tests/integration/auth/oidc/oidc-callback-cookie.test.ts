import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { GET } from '@/app/api/auth/oidc/callback/route';
import { oidcConfigSetting } from '@/server/db/settings/oidc';
import { createTestIdp, mockOpenIdClient } from '@/server/auth/oidc/test-harness';
import { signOidcPendingCookie } from '@/server/auth/oidc/state-cookie';
import { __resetDiscoveryCacheForTests } from '@/server/auth/oidc/discovery';
import { getDb } from '@/server/db/client';
import { sessions } from '@/server/db/schema';

const ISSUER = 'https://idp.example.com/';

async function callback(opts: { remember?: boolean; https: boolean }): Promise<Response> {
  const harness = await createTestIdp({ issuer: ISSUER, clientId: 'cid' });
  harness.setNextClaims({
    sub: 'oidc|gina',
    preferred_username: 'gina',
    email: 'gina@example.com',
    groups: [],
  });
  mockOpenIdClient(harness);
  const pending = await signOidcPendingCookie({
    codeVerifier: 'v',
    state: 's',
    nonce: 'n',
    issuer: ISSUER,
    next: null,
    ...(opts.remember !== undefined ? { remember: opts.remember } : {}),
  });
  const headers: Record<string, string> = { cookie: `bookkeeprr_oidc_pending=${pending}` };
  if (opts.https) headers['x-forwarded-proto'] = 'https';
  return GET(
    new Request('http://localhost:3000/api/auth/oidc/callback?code=abc&state=s', { headers }),
  );
}

function sessionCookie(res: Response): string {
  const all = res.headers.getSetCookie();
  return all.find((c) => c.startsWith('bookkeeprr_session=')) ?? '';
}

describe('OIDC callback session cookie', () => {
  let h: SeedHandle;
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
      allowedGroups: [],
      adminGroups: [],
      autoCreateUsers: true,
    });
  });
  afterEach(() => h.cleanup());

  it('is Secure over HTTPS and persistent by default', async () => {
    const res = await callback({ https: true });
    expect(res.status).toBe(302);
    const c = sessionCookie(res);
    expect(c).toContain('Secure');
    expect(c).toContain('Max-Age=2592000');
  });

  it('honours "Keep me signed in" off with a browser-session cookie', async () => {
    const res = await callback({ https: false, remember: false });
    const c = sessionCookie(res);
    expect(c).not.toContain('Max-Age');
    expect(c).not.toContain('Secure');
    const [row] = await getDb().select().from(sessions);
    expect(row!.remember).toBe(false);
  });
});
