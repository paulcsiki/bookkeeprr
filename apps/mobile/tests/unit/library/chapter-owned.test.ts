// Manga / comics grabbed chapter by chapter have chapter files but no volume
// file, so `downloaded` (volumes) is 0. They must not read as empty.
import type { SeriesChapter, SeriesDetail, SeriesSummary, Volume } from '@/api/schemas';
import { availabilityText, canRead, seriesDotState } from '@/features/library/cardStatus';
import { seriesAcquisition, seriesMetaLine } from '@/features/library/seriesMeta';
import { countLine } from '@/features/library/libraryModel';
import { pickReadTarget } from '@/features/library/SeriesActionsSheet';
import { pickReadChapter } from '@/features/library/volumeReader';
import { buildReadCta, chapterDownloadChoices } from '@/features/series/model';

const s = (over: Partial<SeriesSummary> = {}): SeriesSummary => ({
  id: 1,
  title: 'Chainsaw Man',
  contentType: 'manga',
  coverUrl: null,
  monitored: true,
  volumes: 12,
  downloaded: 0,
  downloadedChapters: 30,
  totalChapters: 120,
  groupId: null,
  groupPath: '',
  ...over,
});

const ch = (n: number, over: Partial<SeriesChapter> = {}): SeriesChapter => ({
  id: n,
  number: String(n),
  numberSort: n,
  title: `Chapter ${n}`,
  released: null,
  volumeNumber: null,
  present: true,
  downloading: false,
  loose: true,
  read: false,
  fileId: 500 + n,
  ...over,
});

const vol = (n: number, over: Partial<Volume> = {}): Volume => ({
  id: n,
  number: n,
  title: null,
  status: 'wanted',
  publishedAt: null,
  coverUrl: null,
  libraryFileId: null,
  read: 'unread',
  ...over,
});

describe('library card for a chapter-file series', () => {
  it('has something on disk and offers Read', () => {
    expect(canRead(s())).toBe(true);
    expect(availabilityText(s(), { short: true })).toBe('25% on disk');
    expect(availabilityText(s(), { short: false })).toBe('90 missing · 25%');
    expect(seriesDotState(s())).toBe('missing');
    expect(seriesAcquisition(s())).toBe('partial');
  });

  it('is complete once every known chapter is on disk', () => {
    expect(seriesDotState(s({ downloadedChapters: 120 }))).toBe('complete');
  });

  it('counts chapters in the count lines', () => {
    expect(countLine(s())).toBe('30 / 120 ch');
    expect(seriesMetaLine(s())).toMatch(/30 \/ 120 CH/);
  });

  it('still reads empty with no chapter files either', () => {
    expect(canRead(s({ downloadedChapters: 0 }))).toBe(false);
    expect(availabilityText(s({ downloadedChapters: 0 }), { short: true })).toBe('Not on disk');
  });

  it('ebooks and audiobooks ignore chapter counts', () => {
    const book = s({
      contentType: 'ebook',
      volumes: 1,
      downloadedChapters: 3,
      totalChapters: null,
    });
    expect(canRead(book)).toBe(false);
    expect(availabilityText(book, { short: true })).toBe('Not on disk');
    expect(canRead(s({ contentType: 'audio', downloadedChapters: 3 }))).toBe(false);
  });

  it('a series with volume files keeps counting volumes', () => {
    expect(availabilityText(s({ downloaded: 6 }), { short: true })).toBe('50% on disk');
  });
});

describe('reading a chapter-file series', () => {
  it('picks the first unread chapter after the furthest read one', () => {
    const chapters = [ch(3), ch(1, { read: true }), ch(2), ch(4, { present: false, fileId: null })];
    expect(pickReadChapter(chapters)?.id).toBe(2);
    expect(pickReadChapter([ch(1), ch(2, { read: true }), ch(3)])?.id).toBe(3);
    expect(pickReadChapter([ch(1, { read: true })])?.id).toBe(1);
    expect(pickReadChapter([ch(1, { present: false, fileId: null })])).toBeNull();
  });

  it('library Read opens a chapter when no volume is on disk', () => {
    expect(pickReadTarget('manga', [vol(1)], [ch(1, { read: true }), ch(2)])).toEqual({
      fileId: '502',
    });
    expect(pickReadTarget('manga', [vol(1)], [])).toBeNull();
  });

  it('a volume on disk still wins', () => {
    expect(
      pickReadTarget('manga', [vol(1, { status: 'imported', libraryFileId: 101 })], [ch(2)]),
    ).toEqual({ fileId: '101' });
  });

  it('mixed series: with every owned volume finished, Read opens the next unread chapter', () => {
    const vols = [
      vol(1, { status: 'imported', libraryFileId: 101, read: 'finished' }),
      vol(2, { status: 'imported', libraryFileId: 102, read: 'finished' }),
    ];
    const chapters = [ch(10, { read: true }), ch(11), ch(12)];
    expect(pickReadTarget('manga', vols, chapters)).toEqual({ fileId: '511' });
    const detail = {
      ...s({ downloaded: 2 }),
      description: null,
      author: null,
      startYear: null,
      hydrating: false,
      volumesList: vols,
    } as SeriesDetail;
    expect(buildReadCta(detail, false, [], chapters)).toMatchObject({
      detail: 'Ch. 11',
      params: { fileId: '511' },
    });
    // Everything read: Read again starts at Vol. 1.
    const allRead = [ch(10, { read: true })];
    expect(pickReadTarget('manga', vols, allRead)).toEqual({ fileId: '101' });
    expect(buildReadCta(detail, false, [], allRead)).toMatchObject({ params: { fileId: '101' } });
    // An unfinished volume still wins over chapters.
    const v2 = [vols[0]!, { ...vols[1]!, read: 'unread' as const }];
    expect(pickReadTarget('manga', v2, chapters)).toEqual({ fileId: '102' });
  });

  it('the Hero offers Read for the next chapter instead of Nothing on disk', () => {
    const detail = {
      ...s(),
      description: null,
      author: null,
      startYear: null,
      hydrating: false,
      volumesList: [vol(1)],
    } as SeriesDetail;
    expect(buildReadCta(detail, false, [], [ch(1, { read: true }), ch(2)])).toEqual({
      label: 'Read',
      detail: 'Ch. 2',
      pct: null,
      params: { fileId: '502', unit: 'chapter' },
    });
    expect(buildReadCta(detail, false, [], [])).toBeNull();
  });

  it('Download all offers the chapters on disk, one per file', () => {
    const chapters = [
      ch(1, { read: true }),
      ch(2),
      ch(3),
      ch(4, { fileId: 503 }), // bundled with chapter 3
      ch(5, { present: false, fileId: null }),
    ];
    const choices = chapterDownloadChoices(chapters);
    expect(choices.map((c) => [c.label, c.chapters.map((x) => x.id)])).toEqual([
      ['Next 3 unread', [2, 3]],
      ['Everything on disk', [1, 2, 3]],
    ]);
    expect(choices[1]!.hint).toBe('3 chapters');
  });
});
