/**
 * buildAddBody carries every provider id a Discover result has, per content
 * type and id shape (mirrors web `quick-add.test.ts`), and picks the quick-add
 * monitoring by content type and status.
 */
import { AddBodyError, buildAddBody, quickAddMonitoring, type AddBodyInput } from '@/api/add-body';

const r = (over: Partial<AddBodyInput> & Pick<AddBodyInput, 'contentType' | 'sourceId'>) => ({
  title: 'T',
  coverUrl: null,
  ...over,
});

describe('manga ids', () => {
  it.each<[string, AddBodyInput, Record<string, unknown>]>([
    ['AniList only', r({ contentType: 'manga', sourceId: '30002' }), { anilistId: 30002 }],
    ['MAL only', r({ contentType: 'manga', sourceId: 'mal:200' }), { malId: 200 }],
    [
      'MangaDex only',
      r({ contentType: 'manga', sourceId: 'mdex:6b1e-uuid' }),
      { mangadexId: '6b1e-uuid' },
    ],
    [
      'MangaDex hit cross-linked to AniList',
      r({ contentType: 'manga', sourceId: 'mdex:6b1e-uuid', sources: { anilist: 30002 } }),
      { anilistId: 30002, mangadexId: '6b1e-uuid' },
    ],
    [
      'AniList cross-linked to MAL and MangaDex',
      r({
        contentType: 'manga',
        sourceId: '30002',
        malId: 2,
        sources: { anilist: 30002, mal: 2, mangadex: 'abc' },
      }),
      { anilistId: 30002, malId: 2, mangadexId: 'abc' },
    ],
    [
      'MAL id only in sources',
      r({ contentType: 'manga', sourceId: '30002', sources: { mal: 9 } }),
      { anilistId: 30002, malId: 9 },
    ],
  ])('%s', (_name, input, ids) => {
    const body = buildAddBody(input, 1);
    expect(body).toMatchObject(ids);
    for (const k of ['anilistId', 'malId', 'mangadexId']) {
      if (!(k in ids)) expect(body).not.toHaveProperty(k);
    }
  });

  it("sends the result's status, defaulting to releasing", () => {
    expect(
      buildAddBody(r({ contentType: 'manga', sourceId: '1', status: 'finished' }), 1),
    ).toMatchObject({ status: 'finished', monitoring: 'auto' });
    expect(buildAddBody(r({ contentType: 'manga', sourceId: '1' }), 1)).toMatchObject({
      status: 'releasing',
      monitoring: 'auto',
    });
  });
});

describe('light novel NovelUpdates slug', () => {
  it('keeps the slug of a NovelUpdates hit merged into an AniList result', () => {
    const body = buildAddBody(
      r({
        contentType: 'novel',
        sourceId: '1234',
        sources: { anilist: 1234, novelupdates: 'mushoku' },
      }),
      1,
    );
    expect(body).toMatchObject({ anilistId: 1234, novelUpdatesSlug: 'mushoku' });
  });

  it('a NovelUpdates-only result is added by its slug', () => {
    const body = buildAddBody(r({ contentType: 'novel', sourceId: 'nu:abc' }), 1);
    expect(body).toMatchObject({ novelUpdatesSlug: 'abc' });
    expect(body).not.toHaveProperty('anilistId');
  });

  it('a slug from Add options wins, and a cleared one is not sent', () => {
    const merged = r({ contentType: 'novel', sourceId: '7', sources: { novelupdates: 'x' } });
    expect(buildAddBody(merged, 1, null, { novelUpdatesSlug: 'y' })).toMatchObject({
      novelUpdatesSlug: 'y',
    });
    expect(buildAddBody(merged, 1, null, { novelUpdatesSlug: '' })).not.toHaveProperty(
      'novelUpdatesSlug',
    );
  });
});

describe('other types read cross-linked ids', () => {
  it('audiobook from Apple Books with an Audible link adds by ASIN', () => {
    expect(
      buildAddBody(
        r({ contentType: 'audio', sourceId: 'itunes:9', sources: { audnex: 'B0X' } }),
        1,
      ),
    ).toMatchObject({ asin: 'B0X' });
    expect(buildAddBody(r({ contentType: 'audio', sourceId: 'itunes:9' }), 1)).not.toHaveProperty(
      'asin',
    );
  });
});

describe('quick add monitoring', () => {
  // The server resolves `auto` from the status and volume count it knows;
  // quickAddMonitoring is only the toast's estimate when the reply is `{ id }`.
  it.each([
    ['ebook', null, 'all'],
    ['audio', null, 'all'],
    ['manga', 'finished', 'all'],
    ['comic', 'cancelled', 'all'],
    ['manga', 'releasing', 'future'],
    ['novel', null, 'future'],
  ] as const)('%s / %s -> %s', (contentType, status, mode) => {
    expect(quickAddMonitoring({ contentType, status })).toBe(mode);
    expect(buildAddBody(r({ contentType, sourceId: '5', status }), 1)).toMatchObject({
      monitoring: 'auto',
    });
  });

  it('an explicit choice stays explicit', () => {
    for (const m of ['all', 'missing', 'future', 'none'] as const) {
      expect(
        buildAddBody(r({ contentType: 'manga', sourceId: '5' }), 1, null, { monitoring: m }),
      ).toMatchObject({ monitoring: m });
    }
  });
});

// MD3-2: books carry the description (web sends it); light novels the author.
describe('description and author (MD3-2)', () => {
  it.each(['ebook', 'audio'] as const)('%s sends the description', (contentType) => {
    const body = buildAddBody(
      r({ contentType, sourceId: 'OL1W', description: 'A book.', author: 'A' }),
      1,
    );
    expect(body).toMatchObject({ description: 'A book.', author: 'A' });
  });

  it('a light novel sends the author', () => {
    expect(
      buildAddBody(r({ contentType: 'novel', sourceId: 'nu:slug', author: 'Writer' }), 1),
    ).toMatchObject({ author: 'Writer' });
  });

  it('omits an empty description', () => {
    expect(buildAddBody(r({ contentType: 'ebook', sourceId: 'OL1W' }), 1)).not.toHaveProperty(
      'description',
    );
  });
});

// MD3-3: a comic without a numeric ComicVine id is never sent as `null`.
describe('comic without a ComicVine id (MD3-3)', () => {
  it('throws a plain AddBodyError instead of sending comicvineId: null', () => {
    expect(() => buildAddBody(r({ contentType: 'comic', sourceId: 'cv:abc' }), 1)).toThrow(
      AddBodyError,
    );
    expect(() => buildAddBody(r({ contentType: 'comic', sourceId: 'cv:abc' }), 1)).toThrow(
      "This result can't be added as a comic",
    );
  });

  it('still takes the numeric id or the cross-linked one', () => {
    expect(buildAddBody(r({ contentType: 'comic', sourceId: '4050' }), 1)).toMatchObject({
      comicvineId: 4050,
    });
    expect(
      buildAddBody(r({ contentType: 'comic', sourceId: 'x', sources: { comicvine: 7 } }), 1),
    ).toMatchObject({ comicvineId: 7 });
  });
});
