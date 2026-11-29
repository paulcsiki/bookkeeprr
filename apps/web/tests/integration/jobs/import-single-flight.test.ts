import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertSeries } from '@/server/db/series';
import { insertRelease } from '@/server/db/releases';
import { insertDownload, getDownload } from '@/server/db/downloads';

const ctl = vi.hoisted(() => ({ gate: null as Promise<void> | null, calls: 0 }));
vi.mock('@/server/importer', () => ({
  importDownload: vi.fn(async () => {
    ctl.calls++;
    if (ctl.gate) await ctl.gate;
    return { imported: [], skipped: [], conflicts: [], failed: [] };
  }),
}));

import { importDescriptor } from '@/server/jobs/kinds/import';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  ctl.gate = null;
  ctl.calls = 0;
});
afterEach(() => h.cleanup());

describe('import job single flight', () => {
  it('a retry while the same download is still importing does nothing', async () => {
    const seriesId = await insertSeries({
      contentType: 'manga',
      anilistId: null,
      status: 'releasing',
      rootPath: '/media/manga/x',
      qualityProfileId: h.qpId,
      titleEnglish: 'X',
    });
    const releaseId = await insertRelease({
      indexerId: h.indexerId,
      indexerGuid: 'g',
      seriesId,
      title: 'X v01',
      link: 'magnet:?xt=urn:btih:' + 'a'.repeat(40),
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 1,
      publishedAt: new Date(),
    });
    const downloadId = await insertDownload({ releaseId, clientRef: 'a'.repeat(40), status: 'completed' });
    let release!: () => void;
    ctl.gate = new Promise<void>((r) => (release = r));
    const first = importDescriptor.handler({ downloadId }, 1);
    while (ctl.calls === 0) await new Promise((r) => setTimeout(r, 5));
    const second = await importDescriptor.handler({ downloadId }, 2);
    expect(second).toEqual({ imported: [], skipped: [], conflicts: [], failed: [] });
    expect(ctl.calls).toBe(1);
    expect((await getDownload(downloadId))?.status).toBe('importing');
    release();
    await first;
    // Once the first attempt is done, a later run imports again.
    await importDescriptor.handler({ downloadId }, 3);
    expect(ctl.calls).toBe(2);
  });
});
