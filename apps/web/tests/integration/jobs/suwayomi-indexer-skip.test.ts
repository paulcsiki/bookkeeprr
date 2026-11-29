import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import {
  ensureSuwayomiIndexer,
  getIndexer,
  isSearchExcludedIndexer,
  listAutomatedIndexers,
  parseIndexerConfig,
  seedDefaultIndexer,
} from '@/server/db/indexers';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { searchIndexer } from '@/server/integrations/indexers';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
} from '@/server/integrations/suwayomi';
import { __resetNyaaForTests, __setNyaaFetcherForTests } from '@/server/integrations/nyaa/client';
import { indexerPollDescriptor } from '@/server/jobs/kinds/indexer-poll';
import { indexerPollFanoutDescriptor } from '@/server/jobs/kinds/indexer-poll-fanout';
import { searchReleasesForSeries } from '@/server/releases/search-series';
import { getSeries } from '@/server/db/series';
import { POST as INTERACTIVE } from '@/app/api/search/interactive/route';
import * as runner from '@/server/jobs/runner';

let h: SeedHandle;
let tmpConfig: string;
let suwayomiId: number;

const RSS = `<?xml version="1.0"?><rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa" version="2.0"><channel>
  <item>
    <title>[Group] Test Series v01</title>
    <link>https://nyaa.si/download/1.torrent</link>
    <guid isPermaLink="true">https://nyaa.si/view/1</guid>
    <pubDate>Mon, 22 May 2026 12:00:00 +0000</pubDate>
    <nyaa:seeders>50</nyaa:seeders><nyaa:leechers>1</nyaa:leechers><nyaa:downloads>100</nyaa:downloads>
    <nyaa:infoHash>${'a'.repeat(40)}</nyaa:infoHash><nyaa:categoryId>3_1</nyaa:categoryId>
    <nyaa:size>100 MiB</nyaa:size><nyaa:comments>0</nyaa:comments>
    <nyaa:trusted>No</nyaa:trusted><nyaa:remake>No</nyaa:remake>
  </item></channel></rss>`;

beforeEach(async () => {
  h = await seedDb();
  tmpConfig = mkdtempSync(join(tmpdir(), 'bk-suwa-skip-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpConfig;
  await seedDefaultIndexer();
  __resetNyaaForTests();
  __setNyaaFetcherForTests(async () => ({ ok: true, status: 200, text: async () => RSS }));
  // Any call into Suwayomi means the row was used for a search: fail loudly.
  __setSuwayomiFetcherForTests(async () => {
    throw new Error('suwayomi must not be searched');
  });
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: 'http://suwayomi:4567',
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
  suwayomiId = await ensureSuwayomiIndexer();
});
afterEach(() => {
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  rmSync(tmpConfig, { recursive: true, force: true });
  __resetSuwayomiForTests();
  vi.restoreAllMocks();
  h.cleanup();
});

describe('the suwayomi indexer row is never used for free-text search', () => {
  it('ensureSuwayomiIndexer is idempotent and enabled while configured', async () => {
    expect(await ensureSuwayomiIndexer()).toBe(suwayomiId);
    const row = await getIndexer(suwayomiId);
    expect(row?.enabled).toBe(true);
    expect(row?.kind).toBe('suwayomi');
  });

  it('is excluded from the automated indexer list (fanout, missing-search, series-release-search)', async () => {
    expect(isSearchExcludedIndexer('suwayomi')).toBe(true);
    expect(isSearchExcludedIndexer('nyaa')).toBe(false);
    const rows = await listAutomatedIndexers();
    expect(rows.map((r) => r.kind)).not.toContain('suwayomi');
  });

  it('indexer_poll for the suwayomi row with no linked series does nothing', async () => {
    const r = await indexerPollDescriptor.handler({ indexerId: suwayomiId }, 1);
    expect(r).toEqual({
      indexerId: suwayomiId,
      seriesProcessed: 0,
      releasesUpserted: 0,
      grabPasses: 0,
      errors: [],
    });
  });

  it('indexer_poll_fanout deliberately enqueues the suwayomi row (poll only, never search)', async () => {
    vi.spyOn(runner, 'runUntilIdle').mockResolvedValue(0);
    const r = await indexerPollFanoutDescriptor.handler({}, 1);
    expect(r.enqueuedIds).toContain(suwayomiId);
    expect(r.errors).toEqual([]);
  });

  it('interactive search skips it and still returns the torrent results', async () => {
    const res = await INTERACTIVE(
      new Request('http://t/api/search/interactive', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ seriesId: h.seriesId }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.errors).toEqual([]);
    expect(body.results.length).toBeGreaterThan(0);
  });

  it('searchReleasesForSeries skips it even when handed the row', async () => {
    const series = (await getSeries(h.seriesId))!;
    const row = (await getIndexer(suwayomiId))!;
    const r = await searchReleasesForSeries(series, [row], {
      weights: undefined as never,
      adultFilter: undefined as never,
    });
    expect(r.errors).toEqual([]);
    expect(r.upserted).toBe(0);
  });

  it('searchIndexer returns no results for the suwayomi kind', async () => {
    const row = (await getIndexer(suwayomiId))!;
    const cfg = parseIndexerConfig(row.configJson, 'suwayomi');
    expect(await searchIndexer(row, cfg, { q: 'Test Series', category: '' })).toEqual([]);
  });

  it('disabling Suwayomi disables the row', async () => {
    await suwayomiSetting.set({ ...(await suwayomiSetting.get()), enabled: false });
    expect(await ensureSuwayomiIndexer()).toBe(suwayomiId);
    expect((await getIndexer(suwayomiId))?.enabled).toBe(false);
  });
});
