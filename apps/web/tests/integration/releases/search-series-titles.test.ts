/**
 * Background searches cover every known title: the per-series search (on add,
 * missing search) queries up to three distinct titles, and the per-minute poll
 * rotates the title it queries from one cycle to the next.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { listAutomatedIndexers } from '@/server/db/indexers';
import { getSeries, updateSeries } from '@/server/db/series';
import { __setNyaaFetcherForTests, __resetNyaaForTests } from '@/server/integrations/nyaa/client';
import { searchReleasesForSeries } from '@/server/releases/search-series';
import { indexerPollDescriptor } from '@/server/jobs/kinds/indexer-poll';
import { scoringWeightsSetting, adultFilterSetting } from '@/server/db/settings/matcher';

let h: SeedHandle;
const queries: string[] = [];

const EMPTY = `<?xml version="1.0"?><rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa" version="2.0"><channel><title>x</title></channel></rss>`;

beforeEach(async () => {
  h = await seedDb({ anilistId: 4242 });
  await updateSeries(h.seriesId, {
    titleEnglish: 'Demon Slayer',
    titleRomaji: 'Kimetsu no Yaiba',
    titleNative: '鬼滅の刃',
  });
  queries.length = 0;
  freshFetcher();
});

/** Fresh nyaa client (its response cache cleared) that records each query. */
function freshFetcher(): void {
  __resetNyaaForTests();
  __setNyaaFetcherForTests(async (url) => {
    queries.push(new URL(url).searchParams.get('q') ?? '');
    return { ok: true, status: 200, text: async () => EMPTY };
  });
}
afterEach(() => h.cleanup());

describe('background title coverage', () => {
  it('the per-series search queries every distinct title (up to three)', async () => {
    const series = (await getSeries(h.seriesId))!;
    const [weights, adultFilter] = await Promise.all([
      scoringWeightsSetting.get(),
      adultFilterSetting.get(),
    ]);
    await searchReleasesForSeries(series, await listAutomatedIndexers(), {
      weights,
      adultFilter,
    });
    expect(queries.map((q) => q.trim())).toEqual(['Demon Slayer', 'Kimetsu no Yaiba', '鬼滅の刃']);
  });

  it('the poll rotates the queried title across cycles', async () => {
    const [indexer] = await listAutomatedIndexers();
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      queries.length = 0;
      freshFetcher();
      await indexerPollDescriptor.handler({ indexerId: indexer!.id }, i + 1);
      expect(queries).toHaveLength(1);
      seen.push(queries[0]!.trim());
    }
    expect(seen).toEqual(['Demon Slayer', 'Kimetsu no Yaiba', '鬼滅の刃', 'Demon Slayer']);
  });
});
