import { describe, expect, it } from 'vitest';
import { compareTracks, trackNumber } from '@/server/reader/track-order';

describe('trackNumber', () => {
  it.each([
    ['/a/01.mp3', 1],
    ['/a/Track 02.mp3', 2],
    ['/a/Title - 03.mp3', 3],
    ['/a/12 - Chapter.mp3', 12],
    ['/a/Title (1).mp3', null],
    ['/a/Title.mp3', null],
  ])('%s -> %s', (path, want) => {
    expect(trackNumber(path)).toBe(want);
  });
});

describe('compareTracks', () => {
  it('orders by track number, not by the unsuffixed name coming first', () => {
    const paths = ['/b/Title - 10.mp3', '/b/Title - 02.mp3', '/b/Title - 01.mp3'];
    expect([...paths].sort((a, b) => compareTracks({ path: a }, { path: b }))).toEqual([
      '/b/Title - 01.mp3',
      '/b/Title - 02.mp3',
      '/b/Title - 10.mp3',
    ]);
  });
  it('keeps directories (discs) together before track numbers', () => {
    const paths = ['/b/Disc 2/01.mp3', '/b/Disc 1/02.mp3', '/b/Disc 1/01.mp3'];
    expect([...paths].sort((a, b) => compareTracks({ path: a }, { path: b }))).toEqual([
      '/b/Disc 1/01.mp3',
      '/b/Disc 1/02.mp3',
      '/b/Disc 2/01.mp3',
    ]);
  });
  it('falls back to natural path order when a number is missing', () => {
    const paths = ['/b/Title (1).mp3', '/b/Title.mp3'];
    expect([...paths].sort((a, b) => compareTracks({ path: a }, { path: b }))).toEqual([
      '/b/Title (1).mp3',
      '/b/Title.mp3',
    ]);
  });
  it('plays an unnumbered name before numbered siblings', () => {
    const paths = ['/b/Title - 02.mp3', '/b/Title.mp3'];
    expect([...paths].sort((a, b) => compareTracks({ path: a }, { path: b }))).toEqual([
      '/b/Title.mp3',
      '/b/Title - 02.mp3',
    ]);
  });
});
