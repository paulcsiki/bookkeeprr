import { z } from 'zod';
import { getSeries, listSeries } from '@/server/db/series';
import { isSuwayomiConfigured, suwayomiSetting, toConnection } from '@/server/db/settings/suwayomi';
import { SuwayomiError } from '@/server/integrations/suwayomi';
import { proposeLinkForSeries } from '@/server/suwayomi/propose';
import { logger } from '@/server/logger';
import type { SeriesRow } from '@/server/db/schema';
import type { JobKindDescriptor } from '../types';
import { DEFAULT_RETRY_POLICY } from '../types';

const Payload = z.object({
  seriesId: z.number().int().positive().optional(),
  all: z.boolean().optional(),
});

export type SuwayomiLinkProposePayload = z.infer<typeof Payload>;

export type SuwayomiLinkProposeResult = {
  proposed: number;
  noMatch: number;
  skipped: number;
  /** Why the run stopped early: 'not-configured', or the Suwayomi error message. */
  error: string | null;
};

/** An `all` pass searches several sources per series; give it room. */
const TIMEOUT_MS = 60 * 60_000;

async function targets(p: SuwayomiLinkProposePayload): Promise<SeriesRow[]> {
  if (p.all) {
    return (await listSeries()).filter(
      (s) => (s.contentType === 'manga' || s.contentType === 'comic') && s.monitoring !== 'none',
    );
  }
  if (p.seriesId != null) {
    const s = await getSeries(p.seriesId);
    return s ? [s] : [];
  }
  return [];
}

export const suwayomiLinkProposeDescriptor: JobKindDescriptor<
  SuwayomiLinkProposePayload,
  SuwayomiLinkProposeResult
> = {
  kind: 'suwayomi_link_propose',
  handler: async (raw) => {
    const payload = Payload.parse(raw);
    const result: SuwayomiLinkProposeResult = { proposed: 0, noMatch: 0, skipped: 0, error: null };
    const settings = await suwayomiSetting.get();
    if (!isSuwayomiConfigured(settings)) return { ...result, error: 'not-configured' };

    const conn = toConnection(settings);
    const log = logger().child({ component: 'suwayomi-link-propose' });
    for (const s of await targets(payload)) {
      try {
        const outcome = await proposeLinkForSeries(s, conn, settings.preferredSources);
        if (outcome === 'proposed') result.proposed++;
        else if (outcome === 'no-match') result.noMatch++;
        else result.skipped++;
      } catch (err) {
        // Unreachable / auth / unsupported version: every remaining series would
        // fail the same way, so end the run here instead of hammering the server.
        if (err instanceof SuwayomiError) {
          log.warn({ err, seriesId: s.id }, 'suwayomi link proposal stopped');
          return { ...result, error: err.message };
        }
        throw err;
      }
    }
    return result;
  },
  retryPolicy: DEFAULT_RETRY_POLICY,
  timeoutMs: TIMEOUT_MS,
};
