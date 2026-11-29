import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getUser, insertUser, updateUser } from '@/server/db/users';
import { createSession, getSessionByToken } from '@/server/db/sessions';
import { issueMobileToken, validateBearerToken } from '@/server/mobile/tokens';
import {
  cliListAdmins,
  cliResetTwoFactor,
  cliResetUserPassword,
} from '@/server/auth/cli-reset-password';

let h: SeedHandle;
let adminId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const a = await insertUser({
    username: 'admin@example.com',
    passwordHash: 'h',
    role: 'admin',
    mustChangePassword: false,
  });
  adminId = a.id;
  await insertUser({
    username: 'member@example.com',
    passwordHash: 'h',
    role: 'user',
    mustChangePassword: false,
  });
});
afterEach(() => h.cleanup());

describe('reset-user-password script logic', () => {
  it('resets the password and signs out web sessions and mobile tokens', async () => {
    const s = await createSession({ userId: adminId, userAgent: null, ipAddress: null });
    const t = await issueMobileToken(adminId);
    const r = await cliResetUserPassword('admin@example.com', 'a-new-password-123');
    expect(r.kind).toBe('ok');
    expect((await getUser(adminId))!.mustChangePassword).toBe(true);
    expect(await getSessionByToken(s.token)).toBeNull();
    expect(await validateBearerToken(t.token)).toBeNull();
  });

  it('reports an unknown user and a policy violation', async () => {
    expect((await cliResetUserPassword('nobody@example.com', 'a-new-password-123')).kind).toBe(
      'not_found',
    );
    expect((await cliResetUserPassword('admin@example.com', 'short')).kind).toBe('policy');
  });

  it('lists enabled admins', async () => {
    const admins = await cliListAdmins();
    expect(admins.map((a) => a.username)).toEqual(['admin@example.com']);
  });
});

describe('reset-user-password --reset-2fa logic', () => {
  it('turns two-factor off and invalidates challenges, leaving the password alone', async () => {
    await updateUser(adminId, {
      totpSecretEncrypted: 'JBSWY3DPEHPK3PXP',
      totpEnabledAt: new Date(),
      totpRecoveryCodesHashed: '[]',
      totpLastStep: 5,
    });
    const before = (await getUser(adminId))!;
    const r = await cliResetTwoFactor('admin@example.com');
    expect(r.kind).toBe('ok');
    const after = (await getUser(adminId))!;
    expect(after.totpEnabledAt).toBeNull();
    expect(after.totpSecretEncrypted).toBeNull();
    expect(after.totpRecoveryCodesHashed).toBeNull();
    expect(after.totpLastStep).toBeNull();
    expect(after.credentialEpoch).toBeGreaterThan(before.credentialEpoch);
    expect(after.passwordHash).toBe(before.passwordHash);
  });

  it('reports not enabled and unknown users', async () => {
    expect((await cliResetTwoFactor('admin@example.com')).kind).toBe('not_enabled');
    expect((await cliResetTwoFactor('nobody@example.com')).kind).toBe('not_found');
  });
});
