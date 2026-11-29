import { describe, expect, it } from 'vitest';
import type { ChapterRow, LibraryFileRow, SeriesRow, VolumeRow } from '@/server/db/schema';
import {
  buildChapterItems,
  buildReadCta,
  buildVolumeTiles,
  collectionSummary,
  detailFacts,
  downloadingNumbers,
  fileSummary,
  focusQuery,
  groupByVolume,
  holdings,
  isSingleItem,
  kindLabel,
  looseChapterFiles,
  unitLabel,
  unitsFor,
} from '@/app/(app)/library/[id]/view-model';
import { fmtRuntime } from '@/lib/format';

const vol = (id: number, number: number, over: Partial<VolumeRow> = {}): VolumeRow =>
  ({
    id,
    seriesId: 1,
    number,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
    ...over,
  }) as VolumeRow;
const file = (id: number, over: Partial<LibraryFileRow> = {}): LibraryFileRow =>
  ({
    id,
    seriesId: 1,
    volumeId: null,
    chapterId: null,
    path: `/m/f${id}.cbz`,
    sizeBytes: 1024 * 1024,
    hashSha1: null,
    importedAt: new Date(0),
    sourceReleaseId: null,
    bundledChapterIdsJson: null,
    ...over,
  }) as LibraryFileRow;
const ch = (id: number, n: number, over: Partial<ChapterRow> = {}): ChapterRow =>
  ({
    id,
    seriesId: 1,
    volumeId: null,
    numberText: String(n),
    numberSort: n,
    title: null,
    releaseDate: null,
    mangadexChapterId: null,
    ...over,
  }) as ChapterRow;
const series = (over: Partial<SeriesRow> = {}): SeriesRow =>
  ({
    id: 1,
    contentType: 'manga',
    granularity: 'volume',
    status: 'releasing',
    monitoring: 'all',
    totalVolumes: null,
    totalChapters: null,
    runtimeMinutes: null,
    pageCount: null,
    addedAt: new Date('2024-03-11T00:00:00Z'),
    rootPath: '/m',
    ...over,
  }) as SeriesRow;

describe('units', () => {
  it('is content-type aware', () => {
    expect(unitsFor('manga').tab).toBe('Volumes');
    expect(unitsFor('comic').tab).toBe('Issues');
    expect(unitsFor('ebook').many).toBe('books');
    expect(unitLabel('comic', 3)).toBe('#3');
    expect(unitLabel('light_novel', 3)).toBe('Vol. 3');
  });
  it('single item: audiobooks and one-book ebooks', () => {
    expect(isSingleItem({ contentType: 'audiobook', totalVolumes: 5 })).toBe(true);
    expect(isSingleItem({ contentType: 'ebook', totalVolumes: null })).toBe(true);
    expect(isSingleItem({ contentType: 'ebook', totalVolumes: 3 })).toBe(false);
    expect(isSingleItem({ contentType: 'manga', totalVolumes: 1 })).toBe(false);
  });
  it('focus query per type', () => {
    expect(focusQuery('Chainsaw Man', 'manga', 'volume', 3)).toBe('Chainsaw Man v03');
    expect(focusQuery('Saga', 'comic', 'volume', 12)).toBe('Saga #12');
    expect(focusQuery('X', 'manga', 'chapter', '61')).toBe('X 61');
  });
});

describe('downloadingNumbers', () => {
  it('maps volume and batch ranges with percent; ignores chapter releases for volumes', () => {
    const m = downloadingNumbers(
      [
        {
          targetKind: 'volume',
          targetLow: 18,
          targetHigh: 18,
          progress: null,
          bytesDownloaded: 64,
          sizeBytes: 100,
        },
        {
          targetKind: 'batch',
          targetLow: 1,
          targetHigh: 2,
          progress: 0.5,
          bytesDownloaded: 0,
          sizeBytes: 0,
        },
        {
          targetKind: 'chapter',
          targetLow: 3,
          targetHigh: 3,
          progress: null,
          bytesDownloaded: 0,
          sizeBytes: 0,
        },
      ],
      'volume',
    );
    expect(m.get(18)).toBe(64);
    expect(m.get(1)).toBe(50);
    expect(m.has(3)).toBe(false);
  });
});

