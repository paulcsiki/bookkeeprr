import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertOidcUser, insertUser } from '@/server/db/users';
import { createSession, getSessionByToken, refreshSession } from '@/server/db/sessions';
import { firstRunCompleteSetting } from '@/server/db/settings/first-run';
import { proxy } from '@/proxy';
import { eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { sessions } from '@/server/db/schema';

const DAY = 24 * 60 * 60 * 1000;

let h: SeedHandle;
let userId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const u = await insertUser({
    username: 'roller',
    passwordHash: 'h',
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
  await firstRunCompleteSetting.set(true);
});
afterEach(() => h.cleanup());

function req(token: string, base = 'http://localhost:3000'): NextRequest {
  return new NextRequest(new URL('/api/series', base), {
    headers: { cookie: `bookkeeprr_session=${token}` },
  });
}

describe('sessions of identity-provider accounts', () => {
  it('have an absolute lifetime: never rolled past 7 days from creation', async () => {
    const sso = await insertOidcUser({
      username: 'sso',
      role: 'user',
      oidcIssuer: 'https://idp.example.com/',
      oidcSubject: 'sub-1',
      email: null,
    });
    const s = await createSession({ userId: sso.id, userAgent: null, ipAddress: null });
    expect(s.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 7 * DAY + 1000);
    await getDb()
      .update(sessions)
      .set({
        createdAt: new Date(Date.now() - 6 * DAY),
        expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
        lastSeenAt: new Date(Date.now() - 2 * DAY),
      })
      .where(eq(sessions.token, s.token ? (await getSessionByToken(s.token))!.token : ''));
    await refreshSession(s.token);
    const after = await getSessionByToken(s.token);
    expect(after!.expiresAt.getTime()).toBeLessThanOrEqual(after!.createdAt.getTime() + 7 * DAY);
    expect(after!.expiresAt.getTime()).toBeLessThan(Date.now() + 2 * DAY);
  });
});

describe('rolling web sessions', () => {
  it('activity moves the expiry to 30 days from now', async () => {
    const s = await createSession({
      userId,
      userAgent: null,
      ipAddress: null,
      expiresAtOverride: new Date(Date.now() + 2 * DAY),
      lastSeenAtOverride: new Date(Date.now() - 28 * DAY),
    });
    expect(await refreshSession(s.token)).toBe(true);
    const after = await getSessionByToken(s.token);
    expect(after!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it('does not rewrite the expiry more than about once a day', async () => {
    const s = await createSession({
      userId,
      userAgent: null,
      ipAddress: null,
      lastSeenAtOverride: new Date(Date.now() - 120_000),
    });
    const before = s.expiresAt.getTime();
    expect(await refreshSession(s.token)).toBe(false);
    expect((await getSessionByToken(s.token))!.expiresAt.getTime()).toBe(before);
  });

  it('re-issues a remembered cookie with a fresh Max-Age (Secure on HTTPS)', async () => {
    const s = await createSession({
      userId,
      userAgent: null,
      ipAddress: null,
      expiresAtOverride: new Date(Date.now() + 2 * DAY),
      lastSeenAtOverride: new Date(Date.now() - 28 * DAY),
    });
    const res = await proxy(req(s.token, 'https://books.example.com'));
    expect(res.status).not.toBe(401);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`bookkeeprr_session=${s.token}`);
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).toContain('Secure');
  });

  it('extends a browser-session ("keep me signed in" off) without adding Max-Age', async () => {
    const s = await createSession({
      userId,
      userAgent: null,
      ipAddress: null,
      remember: false,
      expiresAtOverride: new Date(Date.now() + 2 * DAY),
      lastSeenAtOverride: new Date(Date.now() - 28 * DAY),
    });
    const res = await proxy(req(s.token));
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await getSessionByToken(s.token))!.expiresAt.getTime()).toBeGreaterThan(
      Date.now() + 29 * DAY,
    );
  });

  it('sets no cookie when the expiry did not move', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const res = await proxy(req(s.token));
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});
