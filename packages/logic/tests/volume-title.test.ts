import { describe, expect, it } from 'vitest';
import { meaningfulVolumeTitle } from '../src/volume-title';

describe('meaningfulVolumeTitle', () => {
  it('drops placeholder titles that only repeat the number', () => {
    for (const t of [
      'Volume 112',
      'volume 112',
      'Vol. 112',
      'Vol 112',
      'Chapter 7',
      'Ch. 7',
      'Issue 51',
      '#51',
      'Book 3',
      '112',
      'Volume 012',
    ]) {
      const n = Number(t.match(/\d+/)![0]);
      expect(meaningfulVolumeTitle(t, n)).toBeNull();
    }
  });
  it('keeps real titles and placeholders for a different number', () => {
    expect(meaningfulVolumeTitle('Town of Strife', 3)).toBe('Town of Strife');
    expect(meaningfulVolumeTitle('Volume 2', 3)).toBe('Volume 2');
    expect(meaningfulVolumeTitle('Volume 1: Romance Dawn', 1)).toBe('Volume 1: Romance Dawn');
  });
  it('handles empty input', () => {
    expect(meaningfulVolumeTitle(null, 1)).toBeNull();
    expect(meaningfulVolumeTitle('  ', 1)).toBeNull();
    expect(meaningfulVolumeTitle('Volume 4', null)).toBe('Volume 4');
  });
});
