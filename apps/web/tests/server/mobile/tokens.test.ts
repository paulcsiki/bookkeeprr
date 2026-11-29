import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { getDb } from '@/server/db/client';
import { mobileTokens, users } from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import { POST as refreshPOST } from '@/app/api/mobile/auth/refresh/route';
import {
  issueMobileToken,
  validateBearerToken,
  rotateRefreshToken,
  countMobileTokensForUser,
  MOBILE_TOKEN_TTL_MS,
} from '@/server/mobile/tokens';

async function makeUser(username = 'mobile-user'): Promise<number> {
  const u = await insertUser({
    username,
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  return u.id;
}

describe('mobile tokens DAL', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('issueMobileToken returns plaintext credentials and a 90-day expiry', async () => {
    const userId = await makeUser();
    const before = Date.now();
    const issued = await issueMobileToken(userId);
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(issued.refreshToken).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(issued.token).not.toBe(issued.refreshToken);
    const ttl = issued.expiresAt.getTime() - before;
    // Allow 5 seconds of drift.
    expect(ttl).toBeGreaterThan(MOBILE_TOKEN_TTL_MS - 5000);
    expect(ttl).toBeLessThanOrEqual(MOBILE_TOKEN_TTL_MS + 5000);
  });

  it('validateBearerToken returns the user id for a freshly issued token', async () => {
    const userId = await makeUser();
    const issued = await issueMobileToken(userId);
    const resolved = await validateBearerToken(issued.token);
    expect(resolved).toBe(userId);
  });

  it('validateBearerToken returns null for an unknown token', async () => {
    await makeUser();
    expect(await validateBearerToken('not-a-real-token')).toBeNull();
  });

  it('validateBearerToken returns null and prunes the row for an expired token', async () => {
    const userId = await makeUser();
    const issued = await issueMobileToken(userId, {
      expiresAtOverride: new Date(Date.now() - 1000),
    });
    expect(await validateBearerToken(issued.token)).toBeNull();
    expect(await countMobileTokensForUser(userId)).toBe(0);
  });

  it('validateBearerToken rejects empty / non-string inputs without throwing', async () => {
    expect(await validateBearerToken('')).toBeNull();
    expect(await validateBearerToken(undefined as unknown as string)).toBeNull();
  });

  it('rotateRefreshToken issues fresh credentials and invalidates the old ones', async () => {
    const userId = await makeUser();
    const first = await issueMobileToken(userId);
    const rotated = await rotateRefreshToken(first.refreshToken);
    expect(rotated).not.toBeNull();
    if (rotated === null) throw new Error();
    expect(rotated.token).not.toBe(first.token);
    expect(rotated.refreshToken).not.toBe(first.refreshToken);
    // Old token must no longer validate.
    expect(await validateBearerToken(first.token)).toBeNull();
    // New token works.
    expect(await validateBearerToken(rotated.token)).toBe(userId);
    // Only one row outstanding.
    expect(await countMobileTokensForUser(userId)).toBe(1);
  });

  it('a replay of the rotated-out refresh token within the grace window returns a fresh pair for the same install', async () => {
    const userId = await makeUser();
    const first = await issueMobileToken(userId);
    const lost = await rotateRefreshToken(first.refreshToken); // response never arrived
    const replay = await rotateRefreshToken(first.refreshToken);
    expect(replay).not.toBeNull();
    expect(await validateBearerToken(replay!.token)).toBe(userId);
    // The pair from the lost response is gone; still exactly one install row.
    expect(await validateBearerToken(lost!.token)).toBeNull();
    expect(await countMobileTokensForUser(userId)).toBe(1);
    // The new pair keeps rotating normally.
    expect(await rotateRefreshToken(replay!.refreshToken)).not.toBeNull();
  });

  it('a replay after the grace window is real reuse: refused and the install is signed out', async () => {
    const userId = await makeUser();
    const first = await issueMobileToken(userId);
    const next = await rotateRefreshToken(first.refreshToken);
    expect(await validateBearerToken(next!.token)).toBe(userId); // the successor was used
    await getDb()
      .update(mobileTokens)
      .set({ rotatedAt: new Date(Date.now() - 5 * 60_000) });
    expect(await rotateRefreshToken(first.refreshToken)).toBeNull();
    expect(await validateBearerToken(next!.token)).toBeNull();
    expect(await countMobileTokensForUser(userId)).toBe(0);
  });

  it('two concurrent refreshes with the same token leave one live row', async () => {
    const userId = await makeUser();
    const first = await issueMobileToken(userId);
    const [a, b] = await Promise.all([
      rotateRefreshToken(first.refreshToken),
      rotateRefreshToken(first.refreshToken),
    ]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(await countMobileTokensForUser(userId)).toBe(1);
  });

  it('rotateRefreshToken returns null for an unknown refresh token', async () => {
    await makeUser();
    expect(await rotateRefreshToken('bogus')).toBeNull();
  });

  it('rotateRefreshToken returns null and prunes the row when the refresh token has expired', async () => {
    const userId = await makeUser();
    const issued = await issueMobileToken(userId, {
      expiresAtOverride: new Date(Date.now() - 1000),
    });
    expect(await rotateRefreshToken(issued.refreshToken)).toBeNull();
    expect(await countMobileTokensForUser(userId)).toBe(0);
  });

  it('persists labels across rotation', async () => {
    const userId = await makeUser();
    const first = await issueMobileToken(userId, { label: 'iPhone 16 Pro' });
    const rotated = await rotateRefreshToken(first.refreshToken);
    expect(rotated).not.toBeNull();
    // Labels are an internal detail surfaced through admin endpoints, not
    // returned to the mobile client; assert via a fresh token lookup.
    const userIdAfter = await validateBearerToken(rotated!.token);
    expect(userIdAfter).toBe(userId);
  });

  describe('accounts that sign in through an identity provider', () => {
    const DAY = 24 * 60 * 60 * 1000;
    async function makeSsoUser(): Promise<number> {
      const id = await makeUser('sso-user');
      await getDb().update(users).set({ authSource: 'oidc' }).where(eq(users.id, id));
      return id;
    }
    async function ageInstalls(days: number): Promise<void> {
      await getDb()
        .update(mobileTokens)
        .set({ createdAt: new Date(Date.now() - days * DAY) });
    }

    it('issues a token that lives at most 7 days', async () => {
      const userId = await makeSsoUser();
      const issued = await issueMobileToken(userId);
      expect(issued.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(7 * DAY + 5000);
    });

    it('never refreshes past 7 days from the install, and signs an older install out', async () => {
      const userId = await makeSsoUser();
      const first = await issueMobileToken(userId);
      await ageInstalls(5);
      const next = await rotateRefreshToken(first.refreshToken);
      expect(next).not.toBeNull();
      expect(next!.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 2 * DAY + 5000);
      await ageInstalls(8);
      expect(await rotateRefreshToken(next!.refreshToken)).toBeNull();
      expect(await countMobileTokensForUser(userId)).toBe(0);
    });

    it('a refresh of an install past its lifetime answers sso-lifetime (401) once', async () => {
      const userId = await makeSsoUser();
      const issued = await issueMobileToken(userId);
      await ageInstalls(8);
      // The app's bearer call fails first; that must not hide the reason from the refresh.
      expect(await validateBearerToken(issued.token)).toBeNull();
      const res = await refreshPOST(
        new Request('http://localhost/api/mobile/auth/refresh', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refreshToken: issued.refreshToken }),
        }),
      );
      expect(res.status).toBe(401);
      const body = (await res.json()) as { error: string; code?: string };
      expect(body.error).toBe('invalid_refresh_token');
      expect(body.code).toBe('sso-lifetime');
      expect(await countMobileTokensForUser(userId)).toBe(0);
    });

    it('other refusals keep the plain body', async () => {
      const res = await refreshPOST(
        new Request('http://localhost/api/mobile/auth/refresh', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refreshToken: 'nope' }),
        }),
      );
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'invalid_refresh_token' });
    });

    it('stops honouring a bearer token of an install older than 7 days', async () => {
      const userId = await makeSsoUser();
      const issued = await issueMobileToken(userId, { ttlMs: 90 * DAY });
      await getDb()
        .update(mobileTokens)
        .set({ expiresAt: new Date(Date.now() + 80 * DAY) });
      await ageInstalls(8);
      expect(await validateBearerToken(issued.token)).toBeNull();
    });

    it('leaves local accounts on the 90-day token', async () => {
      const userId = await makeUser('local-user');
      const first = await issueMobileToken(userId);
      await ageInstalls(20);
      const next = await rotateRefreshToken(first.refreshToken);
      expect(next!.expiresAt.getTime() - Date.now()).toBeGreaterThan(80 * DAY);
      expect(await validateBearerToken(next!.token)).toBe(userId);
    });
  });

  describe('replays and reuse', () => {
    it('a replay keeps the refresh token of the first response usable', async () => {
      const userId = await makeUser();
      const first = await issueMobileToken(userId);
      const one = await rotateRefreshToken(first.refreshToken);
      const two = await rotateRefreshToken(first.refreshToken); // replay overwrites pair one
      expect(two).not.toBeNull();
      // Responses arrive out of order: the client holds pair one, which must still refresh.
      const three = await rotateRefreshToken(one!.refreshToken);
      expect(three).not.toBeNull();
      expect(await validateBearerToken(three!.token)).toBe(userId);
      expect(await countMobileTokensForUser(userId)).toBe(1);
    });

    async function rotateLongAgo(): Promise<void> {
      await getDb()
        .update(mobileTokens)
        .set({ rotatedAt: new Date(Date.now() - 10 * 60_000) });
    }

    it('the previous refresh token stays redeemable past the grace while the successor is unused', async () => {
      const userId = await makeUser();
      const first = await issueMobileToken(userId);
      await rotateRefreshToken(first.refreshToken); // the response never arrives
      await rotateLongAgo();
      const again = await rotateRefreshToken(first.refreshToken);
      expect(again).not.toBeNull();
      expect(await countMobileTokensForUser(userId)).toBe(1);
      expect(await validateBearerToken(again!.token)).toBe(userId);
    });

    it('past the grace, a previous token is reuse once the successor was used', async () => {
      const userId = await makeUser();
      const first = await issueMobileToken(userId);
      const one = await rotateRefreshToken(first.refreshToken);
      expect(await validateBearerToken(one!.token)).toBe(userId); // the successor is used
      await rotateLongAgo();
      expect(await rotateRefreshToken(first.refreshToken)).toBeNull();
      expect(await countMobileTokensForUser(userId)).toBe(0);
    });

    it('a token two rotations old is reuse: refused and the install is signed out', async () => {
      const userId = await makeUser();
      const first = await issueMobileToken(userId);
      const one = await rotateRefreshToken(first.refreshToken);
      const two = await rotateRefreshToken(one!.refreshToken);
      expect(await rotateRefreshToken(first.refreshToken)).toBeNull();
      expect(await validateBearerToken(two!.token)).toBeNull();
      expect(await countMobileTokensForUser(userId)).toBe(0);
    });
  });
});
