import {
  PAIR_MIN_WIDTH,
  WIDGET_SPAN,
  packRows,
  pairWidths,
  rowWeights,
} from '@/features/dashboard/tablet/packing';
import { DEFAULT_ORDER, SOCIAL_ORDER } from '@/features/dashboard/model';

describe('packRows', () => {
  it('packs the default order like the web dashboard', () => {
    expect(packRows(DEFAULT_ORDER)).toEqual([
      ['continue'],
      ['personal', 'goals'],
      ['leaderboard', 'format'],
      ['feed', 'releases'],
      ['server'],
      ['recent'],
    ]);
  });

  it('packs the household preset', () => {
    expect(packRows(SOCIAL_ORDER)).toEqual([
      ['continue'],
      ['leaderboard', 'feed'],
      ['releases', 'personal'],
      ['goals', 'format'],
      ['server'],
      ['recent'],
    ]);
  });

  it('full-width widgets sit alone and an odd one out gets its own row', () => {
    expect(packRows(['personal', 'server', 'goals'])).toEqual([
      ['personal'],
      ['server'],
      ['goals'],
    ]);
    expect(packRows([])).toEqual([]);
  });

  it('every widget has a span', () => {
    for (const id of DEFAULT_ORDER) expect(WIDGET_SPAN[id]).toBeDefined();
  });
});

describe('rowWeights and pairWidths', () => {
  it('wide + rail is 1.6 : 1, either way round; other pairs are even', () => {
    expect(rowWeights('personal', 'goals')).toEqual([1.6, 1]);
    expect(rowWeights('goals', 'personal')).toEqual([1, 1.6]);
    expect(rowWeights('personal', 'leaderboard')).toEqual([1, 1]);
  });

  it('splits the width minus the gap by weight', () => {
    const [a, b] = pairWidths('personal', 'goals', 1116);
    expect(a + b).toBe(1116 - 16);
    expect(a / b).toBeCloseTo(1.6, 1);
    expect(pairWidths('feed', 'leaderboard', 716)).toEqual([350, 350]);
  });

  it('pairs from 700', () => {
    expect(PAIR_MIN_WIDTH).toBe(700);
  });
});
