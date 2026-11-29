import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { getDb } from '@/server/db/client';
import { series } from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import { getSeriesAcquisition } from '@/server/acquisition/series-acquisition';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

describe('getSeriesAcquisition', () => {
  it('marks a downloading volume and tolerates no torrent client', async () => {
    const releaseId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g1',
      seriesId: h.seriesId,
      title: 'Vol 1',
      link: 'm:1',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 100,
      publishedAt: new Date(),
      score: 80,
    });
    await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: 'abc',
      status: 'downloading',
    });
    const r = await getSeriesAcquisition(h.seriesId);
    expect(r).not.toBeNull();
    expect(r!.units).toHaveLength(1);
    expect(r!.units[0]).toMatchObject({
      unitId: h.volumeId,
      kind: 'volume',
      state: 'downloading',
      speedBps: null,
      releaseTitle: 'Vol 1',
    });
    expect(r!.counts).toEqual({ owned: 0, total: 1, inFlight: 1 });
  });

  it('returns null for an unknown series', async () => {
    expect(await getSeriesAcquisition(999999)).toBeNull();
  });

  it('freezes the future floor lazily and reports monitoring and futureFloor', async () => {
    await getDb().update(series).set({ monitoring: 'future' }).where(eq(series.id, h.seriesId));
    const r = await getSeriesAcquisition(h.seriesId);
    expect(r!.monitoring).toBe('future');
    expect(r!.futureFloor).toBe(1);
    expect(r!.units[0]!.state).toBe('unmonitored');
    const [row] = await getDb().select().from(series).where(eq(series.id, h.seriesId));
    expect(row!.futureFloor).toBe(1);
  });
});
