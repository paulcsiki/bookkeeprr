import {
  apiSortFor,
  countLine,
  buildLibraryItems,
  facetCounts,
  healthBadge,
  itemKey,
  publicationDot,
  readVerb,
  seriesCountOf,
  sortRows,
  statsLine,
  statsParts,
  typeCounts,
  letterOf,
  phoneColumns,
  showsLetterIndex,
  sortTitle,
  FRESH_OPTIONS,
  READ_OPTIONS,
  SORT_OPTIONS,
} from '@/features/library/libraryModel';
import { applyLibraryFilters, type LibraryFacets } from '@/features/library/applyFilters';
import type { SeriesSummary } from '@/api/schemas';
import type { BookSeriesSummary } from '@/api/schemas/book-series';
import type { GroupNode } from '@/features/library/groups/lib';

function s(o: Partial<SeriesSummary> & { id: number; title: string }): SeriesSummary {
  return {
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 10,
    downloaded: 10,
    groupId: null,
    groupPath: '',
    ...o,
  } as SeriesSummary;
}

const g = (id: number, name: string, parentId: number | null = null): GroupNode => ({
  id,
  name,
  parentId,
  path: name,
  seriesCount: 0,
  subgroupCount: 0,
});

const rows = [
  s({ id: 1, title: 'Vinland', volumes: 27, downloaded: 12 }),
  s({ id: 2, title: 'Berserk', groupId: 10 }),
  s({ id: 3, title: 'Expanse 1', contentType: 'ebook', volumes: 1, downloaded: 1 }),
  s({ id: 4, title: 'Expanse 2', contentType: 'ebook', volumes: 1, downloaded: 0 }),
  s({ id: 5, title: 'Dune', contentType: 'audio', monitored: false }),
];
const book: BookSeriesSummary = {
  id: 9,
  name: 'The Expanse',
  contentType: 'ebook',
  coverUrl: null,
  totalBooks: 9,
  memberCount: 2,
  source: 'manual',
};
const memberMap = new Map([
  [3, 9],
  [4, 9],
]);

describe('buildLibraryItems', () => {
  it('browse: child groups first, a book series stands in for its members', () => {
    const items = buildLibraryItems({
      rows,
      groups: [g(10, 'Shonen'), g(11, 'Archive'), g(12, 'Nested', 10)],
      cwd: null,
      flat: false,
      sort: 'added_at:desc',
      memberMap,
      bookSeriesList: [book],
    });
    expect(items.map(itemKey)).toEqual(['g11', 'g10', 's1', 'b9', 's5']);
    const b = items.find((i) => i.kind === 'book');
    expect(b?.kind === 'book' && b.members.map((m) => m.id)).toEqual([3, 4]);
    expect(seriesCountOf(items)).toBe(4);
  });

  it('browse inside a group shows only its direct members and subgroups', () => {
    const items = buildLibraryItems({
      rows,
      groups: [g(10, 'Shonen'), g(12, 'Nested', 10)],
      cwd: 10,
      flat: false,
      sort: 'added_at:desc',
      memberMap,
      bookSeriesList: [book],
    });
    expect(items.map(itemKey)).toEqual(['g12', 's2']);
  });

  it('flat: no groups, members listed individually, sorted', () => {
    const items = buildLibraryItems({
      rows,
      groups: [g(10, 'Shonen')],
      cwd: null,
      flat: true,
      sort: 'title:desc',
      memberMap,
      bookSeriesList: [book],
    });
    expect(items.map(itemKey)).toEqual(['s1', 's4', 's3', 's5', 's2']);
  });

  it('media type sort groups by type then title', () => {
    expect(sortRows(rows, 'type').map((r) => r.id)).toEqual([2, 1, 3, 4, 5]);
  });

  it('least progress and most volumes sort client-side', () => {
    expect(sortRows(rows, 'progress:asc')[0]?.id).toBe(4);
    expect(sortRows(rows, 'volumes:desc')[0]?.id).toBe(1);
  });
});

it('apiSortFor maps client-only sorts to the server default', () => {
  expect(apiSortFor('title:asc')).toBe('title:asc');
  expect(apiSortFor('added_at:asc')).toBe('added_at:asc');
  expect(apiSortFor('title:desc')).toBe('added_at:desc');
  expect(apiSortFor('type')).toBe('added_at:desc');
});

it('facetCounts applies the other facets', () => {
  const counts = facetCounts(
    rows,
    { contentTypes: [], read: 'all', mon: 'unmonitored', health: 'all' },
    'read',
    READ_OPTIONS,
  );
  expect(counts.all).toBe(1);
});

it('typeCounts counts each content type', () => {
  expect(typeCounts(rows)).toEqual({ manga: 2, comic: 0, novel: 0, ebook: 2, audio: 1 });
});

describe('healthBadge', () => {
  it('live download wins', () => {
    expect(healthBadge(rows[0]!, 0.64)).toEqual({ tone: 'info', label: '64%', downloading: true });
  });
  it('partial shows owned / total, missing and complete', () => {
    expect(healthBadge(rows[0]!, null)).toEqual({ tone: 'warn', label: '12 / 27' });
    expect(healthBadge(rows[3]!, null)).toEqual({ tone: 'neutral', label: 'Missing' });
    expect(healthBadge(rows[1]!, null)).toBeNull();
  });
  it('server error health', () => {
    expect(healthBadge(s({ id: 7, title: 'x', health: 'error' }), null)?.label).toBe('Error');
  });
});

