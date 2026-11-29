import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getAcquisitionCounts, insertSeries } from '@/server/db/series';
import { insertLibraryFile } from '@/server/db/library-files';
import { insertChapter } from '@/server/db/chapters';
import { GET } from '@/app/api/series/route';
import { expectShape } from '../../helpers/assert-spec';
import { SeriesListResponse } from '@/server/openapi/schemas/series';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

type Row = { id: number; downloaded: number; downloadedChapters: number };

async function list(): Promise<Row[]> {
  const res = await GET(new NextRequest('http://localhost/api/series?limit=50'));
  await expectShape(SeriesListResponse, res, 'GET /api/series');
  return ((await res.json()) as { rows: Row[] }).rows;
}

async function manga(title: string): Promise<number> {
  return insertSeries({
    contentType: 'manga',
    titleEnglish: title,
    status: 'releasing',
    rootPath: `/media/manga/${title}`,
    qualityProfileId: h.qpId,
    monitoring: 'all',
  });
}

describe('GET /api/series - chapter files', () => {
  it('counts chapter files a series owns as downloadedChapters', async () => {
    const id = await manga('Chapters');
    const c1 = await insertChapter({ seriesId: id, numberText: '1', numberSort: 1 });
    const c2 = await insertChapter({ seriesId: id, numberText: '2', numberSort: 2 });
    await insertChapter({ seriesId: id, numberText: '3', numberSort: 3 });
    await insertLibraryFile({ seriesId: id, chapterId: c1, path: '/m/c1.cbz', sizeBytes: 1 });
    await insertLibraryFile({ seriesId: id, chapterId: c2, path: '/m/c2.cbz', sizeBytes: 1 });
    // A duplicate file for chapter 2 is still one chapter.
    await insertLibraryFile({ seriesId: id, chapterId: c2, path: '/m/c2b.cbz', sizeBytes: 1 });
    const row = (await list()).find((r) => r.id === id)!;
    expect(row.downloaded).toBe(0);
    expect(row.downloadedChapters).toBe(2);
  });

  it('is 0 for a series without chapter files', async () => {
    const id = await manga('Empty');
    const row = (await list()).find((r) => r.id === id)!;
    expect(row.downloadedChapters).toBe(0);
  });

  it('the web library acquisition counts carry owned chapters too', async () => {
    const id = await manga('Web');
    const c1 = await insertChapter({ seriesId: id, numberText: '1', numberSort: 1 });
    await insertLibraryFile({ seriesId: id, chapterId: c1, path: '/m/w1.cbz', sizeBytes: 1 });
    expect((await getAcquisitionCounts()).get(id)).toMatchObject({ owned: 0, ownedChapters: 1 });
  });
});