describe('downloadingNumbers decimals and ranges', () => {
  const dl = (
    targetKind: 'volume' | 'chapter' | 'batch',
    targetLow: number,
    targetHigh: number | null,
    progress: number | null = 0.25,
  ) => ({ targetKind, targetLow, targetHigh, progress, bytesDownloaded: 0, sizeBytes: 0 });

  it('a single decimal target 10.5 is downloading (and only 10.5)', () => {
    const m = downloadingNumbers([dl('chapter', 10.5, 10.5)], 'chapter');
    expect(m.has(10.5)).toBe(true);
    expect(m.get(10.5)).toBe(25);
    expect(m.has(10)).toBe(false);
    expect(m.has(11)).toBe(false);
  });
  it('a decimal range 9.5-10.5 covers both ends and the integer inside', () => {
    const m = downloadingNumbers([dl('volume', 9.5, 10.5)], 'volume');
    expect(m.has(9.5)).toBe(true);
    expect(m.has(10)).toBe(true);
    expect(m.has(10.5)).toBe(true);
    expect(m.has(9)).toBe(false);
    expect(m.has(11)).toBe(false);
  });
  it('an integer range 1-3 covers 1, 2, 3 and the decimal 2.5 volume', () => {
    const m = downloadingNumbers([dl('batch', 1, 3, 0.5)], 'volume');
    expect([1, 2, 3].every((n) => m.has(n))).toBe(true);
    expect(m.has(2.5)).toBe(true);
    expect(m.get(2.5)).toBe(50);
    expect(m.has(4)).toBe(false);
  });
  it('a 2.5 volume target marks the 2.5 volume tile downloading', () => {
    const tiles = buildVolumeTiles({
      contentType: 'manga',
      volumes: [vol(1, 2), vol(2, 2.5), vol(3, 3)],
      files: [],
      downloading: downloadingNumbers([dl('volume', 2.5, null, 0.4)], 'volume'),
    });
    expect(tiles.map((t) => t.state)).toEqual(['missing', 'downloading', 'missing']);
    expect(tiles[1]!.dlPct).toBe(40);
  });
  it('a 10.5 chapter release marks chapter 10.5 downloading, not chapter 10', () => {
    const items = buildChapterItems({
      chapters: [ch(1, 10), ch(2, 10.5), ch(3, 11)],
      volumes: [],
      files: [],
      downloading: downloadingNumbers([dl('chapter', 10.5, 10.5)], 'chapter'),
    });
    expect(items.map((c) => c.downloading)).toEqual([false, true, false]);
  });
  it('a chapter batch spanning more than 500 numbers (1-1050) is downloading', () => {
    const m = downloadingNumbers([dl('chapter', 1, 1050, 0.3)], 'chapter');
    expect(m.has(1)).toBe(true);
    expect(m.has(700)).toBe(true);
    expect(m.has(1050)).toBe(true);
    expect(m.get(1050)).toBe(30);
    expect(m.has(1051)).toBe(false);
    const items = buildChapterItems({
      chapters: [ch(1, 1), ch(2, 600), ch(3, 1050), ch(4, 1051)],
      volumes: [],
      files: [],
      downloading: m,
    });
    expect(items.map((c) => c.downloading)).toEqual([true, true, true, false]);
  });
  it('an inverted range is ignored', () => {
    const m = downloadingNumbers([dl('chapter', 10, 5)], 'chapter');
    expect(m.has(7)).toBe(false);
  });
  it('overlapping ranges report the highest percent', () => {
    const m = downloadingNumbers([dl('volume', 1, 2, 0.1), dl('batch', 2, 4, 0.9)], 'volume');
    expect(m.get(2)).toBe(90);
    expect(m.get(1)).toBe(10);
  });
});

