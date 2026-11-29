import { and, eq, gt, isNull, lt, notInArray } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import {
  oauthAuthCodes,
  oauthClients,
  oauthGrants,
  oauthTokens,
  type OauthAuthCodeRow,
  type OauthClientRow,
  type OauthGrantRow,
} from '@/server/db/schema';
import { withWriteLock } from '@/server/db/write-lock';
import { generateToken, hashToken } from './crypto';

export type OauthAccess = 'full' | 'read';
export type GrantDays = 7 | 30 | 90;
export const GRANT_DAYS: readonly GrantDays[] = [7, 30, 90];

const DAY_MS = 24 * 60 * 60 * 1000;
const AUTH_CODE_TTL_MS = 60_000;
const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
const REFRESH_RETRY_GRACE_MS = 10_000;
const LAST_USED_THROTTLE_MS = 60_000;
const PURGE_GRACE_MS = 30 * DAY_MS;

function assertDays(days: number): asserts days is GrantDays {
  if (!(GRANT_DAYS as readonly number[]).includes(days)) {
    throw new Error(`invalid grant duration: ${days} (expected 7, 30 or 90)`);
  }
}

function assertAccess(access: string): asserts access is OauthAccess {
  if (access !== 'full' && access !== 'read') {
    throw new Error(`invalid access: ${access} (expected full or read)`);
  }
}

// ---------- clients ----------

export async function registerClient(input: {
  clientName: string;
  redirectUris: string[];
  clientUri?: string | null;
  logoUri?: string | null;
  isManual?: boolean;
}): Promise<OauthClientRow> {
  return withWriteLock(async () => {
    const [row] = await getDb()
      .insert(oauthClients)
      .values({
        clientId: generateToken('cid_'),
        clientName: input.clientName,
        redirectUrisJson: JSON.stringify(input.redirectUris),
        clientUri: input.clientUri ?? null,
        logoUri: input.logoUri ?? null,
        isManual: input.isManual ?? false,
      })
      .returning();
    return row!;
  });
}

/** Remove a client (and, by cascade, its grants and tokens). */
export async function deleteClientById(id: number): Promise<void> {
  await withWriteLock(async () => {
    await getDb().delete(oauthClients).where(eq(oauthClients.id, id));
  });
}

export async function getClientByClientId(clientId: string): Promise<OauthClientRow | null> {
  const rows = await getDb()
    .select()
    .from(oauthClients)
    .where(eq(oauthClients.clientId, clientId))
    .limit(1);
  return rows[0] ?? null;
}

// ---------- authorization codes ----------

export async function createAuthCode(input: {
  userId: number;
  clientId: number;
  redirectUri: string;
  codeChallenge: string;
  access: OauthAccess;
  days: GrantDays;
  resource: string | null;
  now?: Date;
}): Promise<string> {
  assertDays(input.days);
  assertAccess(input.access);
  const now = input.now ?? new Date();
  const code = generateToken('code_');
  await withWriteLock(async () => {
    await getDb()
      .insert(oauthAuthCodes)
      .values({
        codeHash: hashToken(code),
        userId: input.userId,
        clientId: input.clientId,
        redirectUri: input.redirectUri,
        codeChallenge: input.codeChallenge,
        access: input.access,
        days: input.days,
        resource: input.resource,
        expiresAt: new Date(now.getTime() + AUTH_CODE_TTL_MS),
      });
  });
  return code;
}

/** Atomically marks the code used; null if unknown, expired or already used. */
export async function consumeAuthCode(
  code: string,
  now: Date = new Date(),
): Promise<OauthAuthCodeRow | null> {
  return withWriteLock(async () => {
    const rows = await getDb()
      .update(oauthAuthCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(oauthAuthCodes.codeHash, hashToken(code)),
          isNull(oauthAuthCodes.usedAt),
          gt(oauthAuthCodes.expiresAt, now),
        ),
      )
      .returning();
    return rows[0] ?? null;
  });
}

// ---------- grants ----------

export async function createGrant(input: {
  userId: number;
  clientId: number;
  access: OauthAccess;
  days: GrantDays;
  label?: string | null;
  now?: Date;
}): Promise<OauthGrantRow> {
  assertDays(input.days);
  assertAccess(input.access);
  const now = input.now ?? new Date();
  return withWriteLock(async () => {
    const [row] = await getDb()
      .insert(oauthGrants)
      .values({
        userId: input.userId,
        clientId: input.clientId,
        access: input.access,
        expiresAt: new Date(now.getTime() + input.days * DAY_MS),
        createdAt: now,
        label: input.label ?? null,
      })
      .returning();
    return row!;
  });
}

