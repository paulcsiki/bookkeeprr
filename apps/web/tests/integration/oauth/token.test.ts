import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { resetRateLimits } from '@/server/oauth/rate-limit';
import {
  createAuthCode,
  createGrant,
  registerClient,
  resolveAccessToken,
  type GrantDays,
  type OauthAccess,
} from '@/server/oauth/store';
import { OPTIONS as tokenOptions, POST as tokenPost } from '@/app/api/oauth/token/route';
import { OPTIONS as revokeOptions, POST as revokePost } from '@/app/api/oauth/revoke/route';

const DAY = 24 * 60 * 60 * 1000;
const REDIRECT = 'http://localhost/cb';
const VERIFIER = 'v'.repeat(50);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

interface TokenBody {
  access_token: string;
  refresh_token: string;
  token_type?: string;
  expires_in: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

let h: SeedHandle;
let userId: number;
let client: { id: number; clientId: string };
let other: { id: number; clientId: string };

beforeEach(async () => {
  resetRateLimits();
  h = await seedDb({ skipDefaultSeries: true });
  const u = await insertUser({
    username: 'alice',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
  const c = await registerClient({ clientName: 'Agent', redirectUris: [REDIRECT] });
  client = { id: c.id, clientId: c.clientId };
  const o = await registerClient({ clientName: 'Other', redirectUris: [REDIRECT] });
  other = { id: o.id, clientId: o.clientId };
});
afterEach(() => {
  vi.useRealTimers();
  return h.cleanup();
});

async function post(
  form: Record<string, string>,
  ip = '203.0.113.9',
): Promise<{ status: number; body: TokenBody; headers: Headers }> {
  const res = await tokenPost(
    new Request('http://test/api/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-bookkeeprr-peer': ip },
      body: new URLSearchParams(form).toString(),
    }),
  );
  return {
    status: res.status,
    body: (await res.json()) as TokenBody,
    headers: res.headers,
  };
}

async function newCode(
  o: { access?: OauthAccess; days?: GrantDays; resource?: string | null } = {},
): Promise<string> {
  return createAuthCode({
    userId,
    clientId: client.id,
    redirectUri: REDIRECT,
    codeChallenge: CHALLENGE,
    access: o.access ?? 'full',
    days: o.days ?? 30,
    resource: o.resource ?? null,
  });
}

const exchange = (code: string, extra: Record<string, string> = {}) =>
  post({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT,
    client_id: client.clientId,
    code_verifier: VERIFIER,
    ...extra,
  });

async function tokens(): Promise<{ access: string; refresh: string }> {
  const r = await exchange(await newCode());
  return { access: r.body.access_token, refresh: r.body.refresh_token };
}

const refresh = (token: string, clientId = client.clientId) =>
  post({ grant_type: 'refresh_token', refresh_token: token, client_id: clientId });

describe('authorization_code grant', () => {
  it('exchanges a code for a token pair (full -> read write)', async () => {
    const r = await exchange(await newCode());
    expect(r.status).toBe(200);
    expect(r.body.access_token).toMatch(/^bkm_/);
    expect(r.body.refresh_token).toMatch(/^bkmr_/);
    expect(r.body.token_type).toBe('Bearer');
    expect(r.body.expires_in).toBe(3600);
    expect(r.body.scope).toBe('read write');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('pragma')).toBe('no-cache');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(await resolveAccessToken(r.body.access_token)).not.toBeNull();
  });

  it('returns scope read for a read grant', async () => {
    const r = await exchange(await newCode({ access: 'read' }));
    expect(r.body.scope).toBe('read');
  });

  it('accepts a JSON body', async () => {
    const code = await newCode();
    const res = await tokenPost(
      new Request('http://test/api/oauth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT,
          client_id: client.clientId,
          code_verifier: VERIFIER,
        }),
      }),
    );
    expect(res.status).toBe(200);
  });

  it('rejects code reuse', async () => {
    const code = await newCode();
    expect((await exchange(code)).status).toBe(200);
    const r = await exchange(code);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('invalid_grant');
  });

  it('rejects a wrong verifier and burns the code', async () => {
    const code = await newCode();
    const r = await exchange(code, { code_verifier: 'w'.repeat(50) });
    expect(r.body.error).toBe('invalid_grant');
    expect((await exchange(code)).body.error).toBe('invalid_grant');
  });

  it('rejects a different redirect_uri', async () => {
    const r = await exchange(await newCode(), { redirect_uri: 'http://localhost/other' });
    expect(r.body.error).toBe('invalid_grant');
  });

  it('rejects a different client_id with invalid_client', async () => {
    const r = await exchange(await newCode(), { client_id: other.clientId });
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('invalid_client');
  });

  it('rejects an unknown client_id with invalid_client', async () => {
    const r = await exchange(await newCode(), { client_id: 'cid_nope' });
    expect(r.body.error).toBe('invalid_client');
  });

  it('checks the resource when one was stored', async () => {
    const res = 'https://books.example.com/api/mcp';
    expect(
      (await exchange(await newCode({ resource: res }), { resource: 'https://evil/x' })).body.error,
    ).toBe('invalid_grant');
    expect((await exchange(await newCode({ resource: res }), { resource: res })).status).toBe(200);
    expect((await exchange(await newCode({ resource: res }))).status).toBe(200);
  });

  it('rejects missing parameters and unsupported grant types', async () => {
    const r = await post({ grant_type: 'authorization_code', client_id: client.clientId });
    expect(r.body.error).toBe('invalid_request');
    expect((await post({ grant_type: 'password' })).body.error).toBe('unsupported_grant_type');
    expect((await post({})).body.error).toBe('invalid_request');
  });

  it('rejects an expired code', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    const code = await newCode();
    vi.setSystemTime(new Date('2026-06-01T00:02:00Z'));
    expect((await exchange(code)).body.error).toBe('invalid_grant');
  });
});

