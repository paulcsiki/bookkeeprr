import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { getDb } from '@/server/db/client';
import { series } from '@/server/db/schema';
import { getSeries, insertSeries } from '@/server/db/series';
import * as dal from '@/server/db/book-series';
import {
  applyBookSeriesMatch,
  assignPosition,
  convertToBookSeries,
} from '@/server/db/book-series-convert';
import type { BookSeriesCandidate } from '@bookkeeprr/types';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  h.cleanup();
});

// insertSeries's SeriesCreate input type does not include googleBooksVolumeId
// (only SeriesUpdate does - see apps/web/src/server/db/series.ts). The column
// exists on the `series` table, so seed it via a direct update after insert
// per the task brief's fallback instruction.
async function makeEbook(title: string, extra: Record<string, unknown> = {}): Promise<number> {
  const id = await insertSeries({
    contentType: 'ebook',
    status: 'finished',
    rootPath: `/t/${title}`,
    qualityProfileId: h.qpId,
    titleEnglish: title,
  });
  if (Object.keys(extra).length > 0) {
    await getDb().update(series).set(extra).where(eq(series.id, id));
  }
  return id;
}

function candidate(overrides: Partial<BookSeriesCandidate> = {}): BookSeriesCandidate {
  return {
    source: 'googlebooks',
    contentType: 'ebook',
    externalId: 'gb-mist',
    name: 'Mistborn',
    coverUrl: 'http://c/s.jpg',
    description: 'An epic.',
    totalBooks: 3,
    entries: [
      { position: 1, title: 'The Final Empire', externalRef: 'gb-1', coverUrl: 'http://c/1.jpg' },
      { position: 2, title: 'The Well of Ascension', externalRef: 'gb-2', coverUrl: null },
      { position: 3, title: 'The Hero of Ages', externalRef: 'gb-3', coverUrl: null },
    ],
    matchedSeriesIds: [],
    ...overrides,
  };
}

describe('assignPosition', () => {
  it('matches by externalRef against the series ids first', async () => {
    const id = await makeEbook('Whatever', { googleBooksVolumeId: 'gb-2' });
    const s = (await getSeries(id))!;
    expect(assignPosition(s, candidate().entries)).toBe(2);
  });

  it('falls back to normalized title match, then null', async () => {
    const idByTitle = await makeEbook('The Hero of Ages');
    const sByTitle = (await getSeries(idByTitle))!;
    expect(assignPosition(sByTitle, candidate().entries)).toBe(3);

    const idNone = await makeEbook('Unrelated Book');
    const sNone = (await getSeries(idNone))!;
    expect(assignPosition(sNone, candidate().entries)).toBeNull();
  });
});

