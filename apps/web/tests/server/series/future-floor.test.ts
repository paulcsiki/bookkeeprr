import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { getDb } from '@/server/db/client';
import { libraryFiles } from '@/server/db/schema';
import { getSeries, insertSeries, updateSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertChapter } from '@/server/db/chapters';
import { claimNextJob, enqueueJob, recordJobResult } from '@/server/db/jobs';
import {
  computeFutureFloor,
  ensureFutureFloor,
  FLOOR_WRITER_KINDS,
  settleFutureFloor,
} from '@/server/series/future-floor';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function mk(over: Record<string, unknown> = {}): Promise<number> {
  return insertSeries({
    anilistId: Math.floor(Math.random() * 1e6) + 10,
    status: 'releasing',
    rootPath: `/media/x-${Math.random()}`,
    qualityProfileId: h.qpId,
    monitoring: 'future',
    ...over,
  });
}
async function addVolumes(seriesId: number, n: number) {
  for (let i = 1; i <= n; i++) await insertVolume({ seriesId, number: i });
}
async function addVolumesFrom(seriesId: number, lo: number, hi: number) {
  for (let i = lo; i <= hi; i++) await insertVolume({ seriesId, number: i });
}

describe('future floor', () => {
  it('create with future and no units leaves the floor null', async () => {
    const id = await mk();
    expect((await getSeries(id))!.futureFloor).toBeNull();
    expect(await computeFutureFloor(id)).toBeNull();
  });

  it('ensureFutureFloor freezes the highest known volume', async () => {
    const id = await mk();
    await addVolumes(id, 12);
    const out = await ensureFutureFloor((await getSeries(id))!);
    expect(out.futureFloor).toBe(12);
    expect((await getSeries(id))!.futureFloor).toBe(12);
  });

  it('ensureFutureFloor waits while a hydrate job is active', async () => {
    const id = await mk();
    await addVolumes(id, 12);
    await enqueueJob('metadata_hydrate', { seriesId: id });
    const out = await ensureFutureFloor((await getSeries(id))!);
    expect(out.futureFloor).toBeNull();
    expect((await getSeries(id))!.futureFloor).toBeNull();
  });

  it('a pending release search does not block freezing', async () => {
    const id = await mk();
    await addVolumes(id, 3);
    await enqueueJob('series_release_search', { seriesId: id });
    expect((await ensureFutureFloor((await getSeries(id))!)).futureFloor).toBe(3);
  });

  it('falls back to totalVolumes when there are no volume rows', async () => {
    const id = await mk({ totalVolumes: 7 });
    expect(await computeFutureFloor(id)).toBe(7);
  });

  it('newest owned volume wins when above every known one', async () => {
    const id = await mk();
    await addVolumes(id, 12);
    const v14 = await insertVolume({ seriesId: id, number: 14 });
    await getDb()
      .insert(libraryFiles)
      .values({ seriesId: id, volumeId: v14, chapterId: null, path: '/f/14.cbz', sizeBytes: 1 });
    expect(await computeFutureFloor(id)).toBe(14);
  });

  it('chapter series uses numberSort (fractional)', async () => {
    const id = await mk({ granularity: 'chapter' });
    for (let i = 1; i <= 10; i++)
      await insertChapter({ seriesId: id, numberText: String(i), numberSort: i });
    await insertChapter({ seriesId: id, numberText: '10.5', numberSort: 10.5 });
    expect(await computeFutureFloor(id)).toBe(10.5);
  });

  it('PATCH to all clears, back to future refreezes, other patches leave it', async () => {
    const id = await mk();
    await addVolumes(id, 12);
    await ensureFutureFloor((await getSeries(id))!);
    await updateSeries(id, { description: 'x' });
    expect((await getSeries(id))!.futureFloor).toBe(12);
    await updateSeries(id, { monitoring: 'future' });
    expect((await getSeries(id))!.futureFloor).toBe(12);
    await updateSeries(id, { monitoring: 'all' });
    expect((await getSeries(id))!.futureFloor).toBeNull();
    await insertVolume({ seriesId: id, number: 13 });
    await updateSeries(id, { monitoring: 'future' });
    expect((await getSeries(id))!.futureFloor).toBe(13);
  });

  it('totalVolumes growing later does not move a frozen floor', async () => {
    const id = await mk();
    await addVolumes(id, 12);
    await ensureFutureFloor((await getSeries(id))!);
    await updateSeries(id, { totalVolumes: 20 });
    await insertVolume({ seriesId: id, number: 13 });
    expect((await getSeries(id))!.futureFloor).toBe(12);
  });

  it('rows 1-10 plus a pending googlebooks_hydrate must not freeze', async () => {
    const id = await mk({ contentType: 'light_novel' });
    await addVolumes(id, 10);
    await enqueueJob('googlebooks_hydrate', { seriesId: id });
    const out = await ensureFutureFloor((await getSeries(id))!);
    expect(out.futureFloor).toBeNull();
    expect((await getSeries(id))!.futureFloor).toBeNull();
  });

  it.each([...FLOOR_WRITER_KINDS])('an active %s blocks the freeze', async (kind) => {
    const id = await mk();
    await addVolumes(id, 3);
    await enqueueJob(kind, { seriesId: id, pass: 1 });
    expect((await ensureFutureFloor((await getSeries(id))!)).futureFloor).toBeNull();
  });

  it('the unit writers cover mal, google books and ebook hydration', () => {
    for (const k of ['mal_hydrate', 'googlebooks_hydrate', 'ebook_hydrate', 'metadata_hydrate'])
      expect(FLOOR_WRITER_KINDS).toContain(k);
  });

  it('a raised totalVolumes is never undercut by the row max', async () => {
    const id = await mk();
    await addVolumes(id, 10);
    await updateSeries(id, { totalVolumes: 14 });
    expect(await computeFutureFloor(id)).toBe(14);
  });

  it('entering future while a unit writer is active leaves the floor null for the lazy freeze', async () => {
    const id = await mk({ monitoring: 'all' });
    await addVolumes(id, 10);
    await enqueueJob('googlebooks_hydrate', { seriesId: id });
    await updateSeries(id, { monitoring: 'future' });
    expect((await getSeries(id))!.futureFloor).toBeNull();
    // The writer finishes with more volumes; the lazy freeze then takes them in.
    const job = await claimNextJob('googlebooks_hydrate');
    await addVolumesFrom(id, 11, 14);
    await recordJobResult(job!.id, {});
    expect((await ensureFutureFloor((await getSeries(id))!)).futureFloor).toBe(14);
  });

  it('settleFutureFloor ignores the calling job but waits for other writers', async () => {
    const id = await mk();
    await addVolumes(id, 5);
    await enqueueJob('mal_hydrate', { seriesId: id });
    const self = await claimNextJob('mal_hydrate'); // running: the caller itself
    await enqueueJob('mangadex_volume_hydrate', { seriesId: id });
    await settleFutureFloor(id, self!.id);
    expect((await getSeries(id))!.futureFloor).toBeNull();
    const other = await claimNextJob('mangadex_volume_hydrate');
    await recordJobResult(self!.id, {});
    await settleFutureFloor(id, other!.id);
    expect((await getSeries(id))!.futureFloor).toBe(5);
  });

  it('settleFutureFloor leaves non-future series alone', async () => {
    const id = await mk({ monitoring: 'all' });
    await addVolumes(id, 5);
    await settleFutureFloor(id, -1);
    expect((await getSeries(id))!.futureFloor).toBeNull();
  });

  it('does not overwrite a concurrent move away from future', async () => {
    const id = await mk();
    await addVolumes(id, 4);
    const stale = (await getSeries(id))!; // still monitoring=future in memory
    await updateSeries(id, { monitoring: 'all' });
    const out = await ensureFutureFloor(stale);
    expect(out.monitoring).toBe('all');
    expect(out.futureFloor).toBeNull();
    expect((await getSeries(id))!.futureFloor).toBeNull();
  });
});
