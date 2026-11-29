import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seedDb, seedSeriesAndRelease, type SeedHandle } from '../helpers/seed';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { getDb } from '@/server/db/client';
import { downloads } from '@/server/db/schema';
import { GET } from '@/app/api/downloads/route';
import { expectShape } from '../../helpers/assert-spec';
import { DownloadsListResponse, MessageResponse } from '@/server/openapi/schemas/downloads';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

const req = (qs: string) => new Request(`http://localhost/api/downloads${qs}`);

describe('GET /api/downloads?seriesId', () => {
  it('filters by series before the 200-row cap', async () => {
    // The target series' only download is older than 205 rows of another series.
    const mine = await upsertReleaseByGuid({
      indexerId: h.indexerId,
      indexerGuid: 'mine',
      seriesId: h.seriesId,
      title: 'Mine v01',
      link: 'm:mine',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    const mineDl = await insertDownload({ releaseId: mine, clientRef: 'mine' });
    await getDb()
      .update(downloads)
      .set({ addedAt: new Date('2020-01-01T00:00:00Z') })
      .where(eq(downloads.id, mineDl));
    const other = await seedSeriesAndRelease({ qpId: h.qpId, indexerId: h.indexerId });
    for (let i = 0; i < 205; i++) {
      await insertDownload({ releaseId: other.releaseId, clientRef: `o${i}` });
    }

    const all = await (await GET(req(''))).json();
    expect(all.downloads).toHaveLength(200);
    expect(all.downloads.some((d: { id: number }) => d.id === mineDl)).toBe(false);

    const res = await GET(req(`?seriesId=${h.seriesId}`));
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads?seriesId');
    const body = await res.json();
    expect(body.downloads.map((d: { id: number }) => d.id)).toEqual([mineDl]);
    expect(body.downloads[0].series.id).toBe(h.seriesId);
  });

  it('rejects a malformed seriesId', async () => {
    const res = await GET(req('?seriesId=abc'));
    expect(res.status).toBe(400);
    await expectShape(MessageResponse, res, 'GET /api/downloads 400');
  });
});
