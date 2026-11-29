import { eq, isNotNull } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { users } from '@/server/db/schema';
import { withWriteLock } from '@/server/db/write-lock';
import { encryptSecret, isEncryptedSecret, totpKeyAvailable } from '@/server/auth/totp';

/**
 * Startup step: make sure a two-factor encryption key exists (generating the
 * key file in the config dir when none is configured) and encrypt every TOTP
 * secret still stored in plaintext. Returns how many secrets it encrypted.
 */
export async function encryptPlaintextTotpSecrets(): Promise<number> {
  if (!totpKeyAvailable()) return 0;
  const rows = await getDb()
    .select({ id: users.id, secret: users.totpSecretEncrypted })
    .from(users)
    .where(isNotNull(users.totpSecretEncrypted));
  const plain = rows.filter((r) => r.secret !== null && !isEncryptedSecret(r.secret));
  for (const r of plain) {
    await withWriteLock(() =>
      getDb()
        .update(users)
        .set({ totpSecretEncrypted: encryptSecret(r.secret!) })
        .where(eq(users.id, r.id)),
    );
  }
  return plain.length;
}
