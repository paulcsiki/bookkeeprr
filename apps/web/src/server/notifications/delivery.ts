import { z } from 'zod';
import { defineSetting } from '@/server/db/settings';
import { logger } from '@/server/logger';
import { recordAuditEvent } from '@/server/audit/record';

/**
 * Delivery to one webhook target (Discord or Apprise) with retries, plus the
 * per-target status the Notifications settings page shows.
 *
 * A failed send is retried 3 times (1 s, 2 s, 4 s backoff) unless the target
 * answered a 4xx other than 408 / 429 (a deleted webhook or a bad URL does not
 * fix itself) and gives up early once about 8 seconds have gone by. The final failure is logged, written to the audit log
 * (`notification.failed`) and kept as the target's last error.
 */

export type DeliveryTarget = 'discord' | 'apprise';

const TargetStatus = z.object({
  lastSuccessAt: z.string().nullable(),
  lastErrorAt: z.string().nullable(),
  lastError: z.string().nullable(),
});
export type TargetStatus = z.infer<typeof TargetStatus>;

const DeliveryStatus = z.object({ discord: TargetStatus, apprise: TargetStatus });
export type DeliveryStatus = z.infer<typeof DeliveryStatus>;

const EMPTY: TargetStatus = { lastSuccessAt: null, lastErrorAt: null, lastError: null };

export const deliveryStatusSetting = defineSetting(
  'notifications.delivery_status',
  DeliveryStatus,
  {
    discord: EMPTY,
    apprise: EMPTY,
  },
);

let retryDelaysMs = [1000, 2000, 4000];
export function __setRetryDelaysForTests(delays: number[]): void {
  retryDelaysMs = delays;
}

/**
 * A retry only starts while this much time or less has passed since the first
 * attempt began, so a dead target holds the job that raised the event for
 * about ten seconds, not a minute.
 */
let retryBudgetMs = 8000;
export function __setRetryBudgetForTests(ms: number): void {
  retryBudgetMs = ms;
}

function retryable(err: unknown): boolean {
  const m = /^HTTP (\d{3})$/.exec(err instanceof Error ? err.message : '');
  if (m === null) return true; // network error / timeout
  const status = Number(m[1]);
  return status === 408 || status === 429 || status >= 500;
}

async function recordStatus(target: DeliveryTarget, patch: Partial<TargetStatus>): Promise<void> {
  try {
    const current = await deliveryStatusSetting.get();
    await deliveryStatusSetting.set({ ...current, [target]: { ...current[target], ...patch } });
  } catch (err) {
    logger()
      .child({ component: 'notify' })
      .warn({ err: (err as Error).message }, 'could not record delivery status');
  }
}

/** Send with retries; never throws. Returns true when the target accepted it. */
export async function deliverWithRetry(
  target: DeliveryTarget,
  eventKind: string,
  send: () => Promise<void>,
): Promise<boolean> {
  let lastErr: unknown = null;
  const startedAt = Date.now();
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      await send();
      await recordStatus(target, { lastSuccessAt: new Date().toISOString() });
      return true;
    } catch (err) {
      lastErr = err;
      if (attempt === retryDelaysMs.length || !retryable(err)) break;
      if (Date.now() - startedAt + retryDelaysMs[attempt]! > retryBudgetMs) break;
      await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
    }
  }
  const message = lastErr instanceof Error ? lastErr.message : String(lastErr);
  logger()
    .child({ component: 'notify', kind: eventKind })
    .warn({ err: message, target }, `${target} notification failed`);
  await recordStatus(target, { lastErrorAt: new Date().toISOString(), lastError: message });
  await recordAuditEvent({
    actor: { kind: 'system' },
    action: 'notification.failed',
    target: { kind: 'notification_target', id: target },
    metadata: { event: eventKind, error: message },
  });
  return false;
}