describe('convertToBookSeries', () => {
  it('creates a collection from a candidate: metadata, manual members, positions, entries', async () => {
    const s1 = await makeEbook('The Final Empire', { googleBooksVolumeId: 'gb-1' });
    const s2 = await makeEbook('The Well of Ascension');

    const result = await convertToBookSeries({ seriesIds: [s1, s2], candidate: candidate() });

    expect(result.merged).toBe(false);
    expect(result.moved).toEqual([]);
    const detail = (await dal.getBookSeries(result.bookSeriesId))!;
    expect(detail.bookSeries.name).toBe('Mistborn');
    expect(detail.bookSeries.source).toBe('googlebooks');
    expect(detail.bookSeries.externalId).toBe('gb-mist');
    expect(detail.bookSeries.coverUrl).toBe('http://c/s.jpg');
    expect(detail.bookSeries.description).toBe('An epic.');
    expect(detail.bookSeries.totalBooks).toBe(3);
    expect(detail.members).toHaveLength(2);
    expect(detail.members.every((m) => m.member.linkSource === 'manual')).toBe(true);
    expect(detail.members.map((m) => m.member.position)).toEqual([1, 2]);
    expect(detail.entries).toHaveLength(3);
  });

  it('merges into an existing collection with the same externalId and overwrites its metadata', async () => {
    const existing = await dal.createBookSeries({
      name: 'Old Name',
      contentType: 'ebook',
      source: 'manual',
      externalId: 'gb-mist',
    });
    const s1 = await makeEbook('The Final Empire');

    const result = await convertToBookSeries({ seriesIds: [s1], candidate: candidate() });

    expect(result.bookSeriesId).toBe(existing.id);
    expect(result.merged).toBe(true);
    const detail = (await dal.getBookSeries(existing.id))!;
    expect(detail.bookSeries.name).toBe('Mistborn');
    expect(detail.members).toHaveLength(1);
  });

  it('moves titles out of another collection and reports the move', async () => {
    const old = await dal.createBookSeries({
      name: 'Wrong Saga',
      contentType: 'ebook',
      source: 'manual',
    });
    const s1 = await makeEbook('The Final Empire');
    await dal.addMember(old.id, s1, { position: 7, linkSource: 'manual' });

    const result = await convertToBookSeries({ seriesIds: [s1], candidate: candidate() });

    expect(result.moved).toEqual([{ seriesId: s1, fromBookSeriesId: old.id }]);
    const oldDetail = (await dal.getBookSeries(old.id))!;
    expect(oldDetail.members).toHaveLength(0);
    // The emptied collection is left in place, not auto-deleted.
    expect(oldDetail.bookSeries.name).toBe('Wrong Saga');
  });

  it('manualName creates a blank manual collection', async () => {
    const s1 = await makeEbook('Lonely Book');
    const result = await convertToBookSeries({ seriesIds: [s1], manualName: 'My Shelf' });
    const detail = (await dal.getBookSeries(result.bookSeriesId))!;
    expect(detail.bookSeries.source).toBe('manual');
    expect(detail.bookSeries.externalId).toBeNull();
    expect(detail.entries).toHaveLength(0);
    expect(detail.members).toHaveLength(1);
  });

  it('is idempotent: re-converting into the same collection is a no-op merge', async () => {
    const s1 = await makeEbook('The Final Empire');
    const first = await convertToBookSeries({ seriesIds: [s1], candidate: candidate() });
    const second = await convertToBookSeries({ seriesIds: [s1], candidate: candidate() });
    expect(second.bookSeriesId).toBe(first.bookSeriesId);
    expect(second.merged).toBe(true);
    expect(second.moved).toEqual([]);
    const detail = (await dal.getBookSeries(first.bookSeriesId))!;
    expect(detail.members).toHaveLength(1);
  });

  it('rejects mixed content types, unknown ids, and candidate mismatch', async () => {
    const ebook = await makeEbook('A');
    const audio = await insertSeries({
      contentType: 'audiobook',
      status: 'finished',
      rootPath: '/t/audio',
      qualityProfileId: h.qpId,
      titleEnglish: 'B',
    });

    await expect(
      convertToBookSeries({ seriesIds: [ebook, audio], candidate: candidate() }),
    ).rejects.toThrow(/content type mismatch/);
    await expect(
      convertToBookSeries({ seriesIds: [999999], candidate: candidate() }),
    ).rejects.toThrow(/does not exist/);
    await expect(
      convertToBookSeries({
        seriesIds: [audio],
        candidate: candidate({ contentType: 'ebook' }),
      }),
    ).rejects.toThrow(/content type mismatch/);
  });

  it('serializes concurrent converts of the same candidate into one collection', async () => {
    const s1 = await makeEbook('The Final Empire');
    const s2 = await makeEbook('The Well of Ascension');

    const [r1, r2] = await Promise.all([
      convertToBookSeries({ seriesIds: [s1], candidate: candidate() }),
      convertToBookSeries({ seriesIds: [s2], candidate: candidate() }),
    ]);

    // Both calls must land in the same collection - the mutex serializes the
    // transactions, and the fix re-checks the merge target inside the lock,
    // so the second transaction sees the first's insert instead of racing it.
    expect(r1.bookSeriesId).toBe(r2.bookSeriesId);
    expect([r1.merged, r2.merged].sort()).toEqual([false, true]);

    const all = await dal.listBookSeries({ contentType: 'ebook' });
    const matching = all.filter((row) => row.externalId === 'gb-mist');
    expect(matching).toHaveLength(1);

    const detail = (await dal.getBookSeries(r1.bookSeriesId))!;
    expect(detail.members.map((m) => m.series.id).sort()).toEqual([s1, s2].sort());
  });

  it('rejects non-ebook/audiobook selections', async () => {
    const manga = await insertSeries({
      contentType: 'manga',
      status: 'finished',
      rootPath: '/t/manga',
      qualityProfileId: h.qpId,
      titleEnglish: 'Some Manga',
    });
    await expect(convertToBookSeries({ seriesIds: [manga], manualName: 'Nope' })).rejects.toThrow(
      /content type mismatch/,
    );
  });
});

describe('applyBookSeriesMatch', () => {
  it('overwrites metadata, replaces entries, and back-fills only null member positions', async () => {
    const bs = await dal.createBookSeries({
      name: 'Blank',
      contentType: 'ebook',
      source: 'manual',
    });
    const sManual = await makeEbook('The Final Empire');
    const sAuto = await makeEbook('The Well of Ascension');
    await dal.addMember(bs.id, sManual, { position: 9, linkSource: 'manual' });
    await dal.addMember(bs.id, sAuto, { position: null, linkSource: 'auto' });

    await applyBookSeriesMatch(bs.id, candidate());

    const detail = (await dal.getBookSeries(bs.id))!;
    expect(detail.bookSeries.name).toBe('Mistborn');
    expect(detail.bookSeries.source).toBe('googlebooks');
    expect(detail.bookSeries.externalId).toBe('gb-mist');
    expect(detail.bookSeries.coverUrl).toBe('http://c/s.jpg');
    expect(detail.bookSeries.description).toBe('An epic.');
    expect(detail.entries).toHaveLength(3);
    const byId = new Map(detail.members.map((m) => [m.series.id, m.member]));
    expect(byId.get(sManual)!.position).toBe(9); // manually-set position untouched
    expect(byId.get(sAuto)!.position).toBe(2); // null position back-filled by title
  });

  it('404-shape error for a missing collection, 422-shape for content mismatch', async () => {
    await expect(applyBookSeriesMatch(999999, candidate())).rejects.toThrow(/does not exist/);
    const bs = await dal.createBookSeries({
      name: 'Audio',
      contentType: 'audiobook',
      source: 'manual',
    });
    await expect(applyBookSeriesMatch(bs.id, candidate({ contentType: 'ebook' }))).rejects.toThrow(
      /content type mismatch/,
    );
  });
});