describe('downloadingNumbers percent', () => {
  const base = {
    targetKind: 'volume' as const,
    targetLow: 1,
    targetHigh: 1,
    progress: null,
    bytesDownloaded: 50,
    sizeBytes: 100,
  };
  it('completed and importing downloads are 100 even when bytes lag', () => {
    expect(downloadingNumbers([{ ...base, status: 'completed' }], 'volume').get(1)).toBe(100);
    expect(downloadingNumbers([{ ...base, status: 'importing' }], 'volume').get(1)).toBe(100);
  });
  it("the client's own progress wins over bytes / release size (deselected files)", () => {
    expect(
      downloadingNumbers([{ ...base, status: 'downloading', progress: 1 }], 'volume').get(1),
    ).toBe(100);
  });
  it('falls back to bytes / release size without a client progress', () => {
    expect(downloadingNumbers([{ ...base, status: 'downloading' }], 'volume').get(1)).toBe(50);
  });
});

describe('buildVolumeTiles', () => {
  const now = new Date('2026-11-20T00:00:00Z');
  it('derives owned / downloading / upcoming / missing and read state only for owned', () => {
    const tiles = buildVolumeTiles({
      contentType: 'manga',
      volumes: [
        vol(1, 1),
        vol(2, 2),
        vol(3, 3),
        vol(4, 4, { releaseDate: new Date('2026-12-01T00:00:00Z') }),
      ],
      files: [file(10, { volumeId: 1 })],
      readStates: new Map([
        [1, 'finished'],
        [2, 'reading'],
      ]),
      downloading: new Map([[3, 40]]),
      now,
    });
    expect(tiles.map((t) => t.state)).toEqual(['owned', 'missing', 'downloading', 'upcoming']);
    expect(tiles[0]!.read).toBe('finished');
    expect(tiles[1]!.read).toBe('unread');
    expect(tiles[2]!.dlPct).toBe(40);
    expect(tiles[0]!.file).toEqual({ id: 10, path: '/m/f10.cbz' });
    expect(tiles[0]!.title).toBe('Volume 1');
  });
  it('a chapter file does not make its volume owned', () => {
    const [t] = buildVolumeTiles({
      contentType: 'comic',
      volumes: [vol(1, 1)],
      files: [file(10, { volumeId: 1, chapterId: 5 })],
      now,
    });
    expect(t!.state).toBe('missing');
    expect(t!.title).toBe('Issue 1');
  });
});

