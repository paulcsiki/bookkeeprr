import { createHash, randomBytes } from 'node:crypto';
import { and, eq, like, ne, sql } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { mobileTokens, users } from '@/server/db/schema';
import { withWriteLock } from '@/server/db/write-lock';

/** 90 days, matching the spec. */
export const MOBILE_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Installs of accounts that sign in through an identity provider (OIDC,
 * forward-auth) have an absolute lifetime, like their web sessions: the token
 * is never refreshed past this age, so the user pairs again through the
 * provider and is checked against it again.
 */
export const SSO_INSTALL_MAX_MS = 7 * 24 * 60 * 60 * 1000;

async function isSsoUser(userId: number): Promise<boolean> {
  const rows = await getDb()
    .select({ authSource: users.authSource })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0] !== undefined && rows[0].authSource !== 'local';
}

export type IssuedToken = {
  /** Plaintext bearer token. Only returned to the caller once. */
  token: string;
  /** Plaintext refresh token. Only returned to the caller once. */
  refreshToken: string;
  expiresAt: Date;
};

function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export type IssueMobileTokenOpts = {
  label?: string | null;
  /** The install this token belongs to (a refresh keeps it); default: a new one. */
  installId?: string;
  ttlMs?: number;
  /** Test-only: deterministic expiry. */
  expiresAtOverride?: Date;
};

export async function issueMobileToken(
  userId: number,
  opts: IssueMobileTokenOpts = {},
): Promise<IssuedToken> {
  const token = generateOpaqueToken();
  const refreshToken = generateOpaqueToken();
  const now = new Date();
  let expiresAt =
    opts.expiresAtOverride ?? new Date(now.getTime() + (opts.ttlMs ?? MOBILE_TOKEN_TTL_MS));
  if (opts.expiresAtOverride === undefined && (await isSsoUser(userId))) {
    expiresAt = new Date(Math.min(expiresAt.getTime(), now.getTime() + SSO_INSTALL_MAX_MS));
  }
  await withWriteLock(async () => {
    await getDb()
      .insert(mobileTokens)
      .values({
        userId,
        tokenHash: hashToken(token),
        refreshTokenHash: hashToken(refreshToken),
        expiresAt,
        createdAt: now,
        lastUsedAt: null,
        label: opts.label ?? null,
        installId: opts.installId ?? randomBytes(16).toString('base64url'),
      });
  });
  return { token, refreshToken, expiresAt };
}

/**
 * The install a token row belongs to. Rows from before install ids existed
 * have none: their own row id stands in (and a refresh carries it over), so
 * each such install still gets an id of its own that never changes.
 */
export function mobileInstallId(row: { id: number; installId: string | null }): string {
  return row.installId ?? `row-${row.id}`;
}

/**
 * Resolve a bearer token to its owning user id. Returns `null` for unknown,
 * expired, or malformed tokens.
 *
 * Updates `last_used_at` opportunistically on a hit (best-effort, no error
 * if the update races a delete).
 */
export async function validateBearerToken(token: string): Promise<number | null> {
  return (await resolveBearerToken(token))?.userId ?? null;
}

/** validateBearerToken, also naming the install the token belongs to. */
export async function resolveBearerToken(
  token: string,
): Promise<{ userId: number; installId: string } | null> {
  if (typeof token !== 'string' || token.length === 0) return null;
  const tokenHash = hashToken(token);
  const rows = await getDb()
    .select({ token: mobileTokens, authSource: users.authSource })
    .from(mobileTokens)
    .innerJoin(users, eq(users.id, mobileTokens.userId))
    .where(eq(mobileTokens.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0]?.token;
  if (row === undefined) return null;
  const now = new Date();
  const ssoCapped =
    rows[0]!.authSource !== 'local' &&
    row.createdAt.getTime() + SSO_INSTALL_MAX_MS <= now.getTime();
  if (ssoCapped) {
    // An identity-provider install past its absolute lifetime: refused, but the
    // row stays until the app's refresh attempt, which answers `sso-lifetime`
    // and then removes it.
    return null;
  }
  if (row.expiresAt <= now) {
    // Expired - opportunistically prune.
    await withWriteLock(async () => {
      await getDb().delete(mobileTokens).where(eq(mobileTokens.id, row.id));
    });
    return null;
  }
  await withWriteLock(async () => {
    await getDb()
      .update(mobileTokens)
      .set({
        lastUsedAt: new Date(),
        // The first use of a rotated pair closes the old token's open-ended replay.
        ...(row.rotatedAt !== null && row.successorUsedAt === null
          ? { successorUsedAt: new Date() }
          : {}),
      })
      .where(eq(mobileTokens.id, row.id));
  });
  return { userId: row.userId, installId: mobileInstallId(row) };
}

/** A rotated-out refresh token still works for this long (a lost response). */
export const REFRESH_REPLAY_GRACE_MS = 60_000;

type TokenRow = typeof mobileTokens.$inferSelect;
type SpentEntry = { h: string; w: boolean };

/** How many rotated-away refresh hashes an install remembers (reuse detection). */
const SPENT_HISTORY = 8;

function parseSpent(raw: string | null): SpentEntry[] {
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (e): e is SpentEntry =>
        typeof e === 'object' && e !== null && typeof e.h === 'string' && typeof e.w === 'boolean',
    );
  } catch {
    return [];
  }
}

