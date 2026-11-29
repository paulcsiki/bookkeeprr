import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { proxy } from '@/proxy';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  await insertUser({
    username: 'alice',
    passwordHash: await hashPassword('password123'),
    role: 'admin',
    mustChangePassword: false,
  });
});
afterEach(() => h.cleanup());

function req(pathAndQuery: string): NextRequest {
  return new NextRequest(new URL(`http://localhost:3000${pathAndQuery}`));
}

describe('oauth proxy exemptions (users exist, no auth)', () => {
  it.each([
    '/.well-known/oauth-authorization-server',
    '/.well-known/oauth-protected-resource/api/mcp',
    '/api/oauth/metadata/authorization-server',
    '/api/oauth/register',
    '/api/oauth/token',
    '/api/oauth/revoke',
    '/api/mcp',
  ])('passes %s through', async (p) => {
    const res = await proxy(req(p));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });

  it('keeps /api/oauth/authorize/* gated', async () => {
    const res = await proxy(req('/api/oauth/authorize/request'));
    expect(res.status).toBe(401);
  });

  it('does not exempt other paths under /api/oauth/metadata/', async () => {
    const res = await proxy(req('/api/oauth/metadata/other'));
    expect(res.status).toBe(401);
  });

  it('does not exempt look-alike /api/mcp subpaths', async () => {
    const res = await proxy(req('/api/mcpx'));
    expect(res.status).toBe(401);
  });

  it('preserves the query string in the login redirect next param', async () => {
    const res = await proxy(req('/oauth/authorize?client_id=x&state=y'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain(
      '/login?next=%2Foauth%2Fauthorize%3Fclient_id%3Dx%26state%3Dy',
    );
  });
});
