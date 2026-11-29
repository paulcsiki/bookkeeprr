import { describe, expect, it } from 'vitest';
import { count, formatLibraryCounts, libraryContentCounts } from '../src/counts';

describe('count', () => {
  it.each([
    [0, 'folder', '0 folders'],
    [1, 'folder', '1 folder'],
    [2, 'folder', '2 folders'],
    [1, 'series', '1 series'],
    [3, 'series', '3 series'],
    [2, 'book series', '2 book series'],
    [1, 'VOLUME', '1 VOLUME'],
    [4, 'VOLUME', '4 VOLUMES'],
  ])('count(%d, %s) = %s', (n, noun, expected) => {
    expect(count(n, noun)).toBe(expected);
  });

  it('takes an explicit plural', () => {
    expect(count(2, 'match', 'matches')).toBe('2 matches');
  });
});

describe('libraryContentCounts', () => {
  const membership = new Map([
    [10, 1],
    [11, 1],
    [12, 2],
  ]);
  it('collapses book-series members into one entry per book series', () => {
    expect(libraryContentCounts([10, 11, 12, 13], (id) => membership.get(id))).toEqual({
      bookSeries: 2,
      series: 1,
    });
  });
  it('a group holding only a book series has no standalone series', () => {
    expect(libraryContentCounts([10], (id) => membership.get(id))).toEqual({
      bookSeries: 1,
      series: 0,
    });
  });
});

describe('formatLibraryCounts', () => {
  it('drops zero parts', () => {
    expect(formatLibraryCounts({ folders: 0, bookSeries: 1, series: 0 })).toBe('1 book series');
  });
  it('joins every non-zero part', () => {
    expect(formatLibraryCounts({ folders: 1, bookSeries: 2, series: 3 })).toBe(
      '1 folder · 2 book series · 3 series',
    );
  });
  it('never renders blank', () => {
    expect(formatLibraryCounts({ bookSeries: 0, series: 0 }, { upper: true })).toBe('0 SERIES');
  });
});
