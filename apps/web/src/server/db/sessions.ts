import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, lt, like, ne, sql } from 'drizzle-orm';
import { getDb } from './client';
import { sessions, users, type SessionRow } from './schema';
import { withWriteLock } from './write-lock';
import { generateSessionToken } from '@/server/auth/session-token';

const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const REFRESH_DEBOUNCE_MS = 60_000;
/** The rolling expiry is rewritten (and the cookie re-issued) at most this often. */
const EXTEND_STEP_MS = 24 * 60 * 60 * 1000;

/**
 * Accounts that sign in through an identity provider (OIDC, forward-auth) have
 * an absolute session lifetime: the session is never rolled past this age, so
 * the user goes back through the provider and is checked against it again.
 */
const SSO_SESSION_MAX_MS = 7 * 24 * 60 * 60 * 1000;

async function isSsoUser(userId: number): Promise<boolean> {
  const rows = await getDb()
    .select({ authSource: users.authSource })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0] !== undefined && rows[0].authSource !== 'local';
}

/**
 * Sessions are stored by the SHA-256 (hex) of the cookie token, so a copy of
 * the database or a backup holds no usable session. The plaintext token exists
 * only in the cookie (and in createSession's return value, to set it).
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

const HASHED = /^[0-9a-f]{64}$/;

/** Stored forms a presented cookie token may match: its hash, and the raw value for rows not yet hashed. */
function storedForms(token: string): string[] {
  const hashed = hashSessionToken(token);
  // A value that already looks like a hash is never accepted as a legacy raw
  // token, or a leaked hash could be replayed as a cookie.
  return HASHED.test(token) ? [hashed] : [hashed, token];
}

export type CreateSessionInput = {
  userId: number;
  userAgent: string | null;
  ipAddress: string | null;
  ttlMs?: number;
  /** "Keep me signed in" (default true); see sessions.remember. */
  remember?: boolean;
  expiresAtOverride?: Date; // test-only convenience
  lastSeenAtOverride?: Date; // test-only convenience
};

/** Creates a session. The returned row's `token` is the PLAINTEXT cookie value. */
export async function createSession(input: CreateSessionInput): Promise<SessionRow> {
  return withWriteLock(async () => {
    const token = generateSessionToken();
    const now = new Date();
    const ttl = input.ttlMs ?? DEFAULT_TTL_MS;
    const expiresAt =
      input.expiresAtOverride ??
      new Date(
        now.getTime() + ((await isSsoUser(input.userId)) ? Math.min(ttl, SSO_SESSION_MAX_MS) : ttl),
      );
    const lastSeenAt = input.lastSeenAtOverride ?? now;
    const [row] = await getDb()
      .insert(sessions)
      .values({
        token: hashSessionToken(token),
        userId: input.userId,
        createdAt: now,
        expiresAt,
        lastSeenAt,
        userAgent: input.userAgent,
        ipAddress: input.ipAddress,
        remember: input.remember ?? true,
      })
      .returning();
    if (!row) throw new Error('createSession: insert returned no row');
    return { ...row, token };
  });
}

/** Looks a session up by its cookie token. The returned row's `token` is the stored hash. */
export async function getSessionByToken(token: string): Promise<SessionRow | null> {
  const hashed = hashSessionToken(token);
  const rows = await getDb().select().from(sessions).where(eq(sessions.token, hashed)).limit(1);
  if (rows[0] !== undefined) return rows[0];
  if (HASHED.test(token)) return null;
  // A row written before tokens were hashed: hash it in place now.
  const legacy = await getDb().select().from(sessions).where(eq(sessions.token, token)).limit(1);
  if (legacy[0] === undefined) return null;
  await withWriteLock(() =>
    getDb().update(sessions).set({ token: hashed }).where(eq(sessions.token, token)),
  );
  return { ...legacy[0], token: hashed };
}

