import { and, eq, sql, asc } from 'drizzle-orm';
import { getDb } from './client';
import { users, type UserRow } from './schema';
import { withWriteLock } from './write-lock';

export type InsertUserInput = {
  username: string;
  passwordHash: string;
  role: 'admin' | 'user';
  mustChangePassword: boolean;
  email?: string | null;
  displayName?: string | null;
};

export type UpdateUserPatch = Partial<{
  role: 'admin' | 'user';
  disabled: boolean;
  mustChangePassword: boolean;
  passwordHash: string;
  lastLoginAt: Date;
  lastSeenChangelogVersion: string;
  // TOTP fields (DS11b-3)
  totpSecretEncrypted: string | null;
  totpEnabledAt: Date | null;
  totpRecoveryCodesHashed: string | null;
  totpLastStep: number | null;
  displayName: string | null;
  email: string | null;
}>;

/** insertUser's body; the caller must hold the write lock. */
async function insertUserLocked(input: InsertUserInput): Promise<UserRow> {
  // Case-insensitive duplicate check (schema's UNIQUE is case-sensitive).
  const existing = await getUserByUsername(input.username);
  if (existing !== null) {
    throw new Error('UNIQUE constraint failed: users.username (case-insensitive)');
  }
  const [row] = await getDb()
    .insert(users)
    .values({
      username: input.username,
      passwordHash: input.passwordHash,
      role: input.role,
      mustChangePassword: input.mustChangePassword,
      email: input.email ?? null,
      displayName: input.displayName ?? null,
    })
    .returning();
  if (!row) throw new Error('insertUser: insert returned no row');
  return row;
}

export async function insertUser(input: InsertUserInput): Promise<UserRow> {
  return withWriteLock(() => insertUserLocked(input));
}

/**
 * Create the first account, but only while no users exist. The zero-users
 * check and the insert share one write lock, so two racing first-run
 * registrations cannot both create an admin. Returns null when a user
 * already exists.
 */
export async function insertFirstUser(input: InsertUserInput): Promise<UserRow | null> {
  return withWriteLock(async () => {
    if ((await countUsers()) > 0) return null;
    return insertUserLocked(input);
  });
}

export type InsertOidcUserInput = {
  username: string;
  role: 'admin' | 'user';
  oidcIssuer: string;
  oidcSubject: string;
  email: string | null;
};

export async function insertOidcUser(input: InsertOidcUserInput): Promise<UserRow> {
  return withWriteLock(async () => {
    const existing = await getUserByUsername(input.username);
    if (existing !== null) {
      throw new Error('UNIQUE constraint failed: users.username (case-insensitive)');
    }
    const [row] = await getDb()
      .insert(users)
      .values({
        username: input.username,
        passwordHash: null,
        role: input.role,
        mustChangePassword: false,
        disabled: false,
        authSource: 'oidc',
        oidcIssuer: input.oidcIssuer,
        oidcSubject: input.oidcSubject,
        email: input.email,
      })
      .returning();
    if (!row) throw new Error('insertOidcUser: insert returned no row');
    return row;
  });
}

export type InsertForwardAuthUserInput = {
  username: string;
  role: 'admin' | 'user';
  email: string | null;
};

export async function insertForwardAuthUser(input: InsertForwardAuthUserInput): Promise<UserRow> {
  return withWriteLock(async () => {
    const existing = await getUserByUsername(input.username);
    if (existing !== null) {
      throw new Error('UNIQUE constraint failed: users.username (case-insensitive)');
    }
    const [row] = await getDb()
      .insert(users)
      .values({
        username: input.username,
        passwordHash: null,
        role: input.role,
        mustChangePassword: false,
        disabled: false,
        authSource: 'forward_auth',
        oidcIssuer: null,
        oidcSubject: null,
        email: input.email,
      })
      .returning();
    if (!row) throw new Error('insertForwardAuthUser: insert returned no row');
    return row;
  });
}

