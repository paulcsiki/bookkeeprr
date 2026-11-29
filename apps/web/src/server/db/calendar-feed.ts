import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { safeEqual } from '../auth/signing-secret';
import { getDb } from './client';
import { settings } from './schema';
import { defineSetting } from './settings';
import { withWriteLock } from './write-lock';

// Per-user, read-only iCal feed tokens. A calendar app can't send a Bearer
// header, so the feed URL carries this token instead. It only unlocks
// GET /api/calendar/feed.ics, never the rest of the API, and is kept in the
// settings table under two keys: user -> token (to show the link again) and
// sha256(token) -> user (to resolve a feed request). The reverse key holds a
// digest, not the token, and the final check is constant-time.

const TokenValue = z.object({ token: z.string().min(1) }).nullable();
const UserValue = z.object({ userId: z.number().int().positive() }).nullable();

const tokenSetting = (userId: number) =>
  defineSetting(`calendar.feed_token.${userId}`, TokenValue, null);
const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');
const userSetting = (token: string) =>
  defineSetting(`calendar.feed_user.${tokenDigest(token)}`, UserValue, null);

function newToken(): string {
  return randomBytes(24).toString('base64url');
}

async function deleteKey(key: string): Promise<void> {
  await withWriteLock(() => getDb().delete(settings).where(eq(settings.key, key)));
}

async function issue(userId: number): Promise<string> {
  const token = newToken();
  await userSetting(token).set({ userId });
  await tokenSetting(userId).set({ token });
  return token;
}

/** The user's feed token, created on first use. */
export async function getOrCreateCalendarFeedToken(userId: number): Promise<string> {
  const current = await tokenSetting(userId).get();
  if (current) return current.token;
  return issue(userId);
}

/** Replace the user's feed token; the old link stops working. */
export async function rotateCalendarFeedToken(userId: number): Promise<string> {
  const current = await tokenSetting(userId).get();
  if (current) await deleteKey(userSetting(current.token).key);
  return issue(userId);
}

/**
 * Rotate the user's feed token when one exists (sign out everywhere). A user
 * who never opened the feed keeps having none.
 */
export async function rotateCalendarFeedTokenIfIssued(userId: number): Promise<void> {
  if ((await tokenSetting(userId).get()) !== null) await rotateCalendarFeedToken(userId);
}

/** The user a feed token belongs to, or null for an unknown or replaced token. */
export async function resolveCalendarFeedToken(token: string): Promise<number | null> {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null;
  const found = await userSetting(token).get();
  if (!found) return null;
  // Guard against a stale reverse key: the user's current token must match.
  const current = await tokenSetting(found.userId).get();
  return current && safeEqual(current.token, token) ? found.userId : null;
}
