import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { listCalendarEntries } from '@/server/db/calendar';
import { insertSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertChapter } from '@/server/db/chapters';
import { insertLibraryFile } from '@/server/db/library-files';
import { insertRelease } from '@/server/db/releases';
import { insertDownload, updateDownload } from '@/server/db/downloads';

let h: SeedHandle;
let comicId: number;

const day = (d: number): Date => new Date(Date.UTC(2026, 10, d));

beforeEach(async () => {
  h = await seedDb();
  comicId = await insertSeries({
    contentType: 'comic',
    status: 'releasing',
    rootPath: '/media/comics/Saga',
    qualityProfileId: h.qpId,
    titleEnglish: 'Saga',
  });
  // Inserted out of date order so the SQL ordering is what the limit relies on.
  await insertVolume({ seriesId: h.seriesId, number: 4, releaseDate: day(20) });
  await insertVolume({ seriesId: h.seriesId, number: 2, releaseDate: day(5) });
  await insertVolume({ seriesId: comicId, number: 51, releaseDate: day(3) });
  await insertVolume({ seriesId: h.seriesId, number: 3, releaseDate: day(12) });
});
afterEach(() => h.cleanup());

describe('listCalendarEntries', () => {
  it('returns every release in the window without options', async () => {
    const rows = await listCalendarEntries(day(1), day(30));
    expect(rows.map((r) => r.date)).toEqual([
      '2026-11-03',
      '2026-11-05',
      '2026-11-12',
      '2026-11-20',
    ]);
  });

  it('limit keeps the earliest release dates', async () => {
    const rows = await listCalendarEntries(day(1), day(30), { limit: 2 });
    expect(rows.map((r) => r.date)).toEqual(['2026-11-03', '2026-11-05']);
  });

  it('contentType filters before the limit applies', async () => {
    const rows = await listCalendarEntries(day(1), day(30), { limit: 2, contentType: 'manga' });
    expect(rows.map((r) => [r.date, r.volumeNumber])).toEqual([
      ['2026-11-05', 2],
      ['2026-11-12', 3],
    ]);
  });
});

describe('listCalendarEntries chapter entries (units: all)', () => {
  it('adds dated comic issues and chapters of chapter-tracked series, not of volume-tracked ones', async () => {
    // A comic issue (ComicVine store date).
    await insertChapter({
      seriesId: comicId,
      numberText: '52',
      numberSort: 52,
      releaseDate: day(8),
    });
    // A chapter of the volume-tracked manga that has dated volumes: left out.
    await insertChapter({
      seriesId: h.seriesId,
      numberText: '30',
      numberSort: 30,
      releaseDate: day(9),
    });
    // A novel with no dated volumes (NovelUpdates feed): included.
    const novel = await insertSeries({
      contentType: 'light_novel',
      status: 'releasing',
      rootPath: '/media/books/Nu',
      qualityProfileId: h.qpId,
      titleEnglish: 'Nu Novel',
    });
    await insertChapter({
      seriesId: novel,
      numberText: '120',
      numberSort: 120,
      releaseDate: day(10),
    });

    const volumesOnly = await listCalendarEntries(day(1), day(30));
    expect(volumesOnly.every((e) => e.kind === 'volume')).toBe(true);

    const all = await listCalendarEntries(day(1), day(30), { units: 'all' });
    const chapters = all.filter((e) => e.kind === 'chapter');
    expect(chapters.map((e) => [e.seriesTitle, e.chapterNumber, e.date])).toEqual([
      ['Saga', '52', '2026-11-08'],
      ['Nu Novel', '120', '2026-11-10'],
    ]);
    expect(chapters[0]!.key).toMatch(/^c\d+$/);
    expect(chapters[0]!.volumeNumber).toBeNull();
  });
});

describe('listCalendarEntries per-release state', () => {
  let guid = 0;
  async function release(
    seriesId: number,
    targetKind: 'volume' | 'chapter' | 'batch',
    low: number | null,
    high: number | null,
    sizeBytes = 1000,
  ): Promise<number> {
    guid += 1;
    return insertRelease({
      seriesId,
      indexerId: h.indexerId,
      indexerGuid: `g-${guid}`,
      title: `r${guid}`,
      link: 'magnet:?xt=urn:btih:x',
      targetKind,
      targetLow: low,
      targetHigh: high,
      sizeBytes,
      publishedAt: day(1),
    });
  }
  const byNumber = async (seriesTitle = 'Test Series') =>
    new Map(
      (await listCalendarEntries(day(1), day(30)))
        .filter((e) => e.seriesTitle === seriesTitle)
        .map((e) => [e.volumeNumber, e]),
    );

  it('defaults to not on disk and no download', async () => {
    const rows = await listCalendarEntries(day(1), day(30));
    expect(rows.every((r) => r.onDisk === false && r.download === null)).toBe(true);
  });

  it('marks a volume with a linked library file as on disk', async () => {
    const vols = await byNumber();
    await insertLibraryFile({
      seriesId: h.seriesId,
      volumeId: vols.get(3)!.volumeId,
      path: '/media/v3.cbz',
      sizeBytes: 10,
    });
    const after = await byNumber();
    expect(after.get(3)!.onDisk).toBe(true);
    expect(after.get(2)!.onDisk).toBe(false);
  });

  it('attaches an active download whose volume range covers the volume', async () => {
    const r = await release(h.seriesId, 'volume', 2, 3, 2000);
    const d = await insertDownload({ releaseId: r, clientRef: 'hash-a', status: 'downloading' });
    await updateDownload(d, { bytesDownloaded: 500 });
    const vols = await byNumber();
    expect(vols.get(2)!.download).toEqual({ status: 'downloading', progress: 0.25 });
    expect(vols.get(3)!.download).toEqual({ status: 'downloading', progress: 0.25 });
    expect(vols.get(4)!.download).toBeNull();
  });

  it('a rangeless batch covers the whole series; chapter releases and finished downloads do not count', async () => {
    const batch = await release(h.seriesId, 'batch', null, null);
    await insertDownload({ releaseId: batch, clientRef: 'hash-b', status: 'queued' });
    const chapter = await release(comicId, 'chapter', 51, 51);
    await insertDownload({ releaseId: chapter, clientRef: 'hash-c', status: 'downloading' });
    const done = await release(comicId, 'volume', 51, null);
    await insertDownload({ releaseId: done, clientRef: 'hash-d', status: 'imported' });

    const vols = await byNumber();
    for (const n of [2, 3, 4]) expect(vols.get(n)!.download?.status).toBe('queued');
    expect((await byNumber('Saga')).get(51)!.download).toBeNull();
  });

  it('prefers client-reported progress and the furthest-along download', async () => {
    const a = await release(h.seriesId, 'volume', 4, null);
    await insertDownload({ releaseId: a, clientRef: 'hash-e', status: 'queued' });
    const b = await release(h.seriesId, 'volume', 4, 4);
    const d = await insertDownload({ releaseId: b, clientRef: 'hash-f', status: 'downloading' });
    await updateDownload(d, { progress: 0.6 });
    expect((await byNumber()).get(4)!.download).toEqual({ status: 'downloading', progress: 0.6 });
  });
});
