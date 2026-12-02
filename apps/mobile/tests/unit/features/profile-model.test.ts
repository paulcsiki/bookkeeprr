import {
  activityVerb,
  finishedTitle,
  formatParts,
  heatGrid,
  heatLevel,
  HEAT_WEEKS,
  isNewAccount,
  minsLabel,
  rankLabel,
  readingTitle,
  trendAverage,
  trendPoints,
  visibleEmail,
  volumeLabel,
} from '@/features/profile/model';
import { UserProfileResponse } from '@/api/schemas';
import { fixtureUserProfile } from '../../mocks/fixtures';

const busy = UserProfileResponse.parse(fixtureUserProfile(1));

describe('profile model', () => {
  it('formats durations like the mock', () => {
    expect(minsLabel(45)).toBe('45m');
    expect(minsLabel(90)).toBe('1h 30m');
    expect(minsLabel(120)).toBe('2h');
    expect(minsLabel(6000)).toBe('100h');
  });

  it('maps server format keys and sorts by minutes', () => {
    expect(formatParts({ audiobook: 10, manga: 30, light_novel: 20, other: 99, ebook: 0 })).toEqual(
      [
        ['manga', 30],
        ['novel', 20],
        ['audio', 10],
      ],
    );
  });

  it('detects a new account', () => {
    expect(isNewAccount(busy)).toBe(false);
    expect(
      isNewAccount({
        ...busy,
        stats: { ...busy.stats, minutes: 0 },
        continueItems: [],
        finished: [],
        activity: [],
      }),
    ).toBe(true);
  });

  it('labels the rank, with a dash when it means nothing', () => {
    expect(rankLabel(busy)).toEqual({ value: '#1', unit: 'of 4' });
    expect(rankLabel({ ...busy, memberCount: 1 })).toEqual({ value: '-', unit: '' });
    expect(rankLabel({ ...busy, stats: { ...busy.stats, minutes: 0 } })).toEqual({
      value: '-',
      unit: 'of 4',
    });
  });

  it('shows the email only on your own profile and only when it is not the name', () => {
    expect(visibleEmail(busy)).toBe('paul@bookkeeprr.local');
    expect(visibleEmail({ ...busy, isYou: false })).toBeNull();
    expect(
      visibleEmail({ ...busy, member: { ...busy.member, name: 'Paul@Bookkeeprr.local' } }),
    ).toBeNull();
    expect(visibleEmail({ ...busy, member: { ...busy.member, email: null } })).toBeNull();
  });

  it('uses content-type aware copy', () => {
    expect(readingTitle([{ contentType: 'audio' }])).toBe("You're listening to");
    expect(readingTitle([{ contentType: 'audio' }, { contentType: 'manga' }])).toBe(
      "You're reading",
    );
    expect(readingTitle([])).toBe("You're reading");
    expect(finishedTitle([{ contentType: 'audio' }])).toBe('Recently listened');
    expect(activityVerb('finished', 'audio')).toEqual({ verb: 'Listened to', glyph: 'headphones' });
    expect(activityVerb('started', 'audio')).toEqual({
      verb: 'Started listening to',
      glyph: 'headphones',
    });
    expect(activityVerb('started', 'ebook').glyph).toBe('book');
    expect(activityVerb('started', 'manga').verb).toBe('Started reading');
    expect(activityVerb('grabbed', 'manga').glyph).toBe('download');
    expect(activityVerb('imported', null).glyph).toBe('plus');
    expect(volumeLabel('comic', 12, null)).toBe('Issue 12');
    expect(volumeLabel('manga', 3, null)).toBe('Vol. 3');
    expect(volumeLabel('manga', null, 'Omnibus')).toBe('Omnibus');
  });

  it('computes trend average and points', () => {
    expect(trendAverage([10, 20, 30])).toBe(20);
    expect(trendAverage([])).toBe(0);
    const pts = trendPoints([0, 50, 100], 200, 64);
    expect(pts[0]).toEqual({ x: 0, y: 60 });
    expect(pts[2]).toEqual({ x: 200, y: 4 });
    // A flat zero trend sits on the baseline.
    expect(trendPoints([0, 0], 100, 64).every((p) => p.y === 60)).toBe(true);
  });

  it('builds a 53-week grid ending today with relative levels', () => {
    // 2026-11-21 is a Saturday: the last column is full, nothing after today.
    const grid = heatGrid(
      [
        { date: '2026-11-21', value: 100 },
        { date: '2026-11-20', value: 10 },
      ],
      '2026-11-21',
    );
    expect(grid).toHaveLength(HEAT_WEEKS);
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(grid[HEAT_WEEKS - 1]![6]).toBe(4);
    expect(grid[HEAT_WEEKS - 1]![5]).toBe(1);
    expect(grid[0]![0]).toBe(0);

    // Mid-week: days after today are null.
    const wed = heatGrid([], '2026-11-18');
    expect(wed[HEAT_WEEKS - 1]).toEqual([0, 0, 0, 0, null, null, null]);
  });

  it('levels relative to the busiest day', () => {
    expect(heatLevel(0, 100)).toBe(0);
    expect(heatLevel(20, 100)).toBe(1);
    expect(heatLevel(50, 100)).toBe(2);
    expect(heatLevel(70, 100)).toBe(3);
    expect(heatLevel(100, 100)).toBe(4);
    expect(heatLevel(5, 0)).toBe(0);
  });
});
