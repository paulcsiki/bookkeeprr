import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { runAutoGrabForSeries } from '@/server/auto-grab/run';
import { getSeries, updateSeries, updateSeriesMetadata } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { upsertReleaseByGuid } from '@/server/db/releases';
import * as grabber from '@/server/grabber';

let h: SeedHandle;
let tmpConfig: string;

beforeEach(async () => {
  h = await seedDb();
  tmpConfig = mkdtempSync(join(tmpdir(), 'bk-future-auto-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpConfig;
});
afterEach(() => {
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  h.cleanup();
  rmSync(tmpConfig, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function seedWorld(totalVolumes = 13): Promise<void> {
  await updateSeriesMetadata(h.seriesId, { totalVolumes });
  for (let n = 2; n <= 12; n++) await insertVolume({ seriesId: h.seriesId, number: n });
  for (let n = 1; n <= 13; n++) {
    await upsertReleaseByGuid({
      indexerId: h.indexerId,
      indexerGuid: `g-future-${n}`,
      seriesId: h.seriesId,
      title: `Test Series v${n}`,
      link: `magnet:?xt=urn:btih:${n}`,
      targetKind: 'volume',
      targetLow: n,
      targetHigh: n,
      groupName: null,
      language: 'en',
      sizeBytes: 100 * 1024 * 1024,
      seeders: 50,
      leechers: 1,
      publishedAt: new Date(),
      score: 75,
    });
  }
}

function stubGrab() {
  return vi
    .spyOn(grabber, 'grabRelease')
    .mockResolvedValue({ ok: true } as Awaited<ReturnType<typeof grabber.grabRelease>>);
}

describe('runAutoGrabForSeries - future monitoring', () => {
  it('future grabs only the volume above the floor', async () => {
    // 12 volumes known when entering future; volume 13 is announced later.
    await seedWorld(12);
    await updateSeries(h.seriesId, { monitoring: 'future' });
    expect((await getSeries(h.seriesId))!.futureFloor).toBe(12);
    await updateSeriesMetadata(h.seriesId, { totalVolumes: 13 });
    const spy = stubGrab();
    const result = await runAutoGrabForSeries((await getSeries(h.seriesId))!);
    expect((await getSeries(h.seriesId))!.futureFloor).toBe(12);
    expect(result.decisions).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('a known provider total counts toward the floor', async () => {
    // Rows stop at 12 but the provider already lists 13 volumes: 13 is backlog.
    await seedWorld(13);
    await updateSeries(h.seriesId, { monitoring: 'future' });
    expect((await getSeries(h.seriesId))!.futureFloor).toBe(13);
    const spy = stubGrab();
    expect((await runAutoGrabForSeries((await getSeries(h.seriesId))!)).decisions).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it('re-reads the series: a stale `all` row does not grab the backlog of a future series', async () => {
    await seedWorld(12);
    await updateSeries(h.seriesId, { monitoring: 'all' });
    const stale = (await getSeries(h.seriesId))!;
    await updateSeries(h.seriesId, { monitoring: 'future' });
    await updateSeriesMetadata(h.seriesId, { totalVolumes: 13 });
    const spy = stubGrab();
    const result = await runAutoGrabForSeries(stale);
    expect(result.decisions).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('re-reads the series: nothing is grabbed once monitoring went to none', async () => {
    await seedWorld();
    await updateSeries(h.seriesId, { monitoring: 'all' });
    const stale = (await getSeries(h.seriesId))!;
    await updateSeries(h.seriesId, { monitoring: 'none' });
    const spy = stubGrab();
    expect((await runAutoGrabForSeries(stale)).decisions).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it('all grabs every unowned volume', async () => {
    await seedWorld();
    await updateSeries(h.seriesId, { monitoring: 'all' });
    const spy = stubGrab();
    const result = await runAutoGrabForSeries((await getSeries(h.seriesId))!);
    expect(result.decisions).toBe(13);
    expect(spy).toHaveBeenCalledTimes(13);
  });
});
