import { describe, it, expect } from 'vitest';
import type { ReaderBookmark } from '@bookkeeprr/types';
import {
  clockLabel,
  matchesNear,
  matchesPages,
  matchesSpinePage,
} from '@/components/reader/lib/bookmarks';

function bm(position: number, locator: ReaderBookmark['locator']): ReaderBookmark {
  return {
    id: 1,
    readableKey: 'page:file:1',
    position,
    locator,
    label: 'x',
    excerpt: null,
    note: null,
    deviceName: null,
    createdAt: new Date().toISOString(),
  };
}

describe('bookmark matchers', () => {
  it('matches any page of a visible spread', () => {
    const m = matchesPages([4, 5]);
    expect(m(bm(0.3, { page: 5 }))).toBe(true);
    expect(m(bm(0.3, { page: 6 }))).toBe(false);
    expect(m(bm(0.3, null))).toBe(false);
    expect(m(bm(0.3, { sec: 5 }))).toBe(false);
  });

  it('matches an EPUB spine item + page', () => {
    const m = matchesSpinePage(2, 3);
    expect(m(bm(0.5, { spineIdx: 2, pageInItem: 3 }))).toBe(true);
    expect(m(bm(0.5, { spineIdx: 2, pageInItem: 4 }))).toBe(false);
    expect(m(bm(0.5, { spineIdx: 1, pageInItem: 3 }))).toBe(false);
  });

  it('matches by position tolerance', () => {
    const m = matchesNear(0.5, 0.002);
    expect(m(bm(0.501, { frac: 0.501 }))).toBe(true);
    expect(m(bm(0.51, { frac: 0.51 }))).toBe(false);
  });

  it('formats clock labels', () => {
    expect(clockLabel(65)).toBe('1:05');
    expect(clockLabel(3725)).toBe('1:02:05');
  });
});