export async function revokeGrant(grantId: number, userId?: number): Promise<boolean> {
  return withWriteLock(async () => {
    const conds = [eq(oauthGrants.id, grantId), isNull(oauthGrants.revokedAt)];
    if (userId !== undefined) conds.push(eq(oauthGrants.userId, userId));
    const rows = await getDb()
      .update(oauthGrants)
      .set({ revokedAt: new Date() })
      .where(and(...conds))
      .returning({ id: oauthGrants.id });
    return rows.length > 0;
  });
}

export async function revokeAllGrantsForUser(userId: number): Promise<number> {
  return withWriteLock(async () => {
    const rows = await getDb()
      .update(oauthGrants)
      .set({ revokedAt: new Date() })
      .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
      .returning({ id: oauthGrants.id });
    return rows.length;
  });
}

export async function listActiveGrantsForUser(
  userId: number,
  now: Date = new Date(),
): Promise<Array<OauthGrantRow & { clientName: string; isManual: boolean }>> {
  const rows = await getDb()
    .select({
      grant: oauthGrants,
      clientName: oauthClients.clientName,
      isManual: oauthClients.isManual,
    })
    .from(oauthGrants)
    .innerJoin(oauthClients, eq(oauthClients.id, oauthGrants.clientId))
    .where(
      and(
        eq(oauthGrants.userId, userId),
        isNull(oauthGrants.revokedAt),
        gt(oauthGrants.expiresAt, now),
      ),
    )
    .orderBy(oauthGrants.id);
  return rows.map((r) => ({ ...r.grant, clientName: r.clientName, isManual: r.isManual }));
}

// ---------- tokens ----------

type Db = ReturnType<typeof getDb>;

/** Inserts an access + refresh row; caller must hold the write lock. */
async function insertPair(
  db: Db,
  grant: OauthGrantRow,
  now: Date,
): Promise<{ accessToken: string; refreshToken: string; accessExpiresAt: Date }> {
  const accessToken = generateToken('bkm_');
  const refreshToken = generateToken('bkmr_');
  const accessExpiresAt = new Date(
    Math.min(now.getTime() + ACCESS_TOKEN_TTL_MS, grant.expiresAt.getTime()),
  );
  await db.insert(oauthTokens).values([
    {
      grantId: grant.id,
      kind: 'access',
      tokenHash: hashToken(accessToken),
      expiresAt: accessExpiresAt,
      createdAt: now,
    },
    {
      grantId: grant.id,
      kind: 'refresh',
      tokenHash: hashToken(refreshToken),
      expiresAt: grant.expiresAt,
      createdAt: now,
    },
  ]);
  return { accessToken, refreshToken, accessExpiresAt };
}

export async function issueTokenPair(
  grant: OauthGrantRow,
  now: Date = new Date(),
): Promise<{ accessToken: string; refreshToken: string; accessExpiresAt: Date }> {
  return withWriteLock(() => insertPair(getDb(), grant, now));
}

/** Access token (no refresh) that lives as long as the grant. */
export async function issueManualAccessToken(grant: OauthGrantRow): Promise<string> {
  const token = generateToken('bkm_');
  await withWriteLock(async () => {
    await getDb()
      .insert(oauthTokens)
      .values({
        grantId: grant.id,
        kind: 'access',
        tokenHash: hashToken(token),
        expiresAt: grant.expiresAt,
      });
  });
  return token;
}

export type RotateResult =
  | {
      kind: 'ok';
      grant: OauthGrantRow;
      accessToken: string;
      refreshToken: string;
      accessExpiresAt: Date;
    }
  | { kind: 'invalid' }
  | { kind: 'wrong_client' }
  | { kind: 'reuse_revoked' };