it('publicationDot maps status to a tone', () => {
  expect(publicationDot({ status: 'releasing' })).toEqual({ tone: 'ok', label: 'Ongoing' });
  expect(publicationDot({ status: 'hiatus' })?.tone).toBe('warn');
  expect(publicationDot({ status: 'finished' })).toBeNull();
  expect(publicationDot({ status: null })).toBeNull();
});

it('statsLine summarises the library', () => {
  expect(statsLine([], 0)).toBe('Nothing here yet');
  expect(statsLine(rows, 1)).toBe('5 series · 4 monitored · 1 group');
});

it('readVerb is content-type aware', () => {
  expect(readVerb('audio', 'reading')).toBe('Resume listening');
  expect(readVerb('audio', 'unread')).toBe('Listen');
  expect(readVerb('manga', 'reading')).toBe('Resume reading');
  expect(readVerb('comic', null)).toBe('Read');
});

it('countLine is short and content-type aware', () => {
  expect(countLine(rows[0]!)).toBe('12 / 27 vols');
  expect(
    countLine(s({ id: 8, title: 'x', contentType: 'comic', volumes: 58, downloaded: 57 })),
  ).toBe('57 / 58 issues');
  expect(
    countLine(
      s({
        id: 9,
        title: 'x',
        granularity: 'chapter',
        ownedThroughChapter: 120.5,
        totalChapters: null,
      }),
    ),
  ).toBe('120 ch');
  expect(
    countLine(
      s({ id: 10, title: 'x', contentType: 'ebook', primaryFormat: 'epub', sizeBytes: 2048 }),
    ),
  ).toBe('EPUB · 2.0 KiB');
  expect(countLine(s({ id: 11, title: 'x', contentType: 'audio', downloaded: 0 }))).toBe(
    'not on disk',
  );
});

describe('usability pass: sort, A-Z, arrivals, cover size', () => {
  const r = (id: number, title: string, extra: Partial<SeriesSummary> = {}): SeriesSummary => ({
    id,
    title,
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 1,
    downloaded: 1,
    groupId: null,
    groupPath: '',
    ...extra,
  });

  it('A-Z ignores a leading The / A / An', () => {
    const rows = [
      r(1, 'The Witcher'),
      r(2, 'An Unexpected Journey'),
      r(3, 'Berserk'),
      r(4, 'A Silent Voice'),
    ];
    expect(sortRows(rows, 'title:asc').map((x) => x.title)).toEqual([
      'Berserk',
      'A Silent Voice',
      'An Unexpected Journey',
      'The Witcher',
    ]);
    expect(sortRows(rows, 'title:desc')[0]!.title).toBe('The Witcher');
    expect(sortTitle('The Expanse')).toBe('Expanse');
    expect(sortTitle('Theory of Everything')).toBe('Theory of Everything');
    expect(letterOf('The Expanse')).toBe('E');
    expect(letterOf('86 Eighty-Six')).toBe('#');
  });

  it('files accented titles under their base letter, as the A-Z sort does', () => {
    expect(letterOf('Élan')).toBe('E');
    expect(letterOf('Ōkami')).toBe('O');
    expect(letterOf('the Über')).toBe('U');
    expect(letterOf('çava')).toBe('C');
  });

  it('Recently updated puts the newest landed file first, no files last', () => {
    const rows = [
      r(1, 'Old', { lastFileAt: '2026-10-01T00:00:00Z' }),
      r(2, 'None', { lastFileAt: null }),
      r(3, 'Fresh', { lastFileAt: '2026-11-21T00:00:00Z' }),
    ];
    expect(sortRows(rows, 'updated:desc').map((x) => x.id)).toEqual([3, 1, 2]);
    expect(SORT_OPTIONS.map((o) => o.label)).toContain('Recently updated');
  });

  it('Arrivals: New this week keeps only series with a release this week', () => {
    const rows = [r(1, 'A', { newestReleaseAt: '2026-11-21T00:00:00Z' }), r(2, 'B')];
    const f: LibraryFacets = { contentTypes: [], read: 'all', mon: 'all', health: 'all' };
    expect(applyLibraryFilters(rows, { ...f, fresh: 'new' }).map((x) => x.id)).toEqual([1]);
    expect(applyLibraryFilters(rows, { ...f, fresh: 'all' })).toHaveLength(2);
    expect(facetCounts(rows, { ...f, fresh: 'all' }, 'fresh', FRESH_OPTIONS)).toEqual({
      all: 2,
      new: 1,
    });
  });

  it('cover size maps to 4 / 3 / 2 phone columns', () => {
    expect([phoneColumns('s'), phoneColumns('m'), phoneColumns('l')]).toEqual([4, 3, 2]);
  });

  it('the letter index shows for title sorts with 8+ items', () => {
    expect(showsLetterIndex('title:asc', 8)).toBe(true);
    expect(showsLetterIndex('title:desc', 12)).toBe(true);
    expect(showsLetterIndex('title:asc', 7)).toBe(false);
    expect(showsLetterIndex('added_at:desc', 50)).toBe(false);
  });

  it('header stats parts', () => {
    expect(statsParts([], 0)).toBeNull();
    expect(statsParts([r(1, 'A'), r(2, 'B', { monitored: false })], 1)).toEqual({
      series: '2 series',
      monitored: '1 monitored',
      groups: '1 group',
      size: null,
    });
  });
});
