import { describe, expect, it } from 'vitest';
import { buildCalendarIcs, escapeIcsText, eventSummary, foldIcsLine } from '@/server/calendar/ics';
import type { CalendarEntry } from '@/server/db/calendar';

const entry = (over: Partial<CalendarEntry> = {}): CalendarEntry => ({
  date: '2026-11-21',
  kind: 'volume',
  key: 'v12',
  chapterId: null,
  chapterNumber: null,
  volumeId: 12,
  volumeNumber: 3,
  volumeTitle: null,
  seriesId: 4,
  seriesTitle: 'Dandadan',
  contentType: 'manga',
  coverUrl: null,
  author: 'Yukinobu Tatsu',
  publisher: 'Shueisha',
  monitoring: 'all',
  futureFloor: null,
  preFloor: false,
  onDisk: false,
  download: null,
  ...over,
});

describe('calendar ics', () => {
  it('escapes text values', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('escapes a lone CR and CRLF so no raw line break reaches the feed', () => {
    expect(escapeIcsText('a\rb\r\nc\nd')).toBe('a\\nb\\nc\\nd');
    expect(escapeIcsText('x\rSUMMARY:Injected')).not.toMatch(/[\r\n]/);
  });

  it('folds long lines at 75 octets with a leading space', () => {
    const line = `SUMMARY:${'x'.repeat(200)}`;
    const folded = foldIcsLine(line);
    const parts = folded.split('\r\n');
    expect(parts[0]).toHaveLength(75);
    expect(parts.slice(1).every((p) => p.startsWith(' ') && p.length <= 75)).toBe(true);
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join('')).toBe(line);
    // Multi-byte characters are never split.
    const jp = foldIcsLine(`SUMMARY:${'漫'.repeat(60)}`);
    for (const p of jp.split('\r\n'))
      expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
  });

  it('summaries are content-type aware', () => {
    expect(eventSummary(entry())).toBe('Dandadan Vol. 3');
    expect(
      eventSummary(entry({ contentType: 'comic', seriesTitle: 'Saga', volumeNumber: 51 })),
    ).toBe('Saga #51');
    expect(
      eventSummary(entry({ contentType: 'audiobook', seriesTitle: 'Dune', volumeTitle: null })),
    ).toBe('Dune');
  });

  it('writes one all-day event per release', () => {
    const ics = buildCalendarIcs(
      [entry(), entry({ volumeId: 13, date: '2026-12-31', volumeNumber: 4 })],
      new Date('2026-11-01T10:20:30.000Z'),
    );
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('UID:volume-12@bookkeeprr\r\n');
    expect(ics).toContain('DTSTAMP:20261101T102030Z\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n');
    expect(ics).toContain('DESCRIPTION:Manga · Yukinobu Tatsu · Shueisha\r\n');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
});
