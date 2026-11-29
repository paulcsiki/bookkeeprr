import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  actionsFor,
  DISCOVER_SECTION_TITLE,
  PAGES,
  buildSections,
  collectionItem,
  continueItems,
  cycleFilter,
  groupItem,
  libraryHitCount,
  loadRecent,
  matchesStatic,
  ownedLabel,
  pagesFor,
  pushRecent,
  readerHref,
  seriesItem,
  splitHighlight,
  type SeriesHit,
  type SearchResponse,
} from '@/components/search/palette-model';

const SOLO: SeriesHit = {
  id: 1,
  title: 'Solo Leveling',
  contentType: 'manga',
  coverUrl: null,
  author: 'Chugong',
  matchedField: 'title',
  matchedText: 'Solo Leveling',
  owned: 18,
  total: 18,
  groupId: null,
  groupName: null,
  progressPercent: 34,
  resume: { readableKey: 'page:file:42', position: 0.34 },
};

function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  };
}

describe('palette model', () => {
  it('cycles filters forwards and backwards, wrapping', () => {
    expect(cycleFilter('all')).toBe('series');
    expect(cycleFilter('page')).toBe('all');
    expect(cycleFilter('all', true)).toBe('page');
  });

  it('includes settings pages, Suwayomi links and the three actions', () => {
    const hrefs = PAGES.map((p) => p.href);
    expect(hrefs).toContain('/settings/indexers');
    expect(hrefs).toContain('/settings/naming');
    expect(hrefs).toContain('/settings/suwayomi/links');
    expect(hrefs).not.toContain('/settings/cloud');
    expect(ACTIONS.map((a) => a.href)).toEqual([
      '/discover',
      '/library/import',
      '/library?action=rename-all',
    ]);
    expect(
      matchesStatic(
        PAGES.find((p) => p.href === '/settings/indexers')!,
        'INDEX',
      ),
    ).toBe(true);
    expect(matchesStatic(ACTIONS[2]!, 'organize')).toBe(true);
  });

  it('keeps the admin-only scan and rename-all actions from other users', () => {
    expect(actionsFor(false).map((a) => a.href)).toEqual(['/discover']);
    expect(actionsFor(true).map((a) => a.href)).toEqual(ACTIONS.map((a) => a.href));
    const hrefs = (isAdmin: boolean, query: string): string[] =>
      buildSections({ query, filter: 'all', data: undefined, continueEntries: [], isAdmin })
        .flatMap((s) => s.items)
        .map((i) => i.href);
    expect(hrefs(false, '')).not.toContain('/library/import');
    expect(hrefs(false, '')).not.toContain('/library?action=rename-all');
    expect(hrefs(false, 'rename')).not.toContain('/library?action=rename-all');
    expect(hrefs(false, 'scan')).not.toContain('/library/import');
    expect(hrefs(true, '')).toContain('/library/import');
    expect(hrefs(true, 'rename')).toContain('/library?action=rename-all');
  });

  it('lists each settings page once (no duplicate Suwayomi links row)', () => {
    const ids = PAGES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(PAGES.filter((p) => p.href === '/settings/suwayomi/links')).toHaveLength(1);
  });

  it('keeps admin-only settings pages from other users', () => {
    const user = pagesFor(false).map((p) => p.href);
    expect(user).not.toContain('/settings/suwayomi/links');
    expect(user).not.toContain('/settings/users');
    expect(user).not.toContain('/settings/storage');
    expect(user).toContain('/settings/naming');
    expect(pagesFor(true).map((p) => p.href)).toContain('/settings/users');

    const userHits = buildSections({
      query: 'users',
      filter: 'page',
      data: undefined,
      continueEntries: [],
      isAdmin: false,
    });
    expect(userHits.flatMap((s) => s.items).some((i) => i.href === '/settings/users')).toBe(false);
    const adminHits = buildSections({
      query: 'users',
      filter: 'page',
      data: undefined,
      continueEntries: [],
      isAdmin: true,
    });
    expect(adminHits.flatMap((s) => s.items).some((i) => i.href === '/settings/users')).toBe(true);
  });

  it('maps an in-progress series to the reader with Continue', () => {
    const item = seriesItem(SOLO);
    expect(item.href).toBe('/read/f/42');
    expect(item.hint).toBe('Continue');
    expect(item.pct).toBe(34);
    expect(item.sub).toBe('Chugong · 18 / 18 vols · Library root · 34% read');
  });

  it('uses Resume for audiobooks and opens the series when nothing is mid-read', () => {
    expect(
      seriesItem({
        ...SOLO,
        contentType: 'audiobook',
        resume: { readableKey: 'audio:vol:7', position: 0.5 },
      }),
    ).toMatchObject({ href: '/read/v/7', hint: 'Resume' });
    expect(seriesItem({ ...SOLO, resume: null, progressPercent: null })).toMatchObject({
      href: '/library/1',
      hint: 'Open',
    });
  });

  it('says how an alternate-title or author match matched', () => {
    expect(
      seriesItem({ ...SOLO, matchedField: 'altTitle', matchedText: 'Na Honjaman Level Up' }).sub,
    ).toContain('also known as Na Honjaman Level Up');
    const byAuthor = seriesItem({ ...SOLO, matchedField: 'author', matchedText: 'Chugong' });
    expect(byAuthor.sub).toContain('by Chugong');
    expect(byAuthor.sub!.startsWith('Chugong')).toBe(false);
  });

  it('labels ownership per content type', () => {
    expect(ownedLabel('manga', 3, 10)).toBe('3 / 10 vols');
    expect(ownedLabel('comic', 5, 0)).toBe('5 issues');
    expect(ownedLabel('ebook', 1, 1)).toBe('In library');
    expect(ownedLabel('audiobook', 0, 1)).toBe('Missing');
  });

  it('maps collections and groups to their pages', () => {
    expect(
      collectionItem({
        id: 3,
        name: 'The Old Kingdom',
        contentType: 'audiobook',
        coverUrl: null,
        author: 'Garth Nix',
        matchedField: 'title',
        matchedText: 'The Old Kingdom',
        memberCount: 4,
        totalBooks: 6,
      }),
    ).toMatchObject({ href: '/library/series/3', sub: 'Garth Nix · Collection · 4 / 6 books' });
    expect(
      groupItem({ id: 2, name: 'Book club', path: 'Book club', seriesCount: 4, subgroupCount: 0 }),
    ).toMatchObject({ href: '/library?group=2', sub: 'Group · 4 series' });
  });

  it('builds the empty-query sections', () => {
    const sections = buildSections({
      query: '  ',
      filter: 'all',
      data: undefined,
      continueEntries: [
        {
          readableKey: 'page:file:9',
          seriesId: 2,
          contentType: 'manga',
          position: 0.5,
          finished: false,
          title: 'Vinland Saga',
          coverUrl: null,
        },
        {
          readableKey: 'page:file:10',
          seriesId: 3,
          contentType: 'manga',
          position: 1,
          finished: true,
          title: 'Done',
          coverUrl: null,
        },
      ],
    });
    expect(sections.map((s) => s.title)).toEqual(['Continue', 'Jump to', 'Actions']);
    expect(sections[0]!.items.map((i) => i.title)).toEqual(['Vinland Saga']);
  });

  it('builds query sections honoring the filter, always ending with Discover', () => {
    const data: SearchResponse = { query: 'solo', series: [SOLO], collections: [], groups: [] };
    const all = buildSections({ query: 'solo', filter: 'all', data, continueEntries: [] });
    expect(all.map((s) => s.title)).toEqual(['In your library', DISCOVER_SECTION_TITLE]);
    expect(libraryHitCount(all)).toBe(1);
    expect(all.at(-1)!.items[0]).toMatchObject({ href: '/discover?q=solo', kind: 'discover' });

    const pages = buildSections({ query: 'naming', filter: 'page', data, continueEntries: [] });
    expect(pages[0]!.title).toBe('Pages & actions');
    expect(pages[0]!.items.some((i) => i.href === '/settings/naming')).toBe(true);
    expect(pages.some((s) => s.title === 'In your library')).toBe(false);

    const none = buildSections({
      query: 'zzz',
      filter: 'all',
      data: { query: 'zzz', series: [], collections: [], groups: [] },
      continueEntries: [],
    });
    expect(libraryHitCount(none)).toBe(0);
    expect(none.map((s) => s.title)).toEqual([DISCOVER_SECTION_TITLE]);
  });

  it('splits highlight around the first case-insensitive match', () => {
    expect(splitHighlight('Solo Leveling', 'LEV')).toEqual({
      before: 'Solo ',
      match: 'Lev',
      after: 'eling',
    });
    expect(splitHighlight('Saga', 'x')).toBeNull();
  });

  it('maps readable keys to reader routes', () => {
    expect(readerHref('page:file:5')).toBe('/read/f/5');
    expect(readerHref('audio:vol:6')).toBe('/read/v/6');
    expect(readerHref('bogus')).toBeNull();
  });

  it('keeps continue items in progress only, at most four', () => {
    const entries = Array.from({ length: 6 }, (_, i) => ({
      readableKey: `page:file:${i}`,
      seriesId: i,
      contentType: 'manga',
      position: 0.2,
      finished: false,
      title: `T${i}`,
      coverUrl: null,
    }));
    expect(continueItems(entries)).toHaveLength(4);
  });

  it('records recent searches most recent first, de-duplicated, capped at five', () => {
    const s = memStorage();
    for (const q of ['solo', 'dune', 'SOLO', 'a', 'b', 'c', 'd']) pushRecent(s, q);
    expect(loadRecent(s)).toEqual(['d', 'c', 'b', 'a', 'SOLO']);
    expect(pushRecent(s, '  ')).toEqual(['d', 'c', 'b', 'a', 'SOLO']);
    s.setItem('bookkeeprr.search.recent', 'not json');
    expect(loadRecent(s)).toEqual([]);
    expect(loadRecent(null)).toEqual([]);
  });
});
