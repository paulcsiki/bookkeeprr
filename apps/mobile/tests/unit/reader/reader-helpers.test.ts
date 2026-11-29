import { ReaderLocator, ReaderManifest, type ReaderBookmark } from '@/api/schemas';
import { navigableToc, currentTocIndex } from '@/features/reader/lib/toc';
import {
  matchesPages,
  matchesSpinePage,
  matchesNear,
  clockLabel,
  bookmarkWhen,
} from '@/features/reader/lib/bookmarks';
import { manifestAtPosition, epubSeed, epubLocator } from '@/features/reader/lib/loc';
import {
  spreadPairs,
  pairIndexOf,
  spreadSlotJustify,
  spreadOnScreen,
} from '@/features/reader/lib/comics-nav';

const base: ReaderManifest = {
  readableKey: 'page:file:1',
  contentType: 'ebook',
  reader: 'text',
  format: 'epub',
  title: 'Book',
  seriesId: 1,
  spine: [
    { idx: 0, href: 'a.xhtml' },
    { idx: 1, href: 'b.xhtml' },
    { idx: 2, href: 'c.xhtml' },
    { idx: 3, href: 'd.xhtml' },
  ],
  progress: {
    readableKey: 'page:file:1',
    position: 0.9,
    locator: null,
    finished: true,
    restartedFromFinish: true,
  },
};

function bm(p: Partial<ReaderBookmark>): ReaderBookmark {
  return {
    id: 1,
    readableKey: 'page:file:1',
    position: 0,
    locator: null,
    label: 'x',
    excerpt: null,
    note: null,
    deviceName: null,
    createdAt: '2026-11-21T10:00:00.000Z',
    ...p,
  };
}

describe('navigableToc (bug: mobile PDF had no contents)', () => {
  it('maps PDF entries to 0-based pages and keeps depth', () => {
    const toc = navigableToc({
      format: 'pdf',
      toc: [
        { label: 'Part 1', href: '', page: 1 },
        { label: 'Ch 1', href: '', page: 3, depth: 1 },
        { label: 'No target', href: '' },
      ],
    });
    expect(toc).toEqual([
      { label: 'Part 1', depth: 0, target: 0 },
      { label: 'Ch 1', depth: 1, target: 2 },
    ]);
  });

  it('maps EPUB entries to spine indices', () => {
    expect(
      navigableToc({
        format: 'epub',
        toc: [
          { label: 'A', href: 'a', spineIdx: 0 },
          { label: 'B', href: 'b', spineIdx: 2, depth: 2 },
        ],
      }),
    ).toEqual([
      { label: 'A', depth: 0, target: 0 },
      { label: 'B', depth: 2, target: 2 },
    ]);
  });

  it('the parsed manifest schema keeps page and depth (no longer stripped)', () => {
    const parsed = ReaderManifest.parse({
      ...base,
      format: 'pdf',
      toc: [{ label: 'Intro', href: '', page: 4, depth: 1 }],
    });
    expect(parsed.toc?.[0]).toEqual({ label: 'Intro', href: '', page: 4, depth: 1 });
  });

  it('currentTocIndex finds the last entry at or before the page', () => {
    const e = [{ target: 0 }, { target: 5 }, { target: 9 }];
    expect(currentTocIndex(e, 6)).toBe(1);
    expect(currentTocIndex(e, 9)).toBe(2);
    expect(currentTocIndex([{ target: 3 }], 1)).toBe(-1);
  });
});

