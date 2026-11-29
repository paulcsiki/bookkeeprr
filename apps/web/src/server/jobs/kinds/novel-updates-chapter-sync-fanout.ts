import { z } from 'zod';
import { enqueueJob } from '@/server/db/jobs';
import { getLnSeriesIdsPendingNuHydrate, getLnSeriesIdsWithNu } from '@/server/db/series';
import { logger } from '@/server/logger';
import type { JobKindDescriptor } from '../types';
import { DEFAULT_RETRY_POLICY, DEFAULT_TIMEOUT_MS } from '../types';

const Payload = z.object({}).passthrough();

export type NovelUpdatesChapterSyncFanoutResult = {
  enqueuedIds: number[];
  /** `novel_updates_hydrate` jobs re-enqueued for slug-only novels. */
  hydrateEnqueuedIds: number[];
};

export const novelUpdatesChapterSyncFanoutDescriptor: JobKindDescriptor<
  Record<string, never>,
  NovelUpdatesChapterSyncFanoutResult
> = {
  kind: 'novel_updates_chapter_sync_fanout',
  retryPolicy: DEFAULT_RETRY_POLICY,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  handler: async (raw) => {
    const log = logger().child({ component: 'novel_updates_chapter_sync_fanout' });
    Payload.parse(raw);
    const ids = await getLnSeriesIdsWithNu();
    const enqueuedIds: number[] = [];
    for (const seriesId of ids) {
      const jobId = await enqueueJob('novel_updates_chapter_sync', { seriesId });
      enqueuedIds.push(jobId);
    }
    // Novels whose NU hydrate never succeeded have no novelUpdatesId and would
    // otherwise never join chapter sync; retry their hydrate on each fanout.
    const hydrateEnqueuedIds: number[] = [];
    for (const seriesId of await getLnSeriesIdsPendingNuHydrate()) {
      hydrateEnqueuedIds.push(await enqueueJob('novel_updates_hydrate', { seriesId }));
    }
    log.info(
      { count: enqueuedIds.length, hydrates: hydrateEnqueuedIds.length },
      'fanout: enqueued chapter sync jobs',
    );
    return { enqueuedIds, hydrateEnqueuedIds };
  },
};