describe('chapters', () => {
  it('presence via own file, volume file or owned-through cutoff; read links', () => {
    const items = buildChapterItems({
      chapters: [ch(1, 1, { volumeId: 1 }), ch(2, 2), ch(3, 3), ch(4, 4)],
      volumes: [vol(1, 1)],
      files: [file(10, { volumeId: 1 }), file(11, { chapterId: 3 })],
      ownedThroughChapter: 2,
      downloading: new Map([[4, null]]),
    });
    expect(items.map((c) => c.present)).toEqual([true, true, true, false]);
    expect(items[0]!.readHref).toBe('/read/v/1');
    expect(items[1]!.readHref).toBeNull();
    expect(items[2]!.readHref).toBe('/read/f/11');
    expect(items[2]!.file?.id).toBe(11);
    expect(items[3]!.downloading).toBe(true);
    expect(items[0]!.volumeNumber).toBe(1);
  });
  it('a bundled volume file only covers the chapters it lists', () => {
    // Volume 1 was bundled from chapters 1 and 2; chapter 3 was mapped to the
    // volume afterwards and is not inside the bundle.
    const items = buildChapterItems({
      chapters: [ch(1, 1, { volumeId: 1 }), ch(2, 2, { volumeId: 1 }), ch(3, 3, { volumeId: 1 })],
      volumes: [vol(1, 1)],
      files: [file(10, { volumeId: 1, bundledChapterIdsJson: '[1,2]' })],
    });
    expect(items.map((c) => c.present)).toEqual([true, true, false]);
    expect(items.map((c) => c.readHref)).toEqual(['/read/v/1', '/read/v/1', null]);
    expect(items.map((c) => c.volumeFileId)).toEqual([10, 10, null]);
  });
  it('a chapter file in a volume does not make its sibling chapters present', () => {
    const items = buildChapterItems({
      chapters: [ch(1, 1, { volumeId: 1 }), ch(2, 2, { volumeId: 1 })],
      volumes: [vol(1, 1)],
      files: [file(11, { volumeId: 1, chapterId: 1 })],
    });
    expect(items.map((c) => c.present)).toEqual([true, false]);
    expect(items[1]!.readHref).toBeNull();
    expect(items[1]!.volumeFileId).toBeNull();
  });
  it('an ordinary volume file covers every chapter of its volume', () => {
    const items = buildChapterItems({
      chapters: [ch(1, 1, { volumeId: 1 }), ch(2, 2, { volumeId: 1 })],
      volumes: [vol(1, 1)],
      files: [file(10, { volumeId: 1 })],
    });
    expect(items.map((c) => c.present)).toEqual([true, true]);
    expect(items.map((c) => c.volumeFileId)).toEqual([10, 10]);
  });
  it('groups by volume with unvolumed chapters last', () => {
    const g = groupByVolume(
      [{ volumeNumber: null }, { volumeNumber: 2 }, { volumeNumber: 1 }, { volumeNumber: 2 }],
      'manga',
    );
    expect(g.map((x) => x.label)).toEqual(['Volume 1', 'Volume 2', 'Not in a volume yet']);
    expect(g[1]!.items).toHaveLength(2);
  });
  it('loose chapter files exclude chapters held by a volume file', () => {
    const loose = looseChapterFiles(
      [file(1, { volumeId: 1 }), file(2, { chapterId: 20 }), file(3, { chapterId: 21 })],
      [ch(20, 20, { volumeId: 1 }), ch(21, 21)],
    );
    expect(loose.map((l) => l.chapter.id)).toEqual([21]);
  });
});

describe('holdings', () => {
  it('volume series counts missing only for out-and-not-downloading volumes', () => {
    const tiles = buildVolumeTiles({
      contentType: 'manga',
      volumes: [vol(1, 1), vol(2, 2), vol(3, 3)],
      files: [file(1, { volumeId: 1 })],
      downloading: new Map([[3, null]]),
    });
    const h = holdings({
      contentType: 'manga',
      granularity: 'volume',
      single: false,
      files: [file(1, { volumeId: 1 })],
      tiles,
      chapters: [],
    });
    expect(h).toMatchObject({
      owned: 1,
      total: 3,
      missing: 1,
      ownedNone: false,
      noun: 'volumes on disk',
    });
  });
  it('complete series has nothing missing', () => {
    const files = [file(1, { volumeId: 1 })];
    const tiles = buildVolumeTiles({ contentType: 'manga', volumes: [vol(1, 1)], files });
    expect(
      holdings({
        contentType: 'manga',
        granularity: 'volume',
        single: false,
        files,
        tiles,
        chapters: [],
      }).missing,
    ).toBe(0);
  });
  it('single items never report missing; ownedNone when no files', () => {
    expect(
      holdings({
        contentType: 'audiobook',
        granularity: 'volume',
        single: true,
        files: [],
        tiles: [],
        chapters: [],
      }),
    ).toMatchObject({ owned: 0, total: 1, missing: 0, ownedNone: true });
  });
});

describe('kindLabel', () => {
  it('per type and granularity', () => {
    expect(kindLabel(series({ totalVolumes: 19 }), false, 0)).toBe('19 volumes');
    expect(kindLabel(series({ contentType: 'comic', totalVolumes: null }), false, 4)).toBe(
      '4 issues',
    );
    expect(kindLabel(series({ granularity: 'chapter', totalChapters: 78 }), false, 0)).toBe(
      '78 chapters',
    );
    // Single items state a fact, not the type again (the pill already says it).
    expect(kindLabel(series({ contentType: 'audiobook', runtimeMinutes: 970 }), true, 0)).toBe(
      fmtRuntime(970),
    );
    expect(kindLabel(series({ contentType: 'ebook', pageCount: 312 }), true, 0)).toBe('312 pages');
    expect(
      kindLabel(series({ contentType: 'audiobook', runtimeMinutes: null }), true, 0),
    ).toBeNull();
    expect(kindLabel(series({ contentType: 'ebook', pageCount: null }), true, 0)).toBeNull();
  });
});

