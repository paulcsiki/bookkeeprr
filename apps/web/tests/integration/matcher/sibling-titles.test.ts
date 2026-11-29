import { afterEach, beforeEach, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertSeries } from '@/server/db/series';
import { addMember, createBookSeries, replaceEntries } from '@/server/db/book-series';
import { siblingBookTitles } from '@/server/matcher/sibling-titles';
import { matchRelease } from '@/server/matcher';
import { getQualityProfile } from '@/server/db/quality-profiles';
import { getSeries } from '@/server/db/series';
import { parseReleaseTitle, refineForSeries } from '@/server/parser/release';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function book(title: string, anilistId: number): Promise<number> {
  return insertSeries({
    contentType: 'ebook',
    anilistId,
    status: 'finished',
    rootPath: `/media/books/${title}`,
    qualityProfileId: h.qpId,
    titleEnglish: title,
    author: 'Frank Herbert',
    totalVolumes: 1,
  });
}

it('lists the other books of the book series and rejects a release of a longer one', async () => {
  const dune = await book('Dune', 1);
  const messiah = await book('Dune Messiah', 2);
  await book('Unrelated', 3);
  const bs = await createBookSeries({ name: 'Dune', contentType: 'ebook', source: 'manual' });
  await addMember(bs.id, dune, { position: 1, linkSource: 'manual' });
  await addMember(bs.id, messiah, { position: 2, linkSource: 'manual' });
  await replaceEntries(bs.id, [{ position: 3, title: 'Children of Dune' }]);

  expect((await siblingBookTitles(dune)).sort()).toEqual(['Children of Dune', 'Dune Messiah']);

  const series = (await getSeries(dune))!;
  const profile = (await getQualityProfile(h.qpId))!;
  const raw = {
    guid: 'g',
    title: 'Dune: Messiah - Frank Herbert epub',
    link: 'magnet:?xt=urn:btih:x',
    sizeBytes: 1_000_000,
    seeders: 5,
    leechers: 0,
    pubDate: new Date(),
    infoHash: null,
    category: '',
  };
  const parsed = refineForSeries(parseReleaseTitle(raw.title), series);
  const r = matchRelease({
    parsed,
    series,
    profile,
    raw,
    siblingTitles: await siblingBookTitles(dune),
  });
  expect(r.matches).toBe(false);
});

it("does not treat the book's own provider entry as a sibling", async () => {
  const phm = await book('Project Hail Mary', 10);
  const bs = await createBookSeries({ name: 'Andy Weir', contentType: 'ebook', source: 'manual' });
  await addMember(bs.id, phm, { position: 1, linkSource: 'manual' });
  await replaceEntries(bs.id, [
    { position: 1, title: 'Project Hail Mary: A Novel' },
    { position: 2, title: 'Artemis' },
  ]);
  expect(await siblingBookTitles(phm)).toEqual(['Artemis']);
});
