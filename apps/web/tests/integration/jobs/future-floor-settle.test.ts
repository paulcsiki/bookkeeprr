import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertSeries, getSeries } from '@/server/db/series';
import { comicVineApiKeySetting } from '@/server/db/settings/comicvine';
import { comicvineHydrateDescriptor } from '@/server/jobs/kinds/comicvine-hydrate';
import { enqueueJob } from '@/server/db/jobs';
import { runOnce } from '@/server/jobs/runner';
import { FLOOR_WRITER_KINDS } from '@/server/series/future-floor';
import {
  __setComicVineFetcherForTests,
  __resetComicVineForTests,
} from '@/server/integrations/comicvine/client';

const F = (n: string) => readFileSync(join(process.cwd(), 'tests/fixtures/comicvine', n), 'utf-8');
const KINDS_DIR = join(process.cwd(), 'src/server/jobs/kinds');

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
  __resetComicVineForTests();
});
afterEach(() => h.cleanup());

describe('unit writers settle the future floor', () => {
  it('comicvine_hydrate freezes the floor of a future series once it has written', async () => {
    const id = await insertSeries({
      contentType: 'comic',
      anilistId: null,
      comicvineId: 18847,
      titleEnglish: 'Watchmen',
      status: 'finished',
      rootPath: '/media/comics/Watchmen-floor',
      qualityProfileId: h.qpId,
      granularity: 'chapter',
      monitoring: 'future',
    });
    await comicVineApiKeySetting.set('TESTKEY');
    __setComicVineFetcherForTests(async (url) => {
      const offset = parseInt(new URL(url).searchParams.get('offset') ?? '0', 10);
      return {
        ok: true,
        status: 200,
        headers: {},
        text: async () =>
          offset === 0 ? F('issues-watchmen-page1.json') : F('issues-watchmen-page2.json'),
      };
    });
    expect((await getSeries(id))!.futureFloor).toBeNull();
    await enqueueJob('comicvine_hydrate', { seriesId: id });
    await runOnce(comicvineHydrateDescriptor);
    expect((await getSeries(id))!.futureFloor).not.toBeNull();
  });

  it('every job kind that writes units is a floor writer and settles the floor', () => {
    const writes =
      /insertVolume\(|insertChapter\(|upsertChapterByNumberSort\(|totalVolumes:|patch\.totalVolumes|totalChapters:/;
    const byKind = new Map<string, string>();
    for (const f of readdirSync(KINDS_DIR)) {
      const src = readFileSync(join(KINDS_DIR, f), 'utf-8');
      const kind = /\n {2}kind: '([a-z_]+)'/.exec(src)?.[1];
      if (kind) byKind.set(kind, src);
    }
    // Pollers and searches read totals (and pass them on) but write no units.
    const readers = new Set(['indexer_poll', 'missing_search', 'qbt_adopt']);
    for (const [kind, src] of byKind) {
      if (readers.has(kind) || !writes.test(src)) continue;
      expect(FLOOR_WRITER_KINDS, kind).toContain(kind);
    }
    for (const kind of FLOOR_WRITER_KINDS) {
      expect(byKind.get(kind), kind).toContain('settleFutureFloor(');
    }
  });
});