/**
 * Startup migration: replace every stored plaintext token with its hash, so
 * nobody is signed out and the database stops holding usable tokens.
 */
export async function hashLegacySessionTokens(): Promise<number> {
  const rows = await getDb().select({ token: sessions.token }).from(sessions);
  const legacy = rows.map((r) => r.token).filter((t) => !HASHED.test(t));
  if (legacy.length === 0) return 0;
  await withWriteLock(async () => {
    for (const t of legacy) {
      await getDb()
        .update(sessions)
        .set({ token: hashSessionToken(t) })
        .where(eq(sessions.token, t));
    }
  });
  return legacy.length;
}

/**
 * Record activity on a session: bumps `last_seen_at` (at most once a minute)
 * and rolls the expiry forward to 30 days from now, at most once a day.
 * Returns true when the expiry moved, so the caller can re-issue the cookie.
 */
export async function refreshSession(token: string): Promise<boolean> {
  const current = await getSessionByToken(token);
  if (current === null) return false;
  const now = Date.now();
  if (now - current.lastSeenAt.getTime() < REFRESH_DEBOUNCE_MS) return false;
  let newExpiry = now + DEFAULT_TTL_MS;
  if (await isSsoUser(current.userId)) {
    newExpiry = Math.min(newExpiry, current.createdAt.getTime() + SSO_SESSION_MAX_MS);
  }
  const extend =
    newExpiry > current.expiresAt.getTime() &&
    current.expiresAt.getTime() < now + DEFAULT_TTL_MS - EXTEND_STEP_MS;
  await withWriteLock(() =>
    getDb()
      .update(sessions)
      .set(
        extend
          ? { lastSeenAt: new Date(now), expiresAt: new Date(newExpiry) }
          : { lastSeenAt: new Date(now) },
      )
      .where(eq(sessions.token, current.token)),
  );
  return extend;
}

export async function revokeSession(token: string): Promise<void> {
  await withWriteLock(() =>
    getDb()
      .delete(sessions)
      .where(inArray(sessions.token, storedForms(token))),
  );
}

/** Revoke every session of a user, except `exceptToken` when given. */
export async function revokeAllSessionsForUser(
  userId: number,
  exceptToken?: string | null,
): Promise<number> {
  const where =
    exceptToken !== undefined && exceptToken !== null
      ? and(
          eq(sessions.userId, userId),
          ...storedForms(exceptToken).map((t) => ne(sessions.token, t)),
        )
      : eq(sessions.userId, userId);
  return withWriteLock(async () => {
    const before = await getDb()
      .select({ count: sql<number>`count(*)` })
      .from(sessions)
      .where(where);
    const count = Number(before[0]?.count ?? 0);
    await getDb().delete(sessions).where(where);
    return count;
  });
}

export async function listSessionsForUser(userId: number): Promise<SessionRow[]> {
  return getDb()
    .select()
    .from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.lastSeenAt));
}

/** Revoke one of a user's sessions by a prefix of its stored hash (the id the session list shows). */
export async function revokeSessionByPrefix(
  userId: number,
  tokenPrefix: string,
): Promise<{ ok: true } | { error: 'not_found' | 'ambiguous' }> {
  return withWriteLock(async () => {
    const rows = await getDb()
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), like(sessions.token, `${tokenPrefix}%`)));
    if (rows.length === 0) return { error: 'not_found' };
    if (rows.length > 1) return { error: 'ambiguous' };
    await getDb().delete(sessions).where(eq(sessions.token, rows[0]!.token));
    return { ok: true };
  });
}

export async function pruneExpiredSessions(): Promise<number> {
  return withWriteLock(async () => {
    const now = new Date();
    const before = await getDb()
      .select({ count: sql<number>`count(*)` })
      .from(sessions)
      .where(lt(sessions.expiresAt, now));
    const count = Number(before[0]?.count ?? 0);
    await getDb().delete(sessions).where(lt(sessions.expiresAt, now));
    return count;
  });
}