describe('spread pairing (bug: gutter gap + wrong facing pages)', () => {
  it('puts the cover alone and pairs facing pages from page 1', () => {
    expect(spreadPairs(6, true)).toEqual([[0], [1, 2], [3, 4], [5]]);
    expect(spreadPairs(4, false)).toEqual([
      [0, 1],
      [2, 3],
    ]);
    expect(spreadPairs(0, true)).toEqual([]);
  });

  it('finds the pair holding a page, clamped', () => {
    const pairs = spreadPairs(6, true);
    expect(pairIndexOf(pairs, 2)).toBe(1);
    expect(pairIndexOf(pairs, 0)).toBe(0);
    expect(pairIndexOf(pairs, 99)).toBe(pairs.length - 1);
  });

  it('pages hug the gutter: left slot right-aligned, right slot left-aligned', () => {
    expect(spreadSlotJustify(0, 2)).toBe('flex-end');
    expect(spreadSlotJustify(1, 2)).toBe('flex-start');
    expect(spreadSlotJustify(0, 1)).toBe('center');
  });

  it('orders a pair on screen by reading direction', () => {
    expect(spreadOnScreen([1, 2], false)).toEqual([1, 2]);
    expect(spreadOnScreen([1, 2], true)).toEqual([2, 1]);
  });
});

describe('EPUB locator (web scroll mode writes scrollFrac / fractional pageInItem)', () => {
  it('parses a web scroll-mode locator without losing the EPUB branch', () => {
    const loc = ReaderLocator.parse({ spineIdx: 2, pageInItem: 1.6, scrollFrac: 0.4 });
    expect(loc).toMatchObject({ spineIdx: 2, pageInItem: 1.6 });
  });

  it('seeds an integer page and ignores scrollFrac', () => {
    expect(epubSeed({ spineIdx: 2, pageInItem: 1.6, scrollFrac: 0.4 }, 0.5, 4)).toEqual({
      spineIdx: 2,
      pageInItem: 1,
    });
  });

  it('clamps an out-of-range spine and falls back to position without a locator', () => {
    expect(epubSeed({ spineIdx: 9, pageInItem: -3 }, 0, 4)).toEqual({ spineIdx: 3, pageInItem: 0 });
    expect(epubSeed(null, 0.6, 4)).toEqual({ spineIdx: 2, pageInItem: 0 });
  });

  it('writes integers only', () => {
    expect(epubLocator(1.9, 2.5)).toEqual({ spineIdx: 1, pageInItem: 2 });
  });
});

describe('manifestAtPosition (bug: handoff Resume did not move the reader)', () => {
  it('seeds EPUB by spine and clears the finished flags', () => {
    const m = manifestAtPosition(base, 0.6);
    expect(m.progress).toMatchObject({
      position: 0.6,
      locator: { spineIdx: 2, pageInItem: 0 },
      finished: false,
      restartedFromFinish: false,
    });
  });

  it('seeds comics by page, foliate by fraction, audio by seconds', () => {
    expect(
      manifestAtPosition({ ...base, reader: 'comics', format: 'cbz', pageCount: 11 }, 0.5).progress
        .locator,
    ).toEqual({ page: 5 });
    expect(manifestAtPosition({ ...base, format: 'mobi' }, 0.25).progress.locator).toEqual({
      frac: 0.25,
    });
    expect(
      manifestAtPosition({ ...base, reader: 'audio', format: 'audio', totalSec: 100 }, 0.5).progress
        .locator,
    ).toEqual({ sec: 50 });
  });
});

describe('bookmark matchers', () => {
  it('matches pages, spine pages and positions', () => {
    expect(matchesPages([3, 4])(bm({ locator: { page: 4 } }))).toBe(true);
    expect(matchesPages([3])(bm({ locator: { page: 4 } }))).toBe(false);
    expect(matchesSpinePage(1, 2)(bm({ locator: { spineIdx: 1, pageInItem: 2.2 } }))).toBe(true);
    expect(matchesNear(0.5, 0.01)(bm({ position: 0.505 }))).toBe(true);
    expect(matchesNear(0.5, 0.001)(bm({ position: 0.505 }))).toBe(false);
  });

  it('formats clocks and relative days', () => {
    expect(clockLabel(65)).toBe('1:05');
    expect(clockLabel(3725)).toBe('1:02:05');
    const now = new Date('2026-11-21T12:00:00');
    expect(bookmarkWhen('2026-11-21T08:00:00', now)).toBe('Today');
    expect(bookmarkWhen('2026-11-20T08:00:00', now)).toBe('Yesterday');
  });
});