export async function rotateRefreshToken(
  refreshToken: string,
  now: Date = new Date(),
  /** When set, a token whose grant belongs to another client is refused untouched. */
  expectedClientId?: number,
): Promise<RotateResult> {
  return withWriteLock(async (): Promise<RotateResult> => {
    const db = getDb();
    const rows = await db
      .select({ token: oauthTokens, grant: oauthGrants })
      .from(oauthTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
      .where(
        and(eq(oauthTokens.tokenHash, hashToken(refreshToken)), eq(oauthTokens.kind, 'refresh')),
      )
      .limit(1);
    const hit = rows[0];
    if (hit === undefined) return { kind: 'invalid' };
    const { token, grant } = hit;
    if (expectedClientId !== undefined && grant.clientId !== expectedClientId) {
      return { kind: 'wrong_client' };
    }
    if (grant.revokedAt !== null) return { kind: 'invalid' };
    if (grant.expiresAt <= now || token.expiresAt <= now) return { kind: 'invalid' };

    if (token.rotatedAt !== null) {
      if (now.getTime() - token.rotatedAt.getTime() > REFRESH_RETRY_GRACE_MS) {
        await db.update(oauthGrants).set({ revokedAt: now }).where(eq(oauthGrants.id, grant.id));
        return { kind: 'reuse_revoked' };
      }
      // Retry within the grace window: hand out a fresh pair.
      return { kind: 'ok', grant, ...(await insertPair(db, grant, now)) };
    }

    await db.update(oauthTokens).set({ rotatedAt: now }).where(eq(oauthTokens.id, token.id));
    return { kind: 'ok', grant, ...(await insertPair(db, grant, now)) };
  });
}

export async function resolveAccessToken(
  token: string,
  now: Date = new Date(),
): Promise<{ grant: OauthGrantRow; client: OauthClientRow } | null> {
  const db = getDb();
  const rows = await db
    .select({ token: oauthTokens, grant: oauthGrants, client: oauthClients })
    .from(oauthTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
    .innerJoin(oauthClients, eq(oauthClients.id, oauthGrants.clientId))
    .where(and(eq(oauthTokens.tokenHash, hashToken(token)), eq(oauthTokens.kind, 'access')))
    .limit(1);
  const hit = rows[0];
  if (hit === undefined) return null;
  const { grant, client } = hit;
  if (hit.token.expiresAt <= now) return null;
  if (grant.revokedAt !== null || grant.expiresAt <= now) return null;

  const stale = (d: Date | null) =>
    d === null || now.getTime() - d.getTime() >= LAST_USED_THROTTLE_MS;
  if (stale(grant.lastUsedAt) || stale(client.lastUsedAt)) {
    await withWriteLock(async () => {
      if (stale(grant.lastUsedAt)) {
        await db.update(oauthGrants).set({ lastUsedAt: now }).where(eq(oauthGrants.id, grant.id));
      }
      if (stale(client.lastUsedAt)) {
        await db
          .update(oauthClients)
          .set({ lastUsedAt: now })
          .where(eq(oauthClients.id, client.id));
      }
    });
  }
  return { grant, client };
}

/** Revoke the grant behind an access or refresh token. */
export async function revokeToken(token: string): Promise<void> {
  await withWriteLock(async () => {
    const db = getDb();
    const rows = await db
      .select({ grantId: oauthTokens.grantId })
      .from(oauthTokens)
      .where(eq(oauthTokens.tokenHash, hashToken(token)))
      .limit(1);
    const hit = rows[0];
    if (hit === undefined) return;
    await db
      .update(oauthGrants)
      .set({ revokedAt: new Date() })
      .where(and(eq(oauthGrants.id, hit.grantId), isNull(oauthGrants.revokedAt)));
  });
}

// ---------- housekeeping ----------

export async function purgeExpiredOauth(
  now: Date = new Date(),
): Promise<{ codes: number; tokens: number; grants: number; clients: number }> {
  return withWriteLock(async () => {
    const db = getDb();
    const cutoff = new Date(now.getTime() - PURGE_GRACE_MS);
    const codes = await db
      .delete(oauthAuthCodes)
      .where(lt(oauthAuthCodes.expiresAt, now))
      .returning({ id: oauthAuthCodes.id });
    const tokens = await db
      .delete(oauthTokens)
      .where(lt(oauthTokens.expiresAt, now))
      .returning({ id: oauthTokens.id });
    const grants = await db
      .delete(oauthGrants)
      .where(lt(oauthGrants.expiresAt, cutoff))
      .returning({ id: oauthGrants.id });
    const withGrants = db.select({ id: oauthGrants.clientId }).from(oauthGrants);
    const clients = await db
      .delete(oauthClients)
      .where(
        and(
          eq(oauthClients.isManual, false),
          lt(oauthClients.createdAt, cutoff),
          notInArray(oauthClients.id, withGrants),
        ),
      )
      .returning({ id: oauthClients.id });
    return {
      codes: codes.length,
      tokens: tokens.length,
      grants: grants.length,
      clients: clients.length,
    };
  });
}
