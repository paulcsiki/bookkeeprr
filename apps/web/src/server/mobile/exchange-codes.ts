import { createHash, randomBytes } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { mobileExchangeCodes } from '@/server/db/schema';
import { withWriteLock } from '@/server/db/write-lock';

/** Spec: 60-second TTL. */
export const EXCHANGE_CODE_TTL_MS = 60 * 1000;

/**
 * QR pairing codes sit on a screen while the user finds their phone, so they
 * get a longer window than the 60s handoff code that rides a redirect. The
 * value lives in @bookkeeprr/logic so web and mobile agree on it.
 */
export { PAIR_CODE_TTL_MS } from '@bookkeeprr/logic';

function generateCode(): string {
  return randomBytes(32).toString('base64url');
}

function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

export type CreateExchangeCodeOpts = {
  ttlMs?: number;
  /** Test-only deterministic expiry. */
  expiresAtOverride?: Date;
};

/**
 * Create a short-lived exchange code bound to `userId`. Returns the plaintext
 * code (only the sha256 hash is persisted). The login flow embeds the
 * plaintext code in the `?exchange=…` query parameter on the
 * `bookkeeprr://` redirect; the mobile client immediately trades it for a
 * bearer token via `/api/mobile/exchange`.
 */
export async function createExchangeCode(
  userId: number,
  opts: CreateExchangeCodeOpts = {},
): Promise<string> {
  const code = generateCode();
  const now = new Date();
  const expiresAt =
    opts.expiresAtOverride ?? new Date(now.getTime() + (opts.ttlMs ?? EXCHANGE_CODE_TTL_MS));
  await withWriteLock(async () => {
    await getDb()
      .insert(mobileExchangeCodes)
      .values({
        codeHash: hashCode(code),
        userId,
        expiresAt,
        createdAt: now,
      });
  });
  return code;
}

/**
 * Consume an exchange code. Returns the owning `userId` on success, `null`
 * otherwise. Codes are single-use — the row is deleted regardless of
 * whether the code was still valid (defense in depth against double-spend).
 */
export async function consumeExchangeCode(code: string): Promise<number | null> {
  if (typeof code !== 'string' || code.length === 0) return null;
  const codeHash = hashCode(code);
  // Unknown codes (the anonymous flood case) are turned away on a plain read;
  // only a real candidate takes the global write lock, and it is read again
  // under it so two racing calls cannot both spend the code.
  const known = await getDb()
    .select({ id: mobileExchangeCodes.id })
    .from(mobileExchangeCodes)
    .where(eq(mobileExchangeCodes.codeHash, codeHash))
    .limit(1);
  if (known[0] === undefined) return null;
  return withWriteLock(async () => {
    const rows = await getDb()
      .select()
      .from(mobileExchangeCodes)
      .where(eq(mobileExchangeCodes.codeHash, codeHash))
      .limit(1);
    const row = rows[0];
    if (row === undefined) return null;
    // Single-use: delete the row up-front so a duplicate consumeExchangeCode
    // call returns null even if the original was still in its TTL window.
    await getDb().delete(mobileExchangeCodes).where(eq(mobileExchangeCodes.id, row.id));
    if (row.expiresAt <= new Date()) return null;
    return row.userId;
  });
}

/**
 * Revoke one still-unredeemed code, but only when it belongs to `userId`.
 * Used by pair-code "Regenerate" so the code it replaces stops working. A
 * code that is unknown, already redeemed (its row is gone) or owned by
 * another user is left alone; returns whether a row was deleted. The lookup
 * is by hash, exactly like consumeExchangeCode, so the plaintext is never
 * stored or compared directly.
 */
export async function deleteUnredeemedCode(userId: number, code: string): Promise<boolean> {
  if (typeof code !== 'string' || code.length === 0) return false;
  return withWriteLock(async () => {
    const deleted = await getDb()
      .delete(mobileExchangeCodes)
      .where(
        and(
          eq(mobileExchangeCodes.codeHash, hashCode(code)),
          eq(mobileExchangeCodes.userId, userId),
        ),
      )
      .returning({ id: mobileExchangeCodes.id });
    return deleted.length > 0;
  });
}

/**
 * Whether an unredeemed code owned by `userId` is still waiting to be
 * scanned. Returns 'pending' while it is live and 'expired' for an expired,
 * unknown, redeemed or foreign code (callers never learn which).
 */
export async function unredeemedCodeState(
  userId: number,
  code: string,
): Promise<'pending' | 'expired'> {
  if (typeof code !== 'string' || code.length === 0) return 'expired';
  const rows = await getDb()
    .select({ expiresAt: mobileExchangeCodes.expiresAt })
    .from(mobileExchangeCodes)
    .where(
      and(eq(mobileExchangeCodes.codeHash, hashCode(code)), eq(mobileExchangeCodes.userId, userId)),
    )
    .limit(1);
  const row = rows[0];
  return row !== undefined && row.expiresAt > new Date() ? 'pending' : 'expired';
}

/**
 * Void every unredeemed code (sign-in hand-off and QR pair codes alike) that
 * belongs to `userId`. Called by signOutEverywhere so a code minted before a
 * password reset or "sign out everywhere" cannot be redeemed afterwards.
 */
export async function deleteAllExchangeCodesForUser(userId: number): Promise<number> {
  return withWriteLock(async () => {
    const deleted = await getDb()
      .delete(mobileExchangeCodes)
      .where(eq(mobileExchangeCodes.userId, userId))
      .returning({ id: mobileExchangeCodes.id });
    return deleted.length;
  });
}

/** Best-effort cleanup of expired rows. Safe to call from any handler. */
export async function pruneExpiredExchangeCodes(): Promise<number> {
  return withWriteLock(async () => {
    const now = new Date();
    const before = await getDb()
      .select({ id: mobileExchangeCodes.id })
      .from(mobileExchangeCodes)
      .where(lt(mobileExchangeCodes.expiresAt, now));
    if (before.length === 0) return 0;
    await getDb().delete(mobileExchangeCodes).where(lt(mobileExchangeCodes.expiresAt, now));
    return before.length;
  });
}