/**
 * The row a refresh token belongs to, and what it is to that row: the current
 * token, a spent one still replayable in the grace window (`replayable`, a
 * lost response) or a spent one that is only reuse evidence.
 */
async function findByRefreshHash(
  refreshHash: string,
): Promise<{ row: TokenRow; kind: 'current' | 'spent'; replayable: boolean } | undefined> {
  const db = getDb();
  const current = (
    await db
      .select()
      .from(mobileTokens)
      .where(eq(mobileTokens.refreshTokenHash, refreshHash))
      .limit(1)
  )[0];
  if (current !== undefined) return { row: current, kind: 'current', replayable: true };
  // `refreshHash` is 64 hex characters, so it is safe inside a LIKE pattern.
  const spent = (
    await db
      .select()
      .from(mobileTokens)
      .where(
        // The previous column covers rows rotated before the history existed.
        sql`${mobileTokens.previousRefreshHash} = ${refreshHash} or ${like(
          mobileTokens.spentRefreshHashes,
          `%"${refreshHash}"%`,
        )}`,
      )
      .limit(1)
  )[0];
  if (spent === undefined) return undefined;
  const entry = parseSpent(spent.spentRefreshHashes).find((e) => e.h === refreshHash);
  // No history entry: the single previous hash of an older row (always the last rotation).
  return { row: spent, kind: 'spent', replayable: entry === undefined ? true : entry.w };
}

/**
 * Exchange a refresh token for a fresh token + refresh-token pair, in place on
 * the install's row (read and write under one lock, so concurrent calls cannot
 * leave two live rows). The old bearer token and refresh token stop working
 * at once, except that the refresh tokens rotated out within the last
 * `REFRESH_REPLAY_GRACE_MS` are accepted again (the app never saw a response
 * and retries, or two responses crossed): that replay returns another fresh
 * pair for the same install and keeps every token of the window usable. The
 * window stays open past those seconds until the successor pair has been
 * used once. A spent token presented after that, or one from an earlier
 * rotation, is reuse: the install's row is deleted and the call returns `null`. Also `null`
 * when the refresh token is unknown or expired. An install of an account that
 * signs in through an identity provider is never extended past
 * `SSO_INSTALL_MAX_MS` from its creation (older ones are signed out).
 */
export async function rotateRefreshToken(
  refreshToken: string,
  opts: { backfillLabel?: string | null } = {},
): Promise<IssuedToken | null> {
  const r = await rotateRefreshTokenDetailed(refreshToken, opts);
  return r.kind === 'ok' ? r.issued : null;
}

/** rotateRefreshToken, telling an identity-provider install past its lifetime apart. */
export type RotateResult =
  { kind: 'ok'; issued: IssuedToken } | { kind: 'sso-lifetime' } | { kind: 'invalid' };