describe('buildReadCta', () => {
  const base = { single: false, volumes: [vol(1, 1), vol(2, 2)], chapters: [] as ChapterRow[] };
  it('resumes the in-progress file with place and percent', () => {
    const cta = buildReadCta({
      ...base,
      series: series(),
      resume: { readableKey: 'page:file:11', position: 0.46 },
      files: [file(10, { volumeId: 1 }), file(11, { volumeId: 2 })],
    });
    expect(cta).toEqual({
      href: '/read/f/11',
      label: 'Continue reading',
      detail: 'Vol. 2 · 46%',
      pct: 46,
    });
  });
  it('falls back to the lowest owned volume', () => {
    const cta = buildReadCta({
      ...base,
      series: series(),
      resume: null,
      files: [file(11, { volumeId: 2 }), file(10, { volumeId: 1 })],
    });
    expect(cta).toMatchObject({ href: '/read/v/1', label: 'Read', detail: 'Vol. 1', pct: null });
  });
  it('audiobook says Listen without repeating the runtime', () => {
    const cta = buildReadCta({
      single: true,
      volumes: [vol(1, 1)],
      chapters: [],
      series: series({ contentType: 'audiobook', runtimeMinutes: 784 }),
      resume: null,
      files: [file(10, { volumeId: 1 })],
    });
    // The runtime is the header fact; the button doesn't repeat it.
    expect(cta).toMatchObject({ href: '/read/v/1', label: 'Listen', detail: null });
  });
  it('null when nothing is on disk', () => {
    expect(buildReadCta({ ...base, series: series(), resume: null, files: [] })).toBeNull();
  });
});

describe('files and facts', () => {
  it('summarises format and size', () => {
    expect(fileSummary([file(1), file(2, { path: '/a/b.epub' })])).toEqual({
      format: 'CBZ / EPUB',
      size: '2.0 MiB',
    });
    expect(fileSummary([])).toEqual({ format: null, size: null });
  });
  it('facts are per content type', () => {
    const ks = (s: SeriesRow) => detailFacts(s, [], 0).map((f) => f.k);
    expect(ks(series())).toContain('AniList ID');
    expect(ks(series({ contentType: 'audiobook' }))).toEqual(
      expect.arrayContaining(['Runtime', 'Narrator', 'ASIN']),
    );
    expect(ks(series({ contentType: 'comic' }))).toEqual(
      expect.arrayContaining(['Issues', 'ComicVine ID']),
    );
    expect(detailFacts(series(), [], 0).find((f) => f.k === 'Added')!.v).toBe('Mar 11, 2024');
  });
  it('comic Issues fact counts ComicVine issues (stored as chapters)', () => {
    const facts = detailFacts(
      series({ contentType: 'comic', totalVolumes: null, totalChapters: 72 }),
      [],
      0,
    );
    expect(facts.find((f) => f.k === 'Issues')!.v).toBe('72');
  });
});

describe('collectionSummary', () => {
  it('puts this title first and reports its position', () => {
    const s = collectionSummary({
      id: 1,
      name: 'Dune Chronicles',
      totalBooks: null,
      seriesId: 7,
      books: [
        { seriesId: 6, position: 1, coverUrl: 'a' },
        { seriesId: 7, position: 2, coverUrl: 'b' },
        { seriesId: null, position: 3, coverUrl: null },
      ],
    });
    expect(s).toEqual({
      id: 1,
      name: 'Dune Chronicles',
      position: 2,
      total: 3,
      covers: ['b', 'a', null],
    });
  });
});
