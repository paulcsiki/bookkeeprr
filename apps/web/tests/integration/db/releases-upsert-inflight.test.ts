/**
 * A background poll or another series' search can upsert a GUID that is
 * already grabbed for one series. While that download is in flight (or done),
 * the row keeps its series and target, so the importer files it where it was
 * grabbed and the per-target guard keeps seeing it.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getRelease, upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload, updateDownload } from '@/server/db/downloads';
import { insertSeries } from '@/server/db/series';

let h: SeedHandle;
let otherSeriesId: number;

beforeEach(async () => {
  h = await seedDb();
  otherSeriesId = await insertSeries({
    anilistId: 2,
    status: 'releasing',
    rootPath: '/media/comics/Other',
    qualityProfileId: h.qpId,
    titleEnglish: 'Other Series',
  });
});
afterEach(() => h.cleanup());

function input(seriesId: number, low: number) {
  return {
    indexerId: h.indexerId,
    indexerGuid: 'shared-guid',
    seriesId,
    title: 'Shared Title v01',
    link: 'magnet:?xt=urn:btih:shared',
    targetKind: 'volume' as const,
    targetLow: low,
    targetHigh: low,
    sizeBytes: 1_000_000,
    seeders: 9,
    publishedAt: new Date(),
  };
}

it('keeps series and target while a download of the release is in flight', async () => {
  const id = await upsertReleaseByGuid(input(h.seriesId, 1));
  await insertDownload({ releaseId: id, clientRef: 'h1', status: 'downloading' });

  const again = await upsertReleaseByGuid(input(otherSeriesId, 4));
  expect(again).toBe(id);
  const row = (await getRelease(id))!;
  expect(row.seriesId).toBe(h.seriesId);
  expect(row.targetLow).toBe(1);
  expect(row.targetHigh).toBe(1);
  // Volatile fields still refresh.
  expect(row.seeders).toBe(9);
});

it('re-points a release whose only download failed', async () => {
  const id = await upsertReleaseByGuid(input(h.seriesId, 1));
  const d = await insertDownload({ releaseId: id, clientRef: 'h2', status: 'downloading' });
  await updateDownload(d, { status: 'failed', error: 'x' });

  await upsertReleaseByGuid(input(otherSeriesId, 4));
  const row = (await getRelease(id))!;
  expect(row.seriesId).toBe(otherSeriesId);
  expect(row.targetLow).toBe(4);
});

it('re-points a release with no download', async () => {
  const id = await upsertReleaseByGuid(input(h.seriesId, 1));
  await upsertReleaseByGuid(input(otherSeriesId, 4));
  expect((await getRelease(id))!.seriesId).toBe(otherSeriesId);
});
