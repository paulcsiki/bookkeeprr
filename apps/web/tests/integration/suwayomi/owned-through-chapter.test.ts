import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { chapters } from '@/server/db/schema';
import { insertSeries, getSeries, updateSeries } from '@/server/db/series';
import { insertChapter } from '@/server/db/chapters';
import { insertLibraryFile } from '@/server/db/library-files';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { ownedChapterNumbers } from '@/server/db/chapter-ownership';
import { runAutoGrabForSeries } from '@/server/auto-grab/run';
import { autoGrabSetting } from '@/server/db/settings/auto-grab';
import { queryAuditEvents } from '@/server/db/audit';
import { missingSearchDescriptor } from '@/server/jobs/kinds/missing-search';
import * as searchSeries from '@/server/releases/search-series';
import * as grabber from '@/server/grabber';

let h: SeedHandle;
let tmpConfig: string;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  tmpConfig = mkdtempSync(join(tmpdir(), 'bk-otc-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpConfig;
});
afterEach(() => {
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  h.cleanup();
  rmSync(tmpConfig, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/** Chapter-granularity manga with chapter rows 1..`chapterCount`. */
async function mkChapterSeries(
  ownedThroughChapter: number | null,
  chapterCount = 55,
): Promise<number> {
  const id = await insertSeries({
    contentType: 'manga',
    status: 'releasing',
    rootPath: '/media/manga/Floor',
    qualityProfileId: h.qpId,
    titleEnglish: 'Floor Test',
    granularity: 'chapter',
    monitoring: 'all',
  });
  for (let n = 1; n <= chapterCount; n++) {
    await insertChapter({ seriesId: id, numberText: String(n), numberSort: n });
  }
  if (ownedThroughChapter !== null) await updateSeries(id, { ownedThroughChapter });
  return id;
}

describe('ownedChapterNumbers', () => {
  it('unions chapter files with the known chapters at or below the floor', async () => {
    const id = await mkChapterSeries(3, 6);
    const s = (await getSeries(id))!;
    // A chapter file for chapter 5.
    const row = getDb()
      .select({ id: chapters.id })
      .from(chapters)
      .where(and(eq(chapters.seriesId, id), eq(chapters.numberSort, 5)))
      .get();
    await insertLibraryFile({ seriesId: id, chapterId: row!.id, path: '/x/5.cbz', sizeBytes: 1 });
    expect([...(await ownedChapterNumbers(s))].sort((a, b) => a - b)).toEqual([1, 2, 3, 5]);
    expect([...(await ownedChapterNumbers({ ...s, ownedThroughChapter: null }))]).toEqual([5]);
  });
});

describe('auto-grab honours ownedThroughChapter', () => {
  it('floor 52 with chapter releases 50-55 only targets 53-55', async () => {
    const id = await mkChapterSeries(52);
    for (let n = 50; n <= 55; n++) {
      await upsertReleaseByGuid({
        indexerId: h.indexerId,
        indexerGuid: `g-${n}`,
        seriesId: id,
        title: `Floor Test - Ch. ${n}`,
        link: `magnet:?xt=urn:btih:${String(n).padStart(40, '0')}`,
        targetKind: 'chapter',
        targetLow: n,
        targetHigh: n,
        groupName: null,
        language: 'en',
        sizeBytes: 10 * 1024 * 1024,
        seeders: 10,
        leechers: 0,
        publishedAt: new Date(),
        score: 75,
      });
    }
    await autoGrabSetting.set({ dryRun: true, stallTimeoutMinutes: 30 });
    const grabSpy = vi.spyOn(grabber, 'grabRelease');
    await runAutoGrabForSeries((await getSeries(id))!);
    expect(grabSpy).not.toHaveBeenCalled();

    const { rows } = await queryAuditEvents(
      { action: 'auto_grab.dry_run_decision' },
      { limit: 50, offset: 0 },
    );
    const targets = rows
      .flatMap((r) => (JSON.parse(r.metadataJson ?? '{}') as { targets: number[] }).targets)
      .sort((a, b) => a - b);
    expect(targets).toEqual([53, 54, 55]);
  });
});

describe('missing-search honours ownedThroughChapter', () => {
  function stubSearch(): ReturnType<typeof vi.spyOn> {
    return vi
      .spyOn(searchSeries, 'searchReleasesForSeries')
      .mockResolvedValue({ upserted: 0, errors: [], skippedNoProfile: false });
  }

  it('skips a series whose floor covers every known chapter', async () => {
    await mkChapterSeries(55);
    const spy = stubSearch();
    const r = await missingSearchDescriptor.handler({}, 1);
    expect(spy).not.toHaveBeenCalled();
    expect(r.seriesPolled).toBe(0);
  });

  it('searches when chapters above the floor are missing', async () => {
    const id = await mkChapterSeries(52);
    const spy = stubSearch();
    const r = await missingSearchDescriptor.handler({}, 1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect((spy.mock.calls[0]![0] as { id: number }).id).toBe(id);
    expect(r.seriesPolled).toBe(1);
  });
});
