import { calendarUnitLabel } from './labels';
import type { CalendarEntry } from '@/server/db/calendar';

// Minimal RFC 5545 writer for the release calendar feed: one all-day VEVENT
// per release. Lines are CRLF-terminated and folded at 75 octets.

const TYPE_NAME: Record<CalendarEntry['contentType'], string> = {
  manga: 'Manga',
  light_novel: 'Light novel',
  comic: 'Comic',
  ebook: 'eBook',
  audiobook: 'Audiobook',
};

export function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

const encoder = new TextEncoder();

/** Fold a content line to 75 octets per RFC 5545 section 3.1. */
export function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const len = encoder.encode(ch).length;
    // Continuation lines start with a space, which counts toward the limit.
    const limit = parts.length === 0 ? 75 : 74;
    if (curLen + len > limit) {
      parts.push(cur);
      cur = '';
      curLen = 0;
    }
    cur += ch;
    curLen += len;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

const compactDate = (ymd: string) => ymd.replace(/-/g, '');

function nextDay(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function stamp(now: Date): string {
  return now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

/** "Saga #51", "Dandadan Vol. 3", or just the title when the unit repeats it. */
export function eventSummary(e: CalendarEntry): string {
  const unit = calendarUnitLabel(e);
  return unit === e.seriesTitle ? e.seriesTitle : `${e.seriesTitle} ${unit}`;
}

export function buildCalendarIcs(entries: CalendarEntry[], now: Date = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//bookkeeprr//Release calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:bookkeeprr releases',
    'X-PUBLISHED-TTL:PT6H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
  ];
  const dtstamp = stamp(now);
  for (const e of entries) {
    const summary = eventSummary(e);
    const desc = [
      TYPE_NAME[e.contentType],
      e.volumeTitle && !summary.includes(e.volumeTitle) ? e.volumeTitle : null,
      e.author,
      e.publisher,
    ]
      .filter((x): x is string => !!x)
      .join(' · ');
    lines.push(
      'BEGIN:VEVENT',
      // Volume UIDs keep their historical form so subscribed calendars do not duplicate.
      e.kind === 'chapter'
        ? `UID:chapter-${e.chapterId}@bookkeeprr`
        : `UID:volume-${e.volumeId}@bookkeeprr`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${compactDate(e.date)}`,
      `DTEND;VALUE=DATE:${compactDate(nextDay(e.date))}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      `CATEGORIES:${escapeIcsText(TYPE_NAME[e.contentType])}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}
