import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { getDb } from '@/server/db/client';
import { sessions } from '@/server/db/schema';
import {
  createSession,
  getSessionByToken,
  hashLegacySessionTokens,
  hashSessionToken,
  revokeAllSessionsForUser,
} from '@/server/db/sessions';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { GET as listSessions } from '@/app/api/auth/sessions/route';

let h: SeedHandle;
let userId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const u = await insertUser({
    username: 'erin@example.com',
    passwordHash: 'h',
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
});
afterEach(() => h.cleanup());

const cookieReq = (token: string) =>
  new NextRequest('http://localhost:3000/api/auth/sessions', {
    headers: { cookie: `bookkeeprr_session=${token}` },
  });

async function storedTokens(): Promise<string[]> {
  return (await getDb().select({ token: sessions.token }).from(sessions)).map((r) => r.token);
}

describe('session token storage', () => {
  it('stores only the SHA-256 of the cookie token', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    expect(await storedTokens()).toEqual([hashSessionToken(s.token)]);
    expect((await authenticateRequest(cookieReq(s.token))).kind).toBe('authenticated');
  });

  it('does not accept the stored hash as a cookie', async () => {
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const hash = hashSessionToken(s.token);
    expect((await authenticateRequest(cookieReq(hash))).kind).toBe('unauthenticated');
  });

  it('keeps rows written before hashing working and hashes them in place', async () => {
    const legacy = 'legacy-raw-token-from-an-older-release-abcdefgh';
    await getDb()
      .insert(sessions)
      .values({
        token: legacy,
        userId,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
        lastSeenAt: new Date(),
        userAgent: null,
        ipAddress: null,
        remember: true,
      });
    expect(await getSessionByToken(legacy)).not.toBeNull();
    expect(await storedTokens()).toEqual([hashSessionToken(legacy)]);
  });

  it('startup migration hashes every remaining plaintext row', async () => {
    await getDb()
      .insert(sessions)
      .values(
        [
          'raw-one-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
          'raw-two-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
        ].map((token) => ({
          token,
          userId,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 86_400_000),
          lastSeenAt: new Date(),
          userAgent: null,
          ipAddress: null,
          remember: true,
        })),
      );
    expect(await hashLegacySessionTokens()).toBe(2);
    expect((await storedTokens()).every((t) => /^[0-9a-f]{64}$/.test(t))).toBe(true);
    expect(await hashLegacySessionTokens()).toBe(0);
  });

  it('marks the current session in the list and keeps it on revoke-others', async () => {
    const mine = await createSession({ userId, userAgent: null, ipAddress: null });
    await createSession({ userId, userAgent: null, ipAddress: null });
    const res = await listSessions(cookieReq(mine.token));
    const body = (await res.json()) as { sessions: { id: string; current: boolean }[] };
    expect(body.sessions.filter((s) => s.current)).toHaveLength(1);
    expect(body.sessions.find((s) => s.current)!.id).toBe(
      hashSessionToken(mine.token).slice(0, 12),
    );
    expect(await revokeAllSessionsForUser(userId, mine.token)).toBe(1);
    expect(await getSessionByToken(mine.token)).not.toBeNull();
  });
});
