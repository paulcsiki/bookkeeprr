import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { activeJobKindsForSeries, enqueueJob } from '@/server/db/jobs';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

async function downloadFor(seriesId: number, guid: string): Promise<number> {
  const releaseId = await upsertReleaseByGuid({
    indexerId: h.indexerId,
    indexerGuid: guid,
    seriesId,
    title: guid,
    link: `m:${guid}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
  return insertDownload({ releaseId, client: 'qbittorrent', clientRef: `hash-${guid}` });
}

describe('activeJobKindsForSeries - import jobs', () => {
  it('reports a pending import job whose download belongs to the series', async () => {
    const downloadId = await downloadFor(h.seriesId, 'imp-1');
    await enqueueJob('import', { downloadId });
    expect(await activeJobKindsForSeries(h.seriesId)).toEqual(['import']);
  });

  it('ignores an import job for another series download', async () => {
    const downloadId = await downloadFor(h.seriesId, 'imp-2');
    await enqueueJob('import', { downloadId });
    expect(await activeJobKindsForSeries(h.seriesId + 999)).toEqual([]);
  });

  it('ignores an import job whose download no longer exists', async () => {
    await enqueueJob('import', { downloadId: 424242 });
    expect(await activeJobKindsForSeries(h.seriesId)).toEqual([]);
  });
});
