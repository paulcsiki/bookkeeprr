import { describe, expect, it } from 'vitest';
import { continuePositionLabel, releaseUnitLabel } from '../src';

const r = (contentType: any, volumeNumber: number | null, volumeTitle: string | null = null) => ({
  contentType,
  volumeNumber,
  volumeTitle,
  seriesTitle: 'Series',
});

describe('releaseUnitLabel', () => {
  it('labels manga and light novel volumes', () => {
    expect(releaseUnitLabel(r('manga', 28))).toBe('Vol. 28');
    expect(releaseUnitLabel(r('light_novel', 28))).toBe('Vol. 28');
  });
  it('labels comic issues', () => {
    expect(releaseUnitLabel(r('comic', 51))).toBe('#51');
  });
  it('labels audiobooks by title, falling back to series title', () => {
    expect(releaseUnitLabel(r('audiobook', null, 'Part 2'))).toBe('Part 2');
    expect(releaseUnitLabel(r('audiobook', null))).toBe('Series');
  });
  it('labels ebooks', () => {
    expect(releaseUnitLabel(r('ebook', 3))).toBe('Book 3');
    expect(releaseUnitLabel(r('ebook', null, 'Dune'))).toBe('Dune');
    expect(releaseUnitLabel(r('ebook', null))).toBe('Series');
  });
  it('keeps fractional numbers', () => {
    expect(releaseUnitLabel(r('manga', 10.5))).toBe('Vol. 10.5');
  });
});

describe('continuePositionLabel', () => {
  it('labels per content type', () => {
    expect(continuePositionLabel(r('manga', 20))).toBe('Vol. 20');
    expect(continuePositionLabel(r('comic', 51))).toBe('Issue 51');
    expect(continuePositionLabel(r('light_novel', 22))).toBe('Vol. 22');
    expect(continuePositionLabel(r('ebook', null, 'Dune'))).toBe('Dune');
    expect(continuePositionLabel(r('audiobook', null, 'Part 2'))).toBe('Part 2');
  });
  it('returns null with no information', () => {
    expect(continuePositionLabel(r('manga', null))).toBeNull();
    expect(continuePositionLabel(r('ebook', null))).toBeNull();
    expect(continuePositionLabel(r('audiobook', null))).toBeNull();
  });
});
