import {
  CELL_CHIP_HEIGHT,
  CELL_HEADER_HEIGHT,
  cellChips,
  cellFit,
} from '@/features/calendar/calendarModel';

describe('cellFit', () => {
  it('counts the chips that fit under the day number', () => {
    expect(cellFit(CELL_HEADER_HEIGHT + CELL_CHIP_HEIGHT * 3)).toBe(3);
    expect(cellFit(120)).toBe(3);
    expect(cellFit(150)).toBe(5);
  });

  it('always leaves room for at least one', () => {
    expect(cellFit(0)).toBe(1);
    expect(cellFit(40)).toBe(1);
  });
});

describe('cellChips', () => {
  const list = ['a', 'b', 'c', 'd'];

  it('shows everything that fits', () => {
    expect(cellChips(list, 4)).toEqual({ shown: list, extra: 0 });
    expect(cellChips(list, 9)).toEqual({ shown: list, extra: 0 });
    expect(cellChips([], 3)).toEqual({ shown: [], extra: 0 });
  });

  it('otherwise shows one fewer and folds the rest into +N more', () => {
    expect(cellChips(list, 3)).toEqual({ shown: ['a', 'b'], extra: 2 });
  });

  it('keeps at least one chip', () => {
    expect(cellChips(list, 1)).toEqual({ shown: ['a'], extra: 3 });
  });
});