export async function findUserByOidcSubject(
  issuer: string,
  subject: string,
): Promise<UserRow | null> {
  const rows = await getDb()
    .select()
    .from(users)
    .where(and(eq(users.oidcIssuer, issuer), eq(users.oidcSubject, subject)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getUser(id: number): Promise<UserRow | null> {
  const rows = await getDb().select().from(users).where(eq(users.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getUserByUsername(username: string): Promise<UserRow | null> {
  const rows = await getDb()
    .select()
    .from(users)
    .where(sql`LOWER(${users.username}) = LOWER(${username})`)
    .limit(1);
  return rows[0] ?? null;
}

export async function listUsers(): Promise<UserRow[]> {
  return getDb().select().from(users).orderBy(asc(users.id));
}

export async function updateUser(id: number, patch: UpdateUserPatch): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  await withWriteLock(() =>
    getDb()
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, id)),
  );
}

/**
 * Move the user's credential epoch on (see users.credentialEpoch): pending
 * TOTP challenges and known-device tokens issued before stop working.
 * Returns the new value (0 when the user does not exist).
 */
export async function bumpCredentialEpoch(id: number): Promise<number> {
  const rows = await withWriteLock(() =>
    getDb()
      .update(users)
      .set({ credentialEpoch: sql`${users.credentialEpoch} + 1` })
      .where(eq(users.id, id))
      .returning({ epoch: users.credentialEpoch }),
  );
  return rows[0]?.epoch ?? 0;
}

export async function deleteUser(id: number): Promise<void> {
  await withWriteLock(() => getDb().delete(users).where(eq(users.id, id)));
}

export async function countUsers(): Promise<number> {
  const [row] = await getDb()
    .select({ count: sql<number>`count(*)` })
    .from(users);
  return Number(row?.count ?? 0);
}

export async function countActiveAdmins(): Promise<number> {
  const [row] = await getDb()
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.disabled, false)));
  return Number(row?.count ?? 0);
}

/** Shown whenever a request would leave bookkeeprr with no enabled admin. */
export const LAST_ADMIN_MESSAGE =
  'This is the only admin account. Make someone else an admin first, so someone can still manage bookkeeprr.';

/**
 * True when `user` is the only enabled admin, i.e. deleting, demoting or
 * disabling it would leave nobody able to manage the server. A disabled admin
 * or a regular user is never "the last admin": removing them changes nothing.
 */
export async function isLastEnabledAdmin(
  user: Pick<UserRow, 'role' | 'disabled'>,
): Promise<boolean> {
  if (user.role !== 'admin' || user.disabled) return false;
  return (await countActiveAdmins()) <= 1;
}

/** Outcome of a write that must never leave the server without an enabled admin. */
export type AdminGuardedResult = 'ok' | 'last-admin' | 'not-found';

/**
 * Apply `patch` to user `id` unless it would demote or disable the last
 * enabled admin. The check and the write run under one write lock, so two
 * concurrent requests cannot both pass the check and leave no admin.
 */
export async function updateUserKeepingAnAdmin(
  id: number,
  patch: UpdateUserPatch,
): Promise<AdminGuardedResult> {
  return withWriteLock(async () => {
    const current = await getUser(id);
    if (current === null) return 'not-found';
    const removesAdmin = patch.role === 'user' || patch.disabled === true;
    if (removesAdmin && (await isLastEnabledAdmin(current))) return 'last-admin';
    if (Object.keys(patch).length > 0) {
      await getDb()
        .update(users)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(users.id, id));
    }
    return 'ok';
  });
}

/**
 * Delete user `id` unless it is the last enabled admin. Check and delete run
 * under one write lock (see updateUserKeepingAnAdmin).
 */
export async function deleteUserKeepingAnAdmin(id: number): Promise<AdminGuardedResult> {
  return withWriteLock(async () => {
    const current = await getUser(id);
    if (current === null) return 'not-found';
    if (await isLastEnabledAdmin(current)) return 'last-admin';
    await getDb().delete(users).where(eq(users.id, id));
    return 'ok';
  });
}

/**
 * Read-modify-write under the write lock: `build` sees the current row and
 * returns the patch to apply, or null to leave the user untouched. Returns
 * the row as it was before the write, or null when the user is gone or
 * `build` declined. Use it when the patch depends on the current value
 * (e.g. spending one recovery code), so concurrent callers cannot both act
 * on the same stale read.
 */
export async function updateUserWith(
  id: number,
  build: (current: UserRow) => UpdateUserPatch | null,
): Promise<UserRow | null> {
  return withWriteLock(async () => {
    const current = await getUser(id);
    if (current === null) return null;
    const patch = build(current);
    if (patch === null) return null;
    if (Object.keys(patch).length > 0) {
      await getDb()
        .update(users)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(users.id, id));
    }
    return current;
  });
}

/**
 * Apply `patch` to user `id` only if `guard` accepts the user as it is now.
 * The re-read, the guard and the write run under one write lock, so two
 * concurrent callers cannot both pass a guard that the first write
 * invalidates (e.g. a single-use token bound to the current password hash).
 * Returns the user as it was before the write, or null when the user is gone
 * or the guard refused.
 */
export async function updateUserIf(
  id: number,
  guard: (current: UserRow) => boolean,
  patch: UpdateUserPatch,
): Promise<UserRow | null> {
  return withWriteLock(async () => {
    const current = await getUser(id);
    if (current === null || !guard(current)) return null;
    if (Object.keys(patch).length > 0) {
      await getDb()
        .update(users)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(users.id, id));
    }
    return current;
  });
}
