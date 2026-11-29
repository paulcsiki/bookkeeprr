import { cloudSettings } from '@/server/db/settings/cloud';
import { CloudClient } from '@/server/cloud/client';
import { ensureAccessToken } from '@/server/cloud/access-token';
import {
  deletePushDevice,
  listPushDeviceTokensForUsers,
  pushTokenRegistered,
} from '@/server/db/mobile-push-devices';
import { logger } from '@/server/logger';

function configDir(): string {
  return process.env.BOOKKEEPRR_CONFIG_DIR ?? '/config';
}

/** How long a sign-out or unregister waits on the cloud relay before giving up. */
const CLOUD_UNREGISTER_TIMEOUT_MS = 5_000;

/**
 * Removes a user's push registration for one device token: deletes the local
 * row first (so this server never pushes to it again), then, when no other
 * account holds the token, unregisters it on the cloud relay when the cloud link is up, best effort and bounded by
 * CLOUD_UNREGISTER_TIMEOUT_MS. Used by the push DELETE route and the app's
 * sign-out.
 */
export async function unregisterPushDevice(userId: number, deviceToken: string): Promise<void> {
  const removed = await deletePushDevice(userId, deviceToken);
  // The cloud relay keys registrations by token, not by user. Only unregister
  // there when this user really held the token and no other account holds it
  // now (a phone that signed in to another account re-registered the same
  // token; a late sign-out from the old account must not cut it off).
  if (removed === 0 || (await pushTokenRegistered(deviceToken))) return;
  const cloud = await cloudSettings.get();
  if (!cloud.enabled || cloud.tenantId === null) return;
  const tenantId = cloud.tenantId;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        const accessToken = await ensureAccessToken();
        if (accessToken === null) return;
        const client = new CloudClient(cloud.cloudBaseUrl, configDir());
        await client.unregisterDevice({ tenantId, accessToken, deviceToken });
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('cloud unregister timed out')),
          CLOUD_UNREGISTER_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (err) {
    logger()
      .child({ component: 'mobile-push-register' })
      .warn(
        { err: err instanceof Error ? err.message : String(err) },
        'cloud unregister device failed',
      );
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Removes every push registration a user has (each one as
 * `unregisterPushDevice` does, in parallel, so the whole call stays within
 * the cloud timeout). Used when all of the user's credentials are revoked: a
 * signed-out or lost phone must stop receiving the account's notifications.
 * A device that stays signed in registers again on its next launch or return
 * to the foreground.
 */
export async function unregisterAllPushDevicesForUser(userId: number): Promise<void> {
  const rows = await listPushDeviceTokensForUsers([userId]);
  await Promise.all(rows.map((r) => unregisterPushDevice(userId, r.deviceToken)));
}
