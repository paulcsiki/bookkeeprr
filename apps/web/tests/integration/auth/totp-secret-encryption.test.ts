import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getUser, insertUser, updateUser } from '@/server/db/users';
import { decryptSecret, isEncryptedSecret } from '@/server/auth/totp';
import { encryptPlaintextTotpSecrets } from '@/server/auth/totp-migrate';

let h: SeedHandle;
let dir: string;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  delete process.env.BOOKKEEPRR_TOTP_ENC_KEY;
  dir = mkdtempSync(join(tmpdir(), 'bk-totp-mig-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = dir;
});
afterEach(() => {
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  rmSync(dir, { recursive: true, force: true });
  h.cleanup();
});

describe('startup encryption of two-factor secrets', () => {
  it('encrypts plaintext secrets with the generated key, once', async () => {
    const u = await insertUser({
      username: 'fay@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    await updateUser(u.id, { totpSecretEncrypted: 'JBSWY3DPEHPK3PXP', totpEnabledAt: new Date() });

    expect(await encryptPlaintextTotpSecrets()).toBe(1);
    const stored = (await getUser(u.id))!.totpSecretEncrypted!;
    expect(isEncryptedSecret(stored)).toBe(true);
    expect(decryptSecret(stored)).toBe('JBSWY3DPEHPK3PXP');
    expect(await encryptPlaintextTotpSecrets()).toBe(0);
  });
});
