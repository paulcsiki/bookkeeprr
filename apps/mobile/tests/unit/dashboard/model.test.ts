import {
  DEFAULT_ORDER,
  SOCIAL_ORDER,
  compactNum,
  dateEyebrow,
  deltaPct,
  firstName,
  fmtMins,
  formatMinutes,
  greeting,
  mergePrefs,
  minsLabel,
  mondayIndex,
  moveWidget,
  presetPrefs,
  relativeAgo,
  toContentType,
  visibleWidgets,
} from '@/features/dashboard/model';
import { DashboardPrefs, DashboardResponse } from '@/api/schemas';
import { fixtureDashboard, fixtureDashboardPrefs } from '../../mocks/dashboard-fixtures';

describe('dashboard model', () => {
  it('the shared fixtures parse with the app schemas', () => {
    const d = DashboardResponse.parse(fixtureDashboard);
    expect(d.feed[0]?.actorId).toBe(2);
    expect(d.releases[0]?.contentType).toBe('manga');
    expect(DashboardPrefs.parse(fixtureDashboardPrefs).order).toEqual(DEFAULT_ORDER);
  });

  it('mergePrefs completes partial prefs like the web', () => {
    const p = mergePrefs({
      order: ['recent', 'bogus' as never, 'continue', 'recent'],
      enabled: { feed: false },
    });
    expect(p.order.slice(0, 2)).toEqual(['recent', 'continue']);
    expect(p.order).toHaveLength(DEFAULT_ORDER.length);
    expect(p.enabled.feed).toBe(false);
    expect(p.enabled.goals).toBe(true);
    expect(mergePrefs(undefined).order).toEqual(DEFAULT_ORDER);
  });

  it('visibleWidgets keeps order and drops disabled', () => {
    const p = mergePrefs({ order: SOCIAL_ORDER, enabled: { leaderboard: false } });
    expect(visibleWidgets(p).slice(0, 2)).toEqual(['continue', 'feed']);
  });

  it('presetPrefs enables everything in the preset order', () => {
    const p = presetPrefs(SOCIAL_ORDER);
    expect(p.order).toEqual(SOCIAL_ORDER);
    expect(Object.values(p.enabled).every(Boolean)).toBe(true);
  });

  it('moveWidget swaps neighbours and ignores out-of-range moves', () => {
    expect(moveWidget(['continue', 'goals', 'feed'], 1, -1)).toEqual(['goals', 'continue', 'feed']);
    expect(moveWidget(['continue', 'goals'], 0, -1)).toEqual(['continue', 'goals']);
    expect(moveWidget(['continue', 'goals'], 1, 1)).toEqual(['continue', 'goals']);
  });

  it('formats minutes, counts and deltas', () => {
    expect(fmtMins(45)).toEqual({ v: '45', u: 'm' });
    expect(fmtMins(95)).toEqual({ v: '1h 35', u: 'm' });
    expect(fmtMins(120)).toEqual({ v: '2', u: 'h' });
    expect(fmtMins(6000)).toEqual({ v: '100', u: 'h' });
    expect(fmtMins(61000)).toEqual({ v: '1,016', u: 'h' });
    expect(minsLabel(95)).toBe('1h 35m');
    expect(compactNum(1234)).toBe('1,234');
    expect(compactNum(12400)).toBe('12.4k');
    expect(deltaPct(412, 330)).toBe(25);
    expect(deltaPct(0, 0)).toBeUndefined();
    expect(deltaPct(5, 0)).toBe(100);
  });

  it('maps server content types and folds format minutes', () => {
    expect(toContentType('light_novel')).toBe('novel');
    expect(toContentType('audiobook')).toBe('audio');
    expect(formatMinutes({ manga: 10, light_novel: 5, other: 9, audiobook: 0 })).toEqual({
      manga: 10,
      novel: 5,
    });
  });

  it('greets, names and dates', () => {
    expect(greeting(3)).toBe('Late night');
    expect(greeting(9)).toBe('Good morning');
    expect(greeting(14)).toBe('Good afternoon');
    expect(greeting(20)).toBe('Good evening');
    expect(firstName('Alex Example')).toBe('Alex');
    expect(firstName('sam@example.com')).toBe('sam');
    expect(firstName(null)).toBe('reader');
    expect(dateEyebrow(new Date(2026, 10, 20))).toBe('Friday, November 20');
    expect(mondayIndex(new Date(2026, 10, 23))).toBe(0);
    expect(mondayIndex(new Date(2026, 10, 22))).toBe(6);
  });

  it('relativeAgo', () => {
    const now = Date.parse('2026-11-21T12:00:00Z');
    expect(relativeAgo('2026-11-21T11:59:30Z', now)).toBe('just now');
    expect(relativeAgo('2026-11-21T11:00:00Z', now)).toBe('1h ago');
    expect(relativeAgo('2026-11-20T10:00:00Z', now)).toBe('yesterday');
    expect(relativeAgo('2026-11-17T12:00:00Z', now)).toBe('4d ago');
    expect(relativeAgo(null, now)).toBeNull();
    expect(relativeAgo('nope', now)).toBeNull();
  });
});
