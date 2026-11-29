import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { apiKeySetting } from '@/server/db/settings/api-key';
import { firstRunCompleteSetting } from '@/server/db/settings/first-run';
import { proxy as middleware } from '@/proxy';
import { NextRequest } from 'next/server';
import { hashPassword } from '@/server/auth/password';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

function req(
  path: string,
  headers: Record<string, string> = {},
  cookies: Record<string, string> = {},
): NextRequest {
  const url = new URL(path, 'http://localhost:3000');
  const headerObj = new Headers(headers);
  if (Object.keys(cookies).length > 0) {
    const cookieStr = Object.entries(cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    headerObj.set('cookie', cookieStr);
  }
  return new NextRequest(url, { headers: headerObj });
}

describe('middleware first-run gate', () => {
  it('redirects to /first-run when no users exist', async () => {
    const r = await middleware(req('/library'));
    expect(r.status).toBe(307);
    expect(r.headers.get('location')).toContain('/first-run');
  });

  it('allows /first-run when no users exist', async () => {
    const r = await middleware(req('/first-run'));
    expect(r.status).not.toBe(307);
  });

  it('allows /api/first-run/* when no users exist', async () => {
    const r = await middleware(req('/api/first-run/status'));
    expect(r.status).not.toBe(401);
    expect(r.status).not.toBe(307);
  });

  it('allows /api/health when no users exist', async () => {
    const r = await middleware(req('/api/health'));
    expect(r.status).not.toBe(401);
  });

  it('allows /api/auth/* when no users exist (so register-first-admin works)', async () => {
    const r = await middleware(req('/api/auth/register-first-admin'));
    expect(r.status).not.toBe(401);
  });
});

describe('middleware authentication when users exist', () => {
  beforeEach(async () => {
    const hash = await hashPassword('password123');
    await insertUser({
      username: 'alice',
      passwordHash: hash,
      role: 'admin',
      mustChangePassword: false,
    });
    await firstRunCompleteSetting.set(true);
  });

  it('redirects unauthenticated /library to /login?next=/library', async () => {
    const r = await middleware(req('/library'));
    expect(r.status).toBe(307);
    expect(r.headers.get('location')).toContain('/login');
    expect(r.headers.get('location')).toContain('next=%2Flibrary');
  });

  it('allows /login when unauthenticated', async () => {
    const r = await middleware(req('/login'));
    expect(r.status).not.toBe(307);
  });

  it('returns 401 on /api/series without auth', async () => {
    const r = await middleware(req('/api/series'));
    expect(r.status).toBe(401);
  });

  it('allows /api/series with valid session cookie', async () => {
    const u = await insertUser({
      username: 'bob',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const r = await middleware(req('/api/series', {}, { bookkeeprr_session: s.token }));
    expect(r.status).not.toBe(401);
  });

  it('allows /api/series with valid X-Api-Key', async () => {
    await apiKeySetting.set({ key: 'k', createdAt: '2026-05-24T00:00:00Z' });
    const r = await middleware(req('/api/series', { 'x-api-key': 'k' }));
    expect(r.status).not.toBe(401);
  });

  it('rejects /api/series with wrong X-Api-Key and no session', async () => {
    await apiKeySetting.set({ key: 'k', createdAt: '2026-05-24T00:00:00Z' });
    const r = await middleware(req('/api/series', { 'x-api-key': 'wrong' }));
    expect(r.status).toBe(401);
  });

  it('allows the anonymous mobile bootstrap endpoints without auth', async () => {
    // The mobile app calls these before it has any token; gating them behind
    // auth makes login impossible (handshake 401 → browser never opens).
    expect((await middleware(req('/api/mobile/handshake'))).status).not.toBe(401);
    expect((await middleware(req('/api/mobile/version'))).status).not.toBe(401);
    expect((await middleware(req('/api/mobile/exchange'))).status).not.toBe(401);
  });

  it('allows the native mobile sign-in endpoints without auth', async () => {
    for (const path of [
      '/api/mobile/auth/login',
      '/api/mobile/auth/login/totp',
      '/api/mobile/auth/change-password',
      '/api/mobile/auth/register-first-admin',
    ]) {
      expect((await middleware(req(path))).status, path).not.toBe(401);
    }
    // The admin-only summary under the same prefix stays gated.
    expect((await middleware(req('/api/mobile/auth/config'))).status).toBe(401);
  });

  it('still requires auth for token-bearing mobile endpoints', async () => {
    expect((await middleware(req('/api/mobile/push/register'))).status).toBe(401);
  });

  it('disabled user with valid session is rejected', async () => {
    const u = await insertUser({
      username: 'carol',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    const { updateUser } = await import('@/server/db/users');
    await updateUser(u.id, { disabled: true });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const r = await middleware(req('/api/series', {}, { bookkeeprr_session: s.token }));
    expect(r.status).toBe(401);
  });

  it('mustChangePassword user is redirected to /change-password', async () => {
    const u = await insertUser({
      username: 'dave',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: true,
    });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const r = await middleware(req('/library', {}, { bookkeeprr_session: s.token }));
    expect(r.status).toBe(307);
    expect(r.headers.get('location')).toContain('/change-password');
  });

  it('mustChangePassword user can still hit /api/auth/change-password', async () => {
    const u = await insertUser({
      username: 'evan',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: true,
    });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const r = await middleware(
      req('/api/auth/change-password', {}, { bookkeeprr_session: s.token }),
    );
    expect(r.status).not.toBe(307);
    expect(r.status).not.toBe(401);
  });

  it('still allows /api/health unauthenticated', async () => {
    const r = await middleware(req('/api/health'));
    expect(r.status).not.toBe(401);
  });
});

describe('middleware: temporary-password sessions are confined to the password change', () => {
  let token: string;
  let userId: number;
  beforeEach(async () => {
    await insertUser({
      username: 'alice',
      passwordHash: await hashPassword('password123'),
      role: 'admin',
      mustChangePassword: false,
    });
    await firstRunCompleteSetting.set(true);
    const u = await insertUser({
      username: 'temp',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: true,
    });
    userId = u.id;
    token = (await createSession({ userId: u.id, userAgent: null, ipAddress: null })).token;
  });

  it.each([
    '/api/series',
    '/api/mobile/pair-code',
    '/api/auth/me/api-keys',
    '/api/auth/me/profile',
    '/api/auth/sessions',
    '/api/first-run/media-root',
    '/api/auth/oidc/config',
    '/api/auth/oidc/test',
    '/api/auth/forward-auth/config',
    '/api/auth/forward-auth/validate',
  ])('refuses %s with 403 must_change_password', async (path) => {
    const r = await middleware(req(path, {}, { bookkeeprr_session: token }));
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ message: 'must_change_password' });
  });

  it.each([
    '/api/auth/change-password',
    '/api/auth/logout',
    '/api/auth/me',
    '/api/auth/login',
    '/api/auth/login/totp',
    '/api/auth/oidc/start',
    '/api/auth/oidc/callback',
    '/api/auth/oidc/info',
    '/api/health',
  ])('still lets %s through', async (path) => {
    const r = await middleware(req(path, {}, { bookkeeprr_session: token }));
    expect(r.status).not.toBe(403);
    expect(r.status).not.toBe(401);
  });

  it('lets the same user through once the password is changed', async () => {
    const { updateUser } = await import('@/server/db/users');
    await updateUser(userId, { mustChangePassword: false });
    const r = await middleware(req('/api/series', {}, { bookkeeprr_session: token }));
    expect(r.status).not.toBe(403);
    const r2 = await middleware(req('/api/auth/me/api-keys', {}, { bookkeeprr_session: token }));
    expect(r2.status).not.toBe(403);
  });

  it('does not gate the system X-Api-Key actor', async () => {
    await apiKeySetting.set({ key: 'k', createdAt: '2026-05-24T00:00:00Z' });
    const r = await middleware(req('/api/series', { 'x-api-key': 'k' }));
    expect(r.status).not.toBe(403);
  });
});
