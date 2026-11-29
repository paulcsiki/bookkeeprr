import { joinChoice } from '@/features/search/DiscoverScope';

const STORMLIGHT = { id: 3, name: 'Stormlight', contentType: 'ebook' as const };

it('a quick add joins the collection only for its kind of book', () => {
  expect(joinChoice({ contentType: 'ebook' }, STORMLIGHT)).toEqual({
    options: { bookSeriesId: 3 },
  });
  expect(joinChoice({ contentType: 'audio' }, STORMLIGHT)).toEqual({});
  expect(joinChoice({ contentType: 'manga' }, STORMLIGHT)).toEqual({});
  expect(joinChoice({ contentType: 'ebook' }, undefined)).toEqual({});
});