export async function rotateRefreshTokenDetailed(
  refreshToken: string,
  opts: { backfillLabel?: string | null } = {},
): Promise<RotateResult> {
  const invalid: RotateResult = { kind: 'invalid' };
  if (typeof refreshToken !== 'string' || refreshToken.length === 0) return invalid;
  const refreshHash = hashToken(refreshToken);
  // An unknown token (the anonymous flood case) is turned away on a plain
  // read: only a real candidate takes the global write lock, and the row is
  // read again under it.
  if ((await findByRefreshHash(refreshHash)) === undefined) return invalid;
  return withWriteLock(async (): Promise<RotateResult> => {
    const db = getDb();
    const found = await findByRefreshHash(refreshHash);
    if (found === undefined) return invalid;
    const { row } = found;
    const now = new Date();
    const ssoLimit = (await isSsoUser(row.userId))
      ? row.createdAt.getTime() + SSO_INSTALL_MAX_MS
      : Infinity;
    if (ssoLimit <= now.getTime()) {
      await db.delete(mobileTokens).where(eq(mobileTokens.id, row.id));
      return { kind: 'sso-lifetime' };
    }
    if (row.expiresAt <= now) {
      await db.delete(mobileTokens).where(eq(mobileTokens.id, row.id));
      return invalid;
    }
    const replay = found.kind === 'spent';
    if (
      replay &&
      (!found.replayable ||
        row.rotatedAt === null ||
        // Past the grace window a replay is reuse only once the successor
        // pair has been used; before that the phone may simply never have
        // received it.
        (now.getTime() - row.rotatedAt.getTime() > REFRESH_REPLAY_GRACE_MS &&
          row.successorUsedAt !== null))
    ) {
      await db.delete(mobileTokens).where(eq(mobileTokens.id, row.id));
      return invalid;
    }
    const token = generateOpaqueToken();
    const newRefresh = generateOpaqueToken();
    const expiresAt = new Date(Math.min(now.getTime() + MOBILE_TOKEN_TTL_MS, ssoLimit));
    // The token being replaced joins the history. A fresh rotation starts a
    // new window (older entries stop being replayable); a replay adds to the
    // window already open, so every token handed out in it keeps working.
    const history = parseSpent(row.spentRefreshHashes).map((e) => ({
      ...e,
      w: replay ? e.w : false,
    }));
    if (row.previousRefreshHash !== null && !history.some((e) => e.h === row.previousRefreshHash)) {
      history.push({ h: row.previousRefreshHash, w: replay });
    }
    const spent = [{ h: row.refreshTokenHash, w: true }, ...history].slice(0, SPENT_HISTORY);
    await db
      .update(mobileTokens)
      .set({
        tokenHash: hashToken(token),
        refreshTokenHash: hashToken(newRefresh),
        expiresAt,
        previousRefreshHash: replay ? row.previousRefreshHash : row.refreshTokenHash,
        // A replay keeps the original window, so it cannot be extended by repeating it.
        rotatedAt: replay ? row.rotatedAt : now,
        // The pair issued now has not been used yet.
        successorUsedAt: null,
        spentRefreshHashes: JSON.stringify(spent),
        installId: mobileInstallId(row),
        // Only fills a missing label; an existing one is never overwritten.
        ...(row.label === null && opts.backfillLabel ? { label: opts.backfillLabel } : {}),
      })
      .where(eq(mobileTokens.id, row.id));
    return { kind: 'ok', issued: { token, refreshToken: newRefresh, expiresAt } };
  });
}

/** Test/admin helper: count outstanding tokens for a user. */
export async function countMobileTokensForUser(userId: number): Promise<number> {
  const rows = await getDb()
    .select({ id: mobileTokens.id })
    .from(mobileTokens)
    .where(eq(mobileTokens.userId, userId));
  return rows.length;
}

/** Delete all mobile tokens for a user (see signOutEverywhere). */
/** Delete every mobile token of a user, except the one `exceptToken` names. */
export async function deleteAllMobileTokensForUser(
  userId: number,
  exceptToken?: string | null,
): Promise<void> {
  const where =
    exceptToken !== undefined && exceptToken !== null
      ? and(eq(mobileTokens.userId, userId), ne(mobileTokens.tokenHash, hashToken(exceptToken)))
      : eq(mobileTokens.userId, userId);
  await withWriteLock(async () => {
    await getDb().delete(mobileTokens).where(where);
  });
}

/** One paired app install, as the Account > Devices page lists it. */
export type MobileDevice = {
  id: number;
  label: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
  /** True for the token the request was made with. */
  current: boolean;
};

/** The user's paired phones (one row per live token), most recently used first. */
export async function listMobileDevicesForUser(
  userId: number,
  currentToken?: string | null,
): Promise<MobileDevice[]> {
  const currentHash =
    currentToken !== undefined && currentToken !== null ? hashToken(currentToken) : null;
  const now = Date.now();
  const rows = await getDb().select().from(mobileTokens).where(eq(mobileTokens.userId, userId));
  return rows
    .filter((r) => r.expiresAt.getTime() > now)
    .sort(
      (a, b) => (b.lastUsedAt ?? b.createdAt).getTime() - (a.lastUsedAt ?? a.createdAt).getTime(),
    )
    .map((r) => ({
      id: r.id,
      label: r.label,
      createdAt: r.createdAt,
      lastUsedAt: r.lastUsedAt,
      expiresAt: r.expiresAt,
      current: currentHash !== null && r.tokenHash === currentHash,
    }));
}

/** Revoke one of the user's paired phones by row id. False when it is not theirs. */
export async function revokeMobileDevice(userId: number, id: number): Promise<boolean> {
  return withWriteLock(async () => {
    const deleted = await getDb()
      .delete(mobileTokens)
      .where(and(eq(mobileTokens.userId, userId), eq(mobileTokens.id, id)))
      .returning({ id: mobileTokens.id });
    return deleted.length > 0;
  });
}

/** Delete the token a request was made with (the app's own sign-out). */
export async function revokeMobileToken(token: string): Promise<void> {
  await withWriteLock(async () => {
    await getDb()
      .delete(mobileTokens)
      .where(eq(mobileTokens.tokenHash, hashToken(token)));
  });
}
