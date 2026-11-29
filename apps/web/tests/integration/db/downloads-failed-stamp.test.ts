import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { downloads } from '@/server/db/schema';
import { upsertReleaseByGuid } from '@/server/db/releases';
import {
  countDownloadsForBadge,
  getDownload,
  insertDownload,
  updateDownload,
} from '@/server/db/downloads';

let h: SeedHandle;
let releaseId: number;
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  h = await seedDb();
  releaseId = await upsertReleaseByGuid({
    indexerId: h.indexerId,
    indexerGuid: 'g1',
    seriesId: h.seriesId,
    title: 't',
    link: 'm:1',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
});
afterEach(() => h.cleanup());

async function addedDaysAgo(clientRef: string, days: number): Promise<number> {
  const id = await insertDownload({ releaseId, client: 'qbittorrent', clientRef });
  getDb()
    .update(downloads)
    .set({ addedAt: new Date(Date.now() - days * DAY) })
    .where(eq(downloads.id, id))
    .run();
  return id;
}

describe('updateDownload failure stamp', () => {
  it('stamps completedAt when a row without one fails', async () => {
    const id = await addedDaysAgo('h1', 3);
    const before = Date.now();
    await updateDownload(id, { status: 'failed', error: 'stalled-30m' });
    const d = (await getDownload(id))!;
    expect(d.completedAt).not.toBeNull();
    expect(d.completedAt!.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('treats an explicit null completedAt in the patch the same way', async () => {
    const id = await addedDaysAgo('h1', 3);
    await updateDownload(id, { status: 'failed', completedAt: null });
    expect((await getDownload(id))!.completedAt).not.toBeNull();
  });

  it('keeps an existing completedAt (completed, then failed to import)', async () => {
    const id = await addedDaysAgo('h1', 3);
    const completed = new Date(Date.now() - 2 * DAY);
    await updateDownload(id, { status: 'completed', completedAt: completed });
    await updateDownload(id, { status: 'failed', error: 'import failed' });
    expect((await getDownload(id))!.completedAt!.getTime()).toBe(completed.getTime());
  });

  it('does not stamp on other transitions', async () => {
    const id = await addedDaysAgo('h1', 3);
    await updateDownload(id, { status: 'downloading' });
    expect((await getDownload(id))!.completedAt).toBeNull();
  });

  it('counts an old grab that just failed as a recent failure', async () => {
    const fresh = await addedDaysAgo('h1', 3);
    await updateDownload(fresh, { status: 'failed', error: 'stalled-30m' });
    const old = await addedDaysAgo('h2', 3);
    await updateDownload(old, { status: 'completed', completedAt: new Date(Date.now() - 2 * DAY) });
    await updateDownload(old, { status: 'failed', error: 'import failed' });
    const counts = await countDownloadsForBadge(new Date());
    expect(counts.failed).toBe(2);
    expect(counts.failedRecent).toBe(1);
  });
});
