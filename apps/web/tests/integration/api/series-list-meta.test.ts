import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertSeries } from '@/server/db/series';
import { insertLibraryFile } from '@/server/db/library-files';
import { GET } from '@/app/api/series/route';
import { expectShape } from '../../helpers/assert-spec';
import { SeriesListResponse } from '@/server/openapi/schemas/series';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

type Row = { id: number; primaryFormat: string | null; sizeBytes: number | null };

async function list(): Promise<Row[]> {
  const res = await GET(new NextRequest('http://localhost/api/series?limit=50'));
  await expectShape(SeriesListResponse, res, 'GET /api/series');
  return ((await res.json()) as { rows: Row[] }).rows;
}

async function mk(title: string): Promise<number> {
  return insertSeries({
    contentType: 'ebook',
    titleEnglish: title,
    status: 'finished',
    rootPath: `/media/books/${title}`,
    qualityProfileId: h.qpId,
    monitoring: 'all',
  });
}

describe('GET /api/series - primaryFormat and sizeBytes', () => {
  it('reports the most common extension and the total size', async () => {
    const id = await mk('Mixed');
    await insertLibraryFile({ seriesId: id, path: '/x/a.epub', sizeBytes: 1000 });
    await insertLibraryFile({ seriesId: id, path: '/x/b.epub', sizeBytes: 500 });
    await insertLibraryFile({ seriesId: id, path: '/x/c.pdf', sizeBytes: 5000 });
    const row = (await list()).find((r) => r.id === id)!;
    expect(row.primaryFormat).toBe('EPUB');
    expect(row.sizeBytes).toBe(6500);
  });

  it('breaks count ties by total bytes', async () => {
    const id = await mk('Tie');
    await insertLibraryFile({ seriesId: id, path: '/x/a.epub', sizeBytes: 10 });
    await insertLibraryFile({ seriesId: id, path: '/x/c.pdf', sizeBytes: 5000 });
    const row = (await list()).find((r) => r.id === id)!;
    expect(row.primaryFormat).toBe('PDF');
  });

  it('is null for a series with no files', async () => {
    const id = await mk('Empty');
    const row = (await list()).find((r) => r.id === id)!;
    expect(row.primaryFormat).toBeNull();
    expect(row.sizeBytes).toBeNull();
  });
});
