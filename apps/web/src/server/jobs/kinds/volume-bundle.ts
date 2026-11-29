import { z } from 'zod';
import { bundleCompleteVolumes, type BundleResult } from '@/server/bundling/volume-bundle';
import { enqueueJob, hasPendingJobForSeries } from '@/server/db/jobs';
import { logger } from '@/server/logger';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import type { JobKindDescriptor } from '../types';
import { DEFAULT_TIMEOUT_MS } from '../types';

const Payload = z.object({ seriesId: z.number().int().positive() });

export const VOLUME_BUNDLE_KIND = 'volume_bundle';

/**
 * Enqueue a `volume_bundle` run for a series unless one is already pending
 * (a running one may predate the files that just landed, so it doesn't count).
 * Returns the new job id, or null when deduped.
 */
export async function enqueueVolumeBundle(seriesId: number): Promise<number | null> {
  if (await hasPendingJobForSeries(VOLUME_BUNDLE_KIND, seriesId)) return null;
  return enqueueJob(VOLUME_BUNDLE_KIND, { seriesId });
}

/**
 * Best-effort enqueue for a volume-granularity series: never throws into the
 * caller. Inert while Suwayomi is not configured (bundling only ever touches
 * Suwayomi chapter downloads, so a qBittorrent-only install never runs it).
 */
export async function safeEnqueueVolumeBundle(series: {
  id: number;
  granularity: string;
}): Promise<void> {
  if (series.granularity !== 'volume') return;
  try {
    if (!isSuwayomiConfigured(await suwayomiSetting.get())) return;
    await enqueueVolumeBundle(series.id);
  } catch (err) {
    logger()
      .child({ component: 'volume_bundle' })
      .warn({ err: (err as Error).message, seriesId: series.id }, 'volume_bundle enqueue failed');
  }
}

export const volumeBundleDescriptor: JobKindDescriptor<{ seriesId: number }, BundleResult> = {
  kind: VOLUME_BUNDLE_KIND,
  retryPolicy: { maxAttempts: 3 },
  // Extracting + repacking every complete volume of a series takes a while.
  timeoutMs: DEFAULT_TIMEOUT_MS * 10,
  handler: async (rawPayload) => {
    const { seriesId } = Payload.parse(rawPayload);
    return bundleCompleteVolumes(seriesId);
  },
};
