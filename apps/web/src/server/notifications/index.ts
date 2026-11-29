import { eq } from 'drizzle-orm';
import { logger } from '@/server/logger';
import {
  notificationsSetting,
  isDiscordConfigured,
  isAppriseConfigured,
  type NotificationsConfig,
} from '@/server/db/settings/notifications';
import { formatEvent } from './format';
import { sendDiscord } from './discord';
import { sendApprise } from './apprise';
import { sendPush } from './push';
import { deliverWithRetry } from './delivery';
import { updatesConfigSetting } from '@/server/db/settings/updates';
import type { NotifyEvent } from './events';
import { getDownload } from '@/server/db/downloads';
import { getRelease } from '@/server/db/releases';
import { getSeries } from '@/server/db/series';
import { getDb } from '@/server/db/client';
import { userNotificationPreferences, users } from '@/server/db/schema';

export type { NotifyEvent } from './events';

async function shouldFireForEvent(event: NotifyEvent, cfg: NotificationsConfig): Promise<boolean> {
  if (event.kind === 'test') return true;
  if (event.kind === 'grab-success') return cfg.eventGrabSuccess;
  if (event.kind === 'import-success') return cfg.eventImportSuccess;
  if (event.kind === 'failure') return cfg.eventFailure;
  // Settings > Updates "Announce updates on Discord and Apprise" is the single
  // switch for this event on the webhooks; `eventUpdateAvailable` has no
  // control in the UI and is not consulted.
  if (event.kind === 'update-available') {
    return (await updatesConfigSetting.get()).notifyOnIntegrations;
  }
  return false;
}

/** The per-user push toggle that covers an event kind (null: never pushed). */
function pushToggle(
  kind: NotifyEvent['kind'],
): 'pushGrabSuccess' | 'pushImportSuccess' | 'pushFailure' | 'pushUpdateAvailable' | null {
  if (kind === 'grab-success') return 'pushGrabSuccess';
  if (kind === 'import-success') return 'pushImportSuccess';
  if (kind === 'failure') return 'pushFailure';
  if (kind === 'update-available') return 'pushUpdateAvailable';
  return null;
}

/**
 * Users whose paired phones get a push for this event: every enabled user
 * whose own push toggle for the event is on (Account > Notifications; on by
 * default); update-available goes to admins only. Independent of the server's Discord / Apprise event toggles.
 */
async function pushRecipients(event: NotifyEvent): Promise<number[]> {
  const toggle = pushToggle(event.kind);
  if (toggle === null) return [];
  const rows = await getDb()
    .select({ id: users.id, role: users.role, pref: userNotificationPreferences[toggle] })
    .from(users)
    .leftJoin(userNotificationPreferences, eq(userNotificationPreferences.userId, users.id))
    .where(eq(users.disabled, false));
  // A server update is something only an admin can act on.
  if (event.kind === 'update-available') {
    return rows.filter((r) => r.role === 'admin' && r.pref !== false).map((r) => r.id);
  }
  return rows.filter((r) => r.pref !== false).map((r) => r.id);
}

export async function notify(event: NotifyEvent): Promise<void> {
  const cfg = await notificationsSetting.get();
  const formatted = formatEvent(event);
  const log = logger().child({ component: 'notify', kind: event.kind });

  // Discord / Apprise follow the server's event toggles; push follows each
  // user's own toggles, so one never switches the other off.
  if (await shouldFireForEvent(event, cfg)) await sendWebhooks(event, cfg, formatted);
  try {
    await sendPush(event, await pushRecipients(event));
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'push notification failed');
  }
}

async function sendWebhooks(
  event: NotifyEvent,
  cfg: Awaited<ReturnType<typeof notificationsSetting.get>>,
  formatted: ReturnType<typeof formatEvent>,
): Promise<void> {
  // Each target retries on its own (see delivery.ts) and never throws; the
  // targets run side by side so a slow one does not delay the other.
  await Promise.all([
    isDiscordConfigured(cfg)
      ? deliverWithRetry('discord', event.kind, () =>
          sendDiscord(
            {
              webhookUrl: cfg.discordWebhookUrl!,
              username: cfg.discordUsername,
              avatarUrl: cfg.discordAvatarUrl,
            },
            formatted,
          ),
        )
      : null,
    isAppriseConfigured(cfg)
      ? deliverWithRetry('apprise', event.kind, () => sendApprise(cfg.appriseUrl!, formatted))
      : null,
  ]);
}

/**
 * Fire a SINGLE import-success notification summarising a whole import run
 * (e.g. "Imported 72 files of <series>"). Replaces the old per-file fan-out
 * which spammed one notification per imported volume on large packs. Caller
 * passes the count of files that actually landed in the library; callers must
 * only invoke this when `count > 0`.
 */
export async function safeNotifyImportSummary(downloadId: number, count: number): Promise<void> {
  try {
    if (count <= 0) return;
    const dl = await getDownload(downloadId);
    if (!dl) return;
    const release = await getRelease(dl.releaseId);
    if (!release || release.seriesId === null) return;
    const series = await getSeries(release.seriesId);
    if (!series) return;
    await notify({ kind: 'import-success', series, count });
  } catch (err) {
    logger()
      .child({ component: 'notify' })
      .warn({ err: (err as Error).message }, 'safeNotifyImportSummary failed');
  }
}

export async function safeNotifyFailure(
  stage: 'grab' | 'import',
  downloadId: number | null,
  message: string,
): Promise<void> {
  try {
    let series: Awaited<ReturnType<typeof getSeries>> = null;
    let release: Awaited<ReturnType<typeof getRelease>> = null;
    if (downloadId !== null) {
      const dl = await getDownload(downloadId);
      if (dl) {
        release = await getRelease(dl.releaseId);
        if (release && release.seriesId !== null) {
          series = await getSeries(release.seriesId);
        }
      }
    }
    await notify({
      kind: 'failure',
      stage,
      series,
      release,
      error: { code: stage, message },
    });
  } catch (err) {
    logger()
      .child({ component: 'notify' })
      .warn({ err: (err as Error).message }, 'safeNotifyFailure failed');
  }
}
