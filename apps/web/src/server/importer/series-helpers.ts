/**
 * Helpers shared between the /api/series route and the importer adopt path.
 * Lives in the importer package so adopt.ts can import without a circular dep
 * (route → importer is safe; importer → route would not be).
 */

import { enqueueJob } from '@/server/db/jobs';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { runUntilIdle } from '@/server/jobs/runner';
import type { JobKindDescriptor } from '@/server/jobs/types';
import { runOutsideAgent } from '@/server/mcp/agent-context';

export function sanitizeForFs(s: string): string {
  return s
    .replace(/[/\\:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Kick the just-enqueued hydrate job(s) immediately instead of waiting for the
 * per-minute worker tick, so the newly-added series page fills in within ~1s.
 * Fire-and-forget (not awaited) — the response is unchanged. Safe to run
 * alongside the worker: `claimNextJob` is an atomic immediate transaction and
 * the hydrate handlers are idempotent, so neither can double-process. Skipped
 * under Vitest to keep enqueue assertions deterministic; the worker tick remains
 * the fallback if this run is interrupted.
 */
export function kickHydrate(
  ...descriptors: JobKindDescriptor<{ seriesId: number }, unknown>[]
): void {
  if (process.env.VITEST) return;
  for (const d of descriptors) {
    void runOutsideAgent(() => runUntilIdle(d).catch(() => {}));
  }
}

/**
 * Enqueue a per-series release search so the Releases tab fills promptly after
 * add, rather than waiting for the global RSS poll. Skipped for unmonitored
 * series (audiobooks/single items that opt out via explicit 'none').
 * Mirror of insertSeries' default: undefined → 'all' = monitored; only the
 * explicit 'none' opt-out skips the search.
 */
export async function enqueueReleaseSearchOnAdd(
  seriesId: number,
  monitoring: string | undefined,
): Promise<void> {
  if (monitoring === 'none') return;
  await enqueueJob('series_release_search', { seriesId });
}

/**
 * Enqueue a Suwayomi link proposal for a monitored manga/comic series, but only
 * while Suwayomi is configured. Called on add and when monitoring is turned on.
 */
export async function enqueueSuwayomiProposeIfEligible(
  seriesId: number,
  contentType: string,
  monitoring: string | undefined,
): Promise<void> {
  if (contentType !== 'manga' && contentType !== 'comic') return;
  if (monitoring === 'none') return;
  if (!isSuwayomiConfigured(await suwayomiSetting.get())) return;
  await enqueueJob('suwayomi_link_propose', { seriesId });
}