describe('refresh_token grant', () => {
  it('rotates, and the old access token keeps working', async () => {
    const t = await tokens();
    const r = await refresh(t.refresh);
    expect(r.status).toBe(200);
    expect(r.body.access_token).not.toBe(t.access);
    expect(r.body.refresh_token).toMatch(/^bkmr_/);
    expect(r.body.scope).toBe('read write');
    expect(await resolveAccessToken(t.access)).not.toBeNull();
    expect(await resolveAccessToken(r.body.access_token)).not.toBeNull();
  });

  it('rejects another client id', async () => {
    const t = await tokens();
    const r = await refresh(t.refresh, other.clientId);
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('invalid_client');
    // not rotated by the wrong client
    expect((await refresh(t.refresh)).status).toBe(200);
  });

  it('rejects garbage refresh tokens', async () => {
    expect((await refresh('bkmr_garbage')).body.error).toBe('invalid_grant');
    expect(
      (await post({ grant_type: 'refresh_token', client_id: client.clientId })).body.error,
    ).toBe('invalid_request');
  });

  it('expires with the grant (days 7)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    const r = await exchange(await newCode({ days: 7 }));
    vi.setSystemTime(new Date(new Date('2026-06-01T00:00:00Z').getTime() + 7 * DAY + 1000));
    expect((await refresh(r.body.refresh_token)).body.error).toBe('invalid_grant');
    expect(await resolveAccessToken(r.body.access_token)).toBeNull();
  });

  it('caps expires_in at the grant expiry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = new Date('2026-06-01T00:00:00Z').getTime();
    vi.setSystemTime(start);
    const r = await exchange(await newCode({ days: 7 }));
    vi.setSystemTime(start + 7 * DAY - 20 * 60 * 1000);
    const next = await refresh(r.body.refresh_token);
    expect(next.status).toBe(200);
    expect(next.body.expires_in).toBeLessThanOrEqual(1200);
    expect(next.body.expires_in).toBeGreaterThan(0);
  });

  it('allows a retry within the grace window, revokes on later reuse', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = new Date('2026-06-01T00:00:00Z').getTime();
    vi.setSystemTime(start);
    const t = await tokens();
    const first = await refresh(t.refresh);
    vi.setSystemTime(start + 5000);
    const retry = await refresh(t.refresh);
    expect(retry.status).toBe(200);
    vi.setSystemTime(start + 30_000);
    const reuse = await refresh(t.refresh);
    expect(reuse.body.error).toBe('invalid_grant');
    expect(await resolveAccessToken(first.body.access_token)).toBeNull();
    expect((await refresh(first.body.refresh_token)).body.error).toBe('invalid_grant');
  });
});

describe('revoke', () => {
  const revoke = (token: string) =>
    revokePost(
      new Request('http://test/api/oauth/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString(),
      }),
    );

  it('revoking an access token kills the refresh token too', async () => {
    const t = await tokens();
    const res = await revoke(t.access);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await resolveAccessToken(t.access)).toBeNull();
    expect((await refresh(t.refresh)).body.error).toBe('invalid_grant');
  });

  it('returns 200 for unknown or missing tokens', async () => {
    expect((await revoke('bkm_unknown')).status).toBe(200);
    const res = await revokePost(
      new Request('http://test/api/oauth/revoke', { method: 'POST', body: '' }),
    );
    expect(res.status).toBe(200);
  });
});

describe('cors and rate limit', () => {
  it('answers preflight on both endpoints', () => {
    for (const fn of [tokenOptions, revokeOptions]) {
      const res = fn();
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    }
  });

  it('rate limits the token endpoint at 120/min per IP', async () => {
    for (let i = 0; i < 120; i++) await post({ grant_type: 'password' }, '198.51.100.1');
    const r = await post({ grant_type: 'password' }, '198.51.100.1');
    expect(r.status).toBe(429);
    expect(r.body).toEqual({ error: 'invalid_request', error_description: 'rate limited' });
    expect((await post({ grant_type: 'password' }, '198.51.100.2')).status).toBe(400);
  });
});

describe('grants created by the endpoint', () => {
  it('does not reuse an unrelated grant', async () => {
    const g = await createGrant({ userId, clientId: client.id, access: 'read', days: 7 });
    const r = await exchange(await newCode({ access: 'full', days: 90 }));
    expect(r.status).toBe(200);
    expect((await resolveAccessToken(r.body.access_token))!.grant.id).not.toBe(g.id);
  });
});
