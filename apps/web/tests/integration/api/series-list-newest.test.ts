import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertSeries, getNewestReleases, NEW_RELEASE_WINDOW_MS } from '@/server/db/series';
import { insertLibraryFile } from '@/server/db/library-files';
import { insertVolume } from '@/server/db/volumes';
import { insertRelease } from '@/server/db/releases';
import { getDb } from '@/server/db/client';
import { libraryFiles } from '@/server/db/schema';
import { GET } from '@/app/api/series/route';
import { expectShape } from '../../helpers/assert-spec';
import { SeriesListResponse } from '@/server/openapi/schemas/series';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

type Row = {
  id: number;
  newestReleaseAt: string | null;
  newestLabel: string | null;
  lastFileAt: string | null;
};

async function list(): Promise<Row[]> {
  const res = await GET(new NextRequest('http://localhost/api/series?limit=50'));
  await expectShape(SeriesListResponse, res, 'GET /api/series');
  return ((await res.json()) as { rows: Row[] }).rows;
}

async function mk(title: string, contentType: 'manga' | 'comic' | 'ebook' = 'manga') {
  return insertSeries({
    contentType,
    titleEnglish: title,
    status: 'releasing',
    rootPath: `/media/${title}`,
    qualityProfileId: h.qpId,
    monitoring: 'all',
  });
}

async function release(seriesId: number): Promise<number> {
  const guid = `g-${Math.random().toString(36).slice(2)}`;
  return insertRelease({
    seriesId,
    indexerId: h.indexerId,
    indexerGuid: guid,
    title: 'R',
    link: `magnet:?xt=urn:btih:${guid}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    groupName: 'G',
    language: 'en',
    sizeBytes: 1,
    seeders: 1,
    leechers: 0,
    publishedAt: new Date(),
    score: null,
  });
}

async function landed(
  seriesId: number,
  opts: { vol?: number; ageMs?: number; fromRelease?: boolean },
): Promise<void> {
  const volumeId = opts.vol != null ? await insertVolume({ seriesId, number: opts.vol }) : null;
  const sourceReleaseId = opts.fromRelease === false ? null : await release(seriesId);
  const id = await insertLibraryFile({
    seriesId,
    volumeId,
    path: `/x/${seriesId}-${Math.random()}.cbz`,
    sizeBytes: 10,
    sourceReleaseId,
  });
  if (opts.ageMs) {
    await getDb()
      .update(libraryFiles)
      .set({ importedAt: new Date(Date.now() - opts.ageMs) })
      .where(eq(libraryFiles.id, id));
  }
}

describe('GET /api/series - newestReleaseAt / newestLabel', () => {
  it('labels the newest release that landed this week', async () => {
    const id = await mk('Fresh');
    await landed(id, { vol: 13, ageMs: 2 * 86_400_000 });
    await landed(id, { vol: 14, ageMs: 60_000 });
    const row = (await list()).find((r) => r.id === id)!;
    expect(row.newestLabel).toBe('Vol 14');
    expect(row.newestReleaseAt).not.toBeNull();
  });

  it('uses Issue for comics and a null label for files with no volume', async () => {
    const comic = await mk('Comic', 'comic');
    await landed(comic, { vol: 57 });
    const book = await mk('Book', 'ebook');
    await landed(book, {});
    const rows = await list();
    expect(rows.find((r) => r.id === comic)!.newestLabel).toBe('Issue 57');
    const b = rows.find((r) => r.id === book)!;
    expect(b.newestReleaseAt).not.toBeNull();
    expect(b.newestLabel).toBeNull();
  });

  it('is null outside the 7-day window and for files adopted from disk', async () => {
    const old = await mk('Old');
    await landed(old, { vol: 1, ageMs: NEW_RELEASE_WINDOW_MS + 60_000 });
    const disk = await mk('Disk');
    await landed(disk, { vol: 1, fromRelease: false });
    const rows = await list();
    for (const id of [old, disk]) {
      const r = rows.find((x) => x.id === id)!;
      expect(r.newestReleaseAt).toBeNull();
      expect(r.newestLabel).toBeNull();
    }
  });

  it('measures the window from the given server time', async () => {
    const id = await mk('Clock');
    await landed(id, { vol: 2 });
    const later = new Date(Date.now() + NEW_RELEASE_WINDOW_MS + 1000);
    expect((await getNewestReleases([id], later)).has(id)).toBe(false);
    expect((await getNewestReleases([id])).get(id)?.label).toBe('Vol 2');
  });

  it('lastFileAt is the newest file of any source, null without files', async () => {
    const disk = await mk('DiskOnly');
    await landed(disk, { vol: 1, fromRelease: false, ageMs: 30 * 86_400_000 });
    const none = await mk('NoFiles');
    const rows = await list();
    const d = rows.find((r) => r.id === disk)!;
    expect(d.lastFileAt).not.toBeNull();
    expect(Date.now() - Date.parse(d.lastFileAt!)).toBeGreaterThan(29 * 86_400_000);
    expect(rows.find((r) => r.id === none)!.lastFileAt).toBeNull();
  });
});
