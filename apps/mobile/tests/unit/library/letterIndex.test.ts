import { INDEX_LETTERS, letterAtFraction, nearestPresent } from '@/features/library/LetterIndex';

describe('letter index', () => {
  it('maps a rail fraction to a letter', () => {
    expect(letterAtFraction(INDEX_LETTERS, 0)).toBe('#');
    expect(letterAtFraction(INDEX_LETTERS, 1)).toBe('Z');
    expect(letterAtFraction(INDEX_LETTERS, 0.5)).toBe('M');
    expect(letterAtFraction(INDEX_LETTERS, -2)).toBe('#');
  });
  it('finds the nearest present letter', () => {
    const present = new Set(['B', 'T']);
    expect(nearestPresent(INDEX_LETTERS, present, 'C')).toBe('T');
    expect(nearestPresent(INDEX_LETTERS, present, 'Z')).toBe('T');
    expect(nearestPresent(INDEX_LETTERS, new Set(), 'A')).toBeNull();
  });
});
