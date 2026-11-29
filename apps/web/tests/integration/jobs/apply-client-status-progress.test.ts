/**
 * Torrent clients report a fractional progress over the files actually selected
 * for download. The watcher persists it next to the byte count so the series
 * page shows a percent that reaches 100 even when some files are deselected.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { getDownload, insertDownload } from '@/server/db/downloads';
import { applyClientStatus } from '@/server/jobs/kinds/qbt-watch';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

async function seedDownload(status: 'queued' | 'downloading'): Promise<number> {
  const releaseId = await upsertReleaseByGuid({
    indexerId: h.indexerId,
    indexerGuid: `g-${status}`,
    seriesId: h.seriesId,
    title: 'Test Series v01',
    link: 'magnet:?xt=urn:btih:abc',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 1_000_000,
    publishedAt: new Date(),
  });
  return insertDownload({ releaseId, clientRef: `hash-${status}`, status });
}

it('a byte-tracked client that progresses also persists its fractional progress', async () => {
  const id = await seedDownload('downloading');
  const d = (await getDownload(id))!;
  await applyClientStatus(
    d,
    { ref: d.clientRef, status: 'downloading', bytesDownloaded: 400_000, progress: 0.8, speed: 1 },
    { stallMs: 60_000 },
  );
  const after = (await getDownload(id))!;
  expect(after.bytesDownloaded).toBe(400_000);
  expect(after.progress).toBeCloseTo(0.8);
});

it('entering downloading records the torrent progress too', async () => {
  const id = await seedDownload('queued');
  const d = (await getDownload(id))!;
  await applyClientStatus(
    d,
    { ref: d.clientRef, status: 'downloading', bytesDownloaded: 10, progress: 0.25, speed: 1 },
    { stallMs: 60_000 },
  );
  const after = (await getDownload(id))!;
  expect(after.status).toBe('downloading');
  expect(after.progress).toBeCloseTo(0.25);
});
