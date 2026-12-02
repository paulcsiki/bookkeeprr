import type { CalendarEntry } from '@/api/schemas';
import {
  agendaDays,
  dayDots,
  filterEntries,
  floorUnit,
  googleCalendarUrl,
  isTarget,
  longDay,
  maskFeedUrl,
  monthCells,
  monthStats,
  nextAfterMonth,
  relDay,
  releaseStatus,
  typeCounts,
  unitLine,
} from '@/features/calendar/calendarModel';

const TODAY = '2026-11-21';

const e = (over: Partial<CalendarEntry> = {}): CalendarEntry => ({
  date: TODAY,
  volumeId: 1,
  volumeNumber: 3,
  volumeTitle: null,
  seriesId: 1,
  seriesTitle: 'Dandadan',
  contentType: 'manga',
  coverUrl: null,
  author: null,
  publisher: null,
  monitoring: 'all',
  onDisk: false,
  download: null,
  ...over,
});

// MD-14: "Future only" grabs units above the series' floor; the server says
// per entry whether it is at or below it (`preFloor`).
describe('Future only floor', () => {
  const fut = (over: Partial<CalendarEntry> = {}) => e({ monitoring: 'future', ...over });
  const PAST = '2026-11-02';
  const NEXT = '2026-12-01';

  it('a past pre-floor entry is Not grabbed, never Missing', () => {
    expect(releaseStatus(fut({ date: PAST, preFloor: true, futureFloor: 4 }), TODAY)).toEqual({
      kind: 'notGrabbed',
      label: 'Not grabbed',
    });
  });

  it('an upcoming pre-floor entry is Not a target', () => {
    expect(releaseStatus(fut({ date: NEXT, preFloor: true, futureFloor: 4 }), TODAY)).toEqual({
      kind: 'notMonitored',
      label: 'Not a target',
    });
  });

  it('above the floor it is Missing when past and Will grab when upcoming', () => {
    expect(releaseStatus(fut({ date: PAST, preFloor: false }), TODAY).kind).toBe('missing');
    expect(releaseStatus(fut({ date: NEXT, preFloor: false }), TODAY).kind).toBe('willGrab');
  });

  it('without the verdict (null or an older server) a past future entry is Not grabbed', () => {
    expect(releaseStatus(fut({ date: PAST, preFloor: null }), TODAY).kind).toBe('notGrabbed');
    expect(releaseStatus(fut({ date: PAST }), TODAY).kind).toBe('notGrabbed');
    expect(releaseStatus(fut({ date: NEXT }), TODAY).kind).toBe('willGrab');
    // Other modes keep Missing.
    expect(releaseStatus(e({ date: PAST, preFloor: null }), TODAY).kind).toBe('missing');
  });

  it('pre-floor entries are muted like unmonitored ones; unknown ones are not', () => {
    expect(isTarget(fut({ preFloor: true }))).toBe(false);
    expect(isTarget(fut({ preFloor: false }))).toBe(true);
    expect(isTarget(fut())).toBe(true);
    expect(isTarget(e({ monitoring: 'none' }))).toBe(false);
  });

  it('pre-floor misses do not count as missing in the month stats', () => {
    expect(
      monthStats([fut({ date: PAST, preFloor: true }), fut({ date: PAST, preFloor: false })], TODAY)
        .missing,
    ).toBe(1);
  });

  it('words the floor without guessing a unit (chapter, issue, book or volume)', () => {
    expect(floorUnit(fut({ futureFloor: 4 }))).toBe('the start you set (4)');
    expect(floorUnit(fut({ futureFloor: 12, contentType: 'comic' }))).toBe(
      'the start you set (12)',
    );
    expect(floorUnit(fut({ futureFloor: 12.5, contentType: 'ebook' }))).toBe(
      'the start you set (12.5)',
    );
    expect(floorUnit(fut({ futureFloor: null }))).toBe('');
    expect(floorUnit(fut({ futureFloor: 4 }))).not.toMatch(/Vol\.|#/);
  });
});

describe('relative days', () => {
  it('labels nearby days and falls back to a short date', () => {
    expect(relDay(TODAY, TODAY)).toBe('Today');
    expect(relDay('2026-11-22', TODAY)).toBe('Tomorrow');
    expect(relDay('2026-11-20', TODAY)).toBe('Yesterday');
    expect(relDay('2026-11-24', TODAY)).toBe('In 3 days');
    expect(relDay('2026-11-18', TODAY)).toBe('3 days ago');
    expect(relDay('2026-12-03', TODAY)).toBe('Dec 3');
    expect(longDay(TODAY)).toBe('Saturday, November 21');
  });
});

describe('releaseStatus', () => {
  it('uses the server state first', () => {
    expect(releaseStatus(e({ onDisk: true, date: '2026-11-01' }), TODAY)).toEqual({
      kind: 'ondisk',
      label: 'On disk',
    });
    expect(
      releaseStatus(e({ download: { status: 'downloading', progress: 0.424 } }), TODAY).label,
    ).toBe('42%');
    expect(releaseStatus(e({ download: { status: 'queued', progress: null } }), TODAY).label).toBe(
      'Queued',
    );
    expect(releaseStatus(e({ download: { status: 'importing', progress: 1 } }), TODAY).label).toBe(
      'Importing',
    );
  });

  it('derives missing / not grabbed / will grab / not monitored', () => {
    expect(releaseStatus(e({ date: '2026-11-02' }), TODAY).kind).toBe('missing');
    expect(releaseStatus(e({ date: '2026-11-02', monitoring: 'none' }), TODAY).kind).toBe(
      'notGrabbed',
    );
    expect(releaseStatus(e(), TODAY).kind).toBe('willGrab');
    expect(releaseStatus(e({ monitoring: 'none', date: '2026-12-01' }), TODAY).kind).toBe(
      'notMonitored',
    );
  });
});

describe('unit line', () => {
  it('is content-type aware and adds the volume title', () => {
    expect(unitLine(e({ volumeTitle: 'Town of Strife', contentType: 'novel' }))).toBe(
      'Vol. 3 · Town of Strife',
    );
    expect(unitLine(e({ contentType: 'comic', volumeNumber: 51 }))).toBe('#51');
    expect(unitLine(e({ contentType: 'audio', seriesTitle: 'Dune' }))).toBe('');
    expect(unitLine(e({ contentType: 'audio', volumeTitle: 'Dune Messiah' }))).toBe('Dune Messiah');
  });
  it('drops a placeholder title that only repeats the number', () => {
    expect(unitLine(e({ volumeNumber: 112, volumeTitle: 'Volume 112' }))).toBe('Vol. 112');
    expect(unitLine(e({ contentType: 'comic', volumeNumber: 51, volumeTitle: 'Issue 51' }))).toBe(
      '#51',
    );
  });
});

describe('filters and counts', () => {
  const list = [
    e({ volumeId: 1 }),
    e({ volumeId: 2, contentType: 'comic', monitoring: 'none' }),
    e({ volumeId: 3, contentType: 'comic' }),
  ];
  it('filters by type and monitoring', () => {
    expect(filterEntries(list, 'comic', false).map((x) => x.volumeId)).toEqual([2, 3]);
    expect(filterEntries(list, 'all', true).map((x) => x.volumeId)).toEqual([1, 3]);
    expect(typeCounts(list)).toEqual({ manga: 1, comic: 2, novel: 0, ebook: 0, audio: 0 });
  });

  it('month stats count on disk, missing and to come', () => {
    expect(
      monthStats(
        [
          e({ onDisk: true, date: '2026-11-02' }),
          e({ date: '2026-11-03' }),
          e({ date: '2026-11-04', monitoring: 'none' }),
          e({ date: '2026-11-25' }),
          e({ date: '2026-11-26', download: { status: 'queued', progress: null } }),
        ],
        TODAY,
      ),
    ).toEqual({ total: 5, disk: 1, missing: 1, coming: 2 });
  });

  it('day dots are the distinct types, at most three', () => {
    expect(
      dayDots([
        e(),
        e({ contentType: 'manga' }),
        e({ contentType: 'comic' }),
        e({ contentType: 'novel' }),
        e({ contentType: 'audio' }),
      ]),
    ).toEqual(['manga', 'comic', 'novel']);
  });
});

describe('grid and agenda', () => {
  it('drops a sixth week that is entirely next month', () => {
    // February 2026 starts on a Sunday: exactly four weeks plus a trailing week.
    expect(monthCells(new Date(Date.UTC(2026, 1, 1)))).toHaveLength(35);
    // August 2026 starts on a Saturday and needs six rows.
    expect(monthCells(new Date(Date.UTC(2026, 7, 1)))).toHaveLength(42);
    expect(
      monthCells(new Date(Date.UTC(2026, 10, 1)))[0]!
        .toISOString()
        .slice(0, 10),
    ).toBe('2026-11-01');
  });

  it('agenda groups releases from today on by day', () => {
    const days = agendaDays(
      [
        e({ date: '2026-11-25', volumeId: 3 }),
        e({ date: '2026-11-01' }),
        e({ volumeId: 2 }),
        e({ date: '2026-11-25', volumeId: 4 }),
      ],
      TODAY,
    );
    expect(days.map((d) => [d.date, d.entries.map((x) => x.volumeId)])).toEqual([
      [TODAY, [2]],
      ['2026-11-25', [3, 4]],
    ]);
  });

  it('finds the next release after a month', () => {
    const list = [e({ date: '2027-02-10', volumeId: 9 }), e({ date: '2026-12-31', volumeId: 8 })];
    expect(nextAfterMonth(list, new Date(Date.UTC(2026, 10, 1)))?.volumeId).toBe(8);
    expect(nextAfterMonth(list, new Date(Date.UTC(2027, 1, 1)))).toBeNull();
  });
});

describe('feed links', () => {
  it('masks the token and builds the Google Calendar link', () => {
    expect(maskFeedUrl('webcal://h/api/calendar/feed.ics?token=abc123')).toBe(
      'webcal://h/api/calendar/feed.ics?token=••••',
    );
    expect(googleCalendarUrl('webcal://h/x.ics?token=a')).toBe(
      'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fh%2Fx.ics%3Ftoken%3Da',
    );
  });
});

describe('calendar entry schema', () => {
  it('parses the floor fields and tolerates their absence', () => {
    const { CalendarEntry: Schema } = jest.requireActual('@/api/schemas/calendar');
    const base = { ...e(), contentType: 'manga' };
    expect(Schema.parse({ ...base, futureFloor: 4, preFloor: true })).toMatchObject({
      futureFloor: 4,
      preFloor: true,
    });
    expect(Schema.parse({ ...base, futureFloor: null, preFloor: null }).preFloor).toBeNull();
    expect(Schema.parse(base).preFloor).toBeUndefined();
  });
});
