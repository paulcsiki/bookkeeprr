import { bumpCredentialEpoch, updateUser } from '@/server/db/users';

/**
 * Turn two-factor off for a user: secret, recovery codes and last accepted
 * step are cleared, and the credential epoch is bumped so pending two-factor
 * challenges and remembered-device tokens stop working. Shared by the admin
 * reset route and the recovery CLI.
 */
export async function clearTwoFactor(userId: number): Promise<void> {
  await updateUser(userId, {
    totpSecretEncrypted: null,
    totpEnabledAt: null,
    totpRecoveryCodesHashed: null,
    totpLastStep: null,
  });
  await bumpCredentialEpoch(userId);
}
