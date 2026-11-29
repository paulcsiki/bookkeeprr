import type { ContentType } from '@/server/content-type';
import type { CalendarEntry } from '@/server/db/calendar';
import { calendarUnitLabel } from '@/server/calendar/labels';

export const TYPE_VAR: Record<ContentType, string> = {
  manga: '--color-manga',
  comic: '--color-comic',
  light_novel: '--color-novel',
  ebook: '--color-ebook',
  audiobook: '--color-audio',
};

export const TYPE_LABEL: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comic',
  light_novel: 'Novel',
  ebook: 'eBook',
  audiobook: 'Audio',
};

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function ymd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseYmd(s: string): Date {
  return new Date(`${s}T00:00:00.000Z`);
}

/**
 * Today's UTC calendar date. Only for the server, which can't know the
 * viewer's timezone: anything shown as "today" in the browser uses
 * {@link localToday} instead.
 */
export function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Today's LOCAL calendar date (the viewer's, in the browser), expressed as a
 * UTC-midnight Date so it lines up with the UTC-keyed grid. Reading the UTC
 * date instead would put a New York evening on tomorrow and a Tokyo morning
 * on yesterday.
 */
export function localToday(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function addDaysUtc(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n));
}

export function startOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export function addMonthsUtc(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

export type MonthKey = `${number}-${string}`;

export function monthKey(d: Date): MonthKey {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}` as MonthKey;
}

export function parseMonthKey(s: string | null | undefined): Date {
  if (!s || !/^\d{4}-\d{2}$/.test(s)) return startOfMonthUtc(todayUtc());
  const [y, m] = s.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return startOfMonthUtc(todayUtc());
  return new Date(Date.UTC(y, m - 1, 1));
}

export type DayBucket = {
  date: string;
  entries: CalendarEntry[];
  byType: Map<ContentType, number>;
};

export function bucketByDay(entries: CalendarEntry[]): Map<string, DayBucket> {
  const map = new Map<string, DayBucket>();
  for (const e of entries) {
    let bucket = map.get(e.date);
    if (!bucket) {
      bucket = { date: e.date, entries: [], byType: new Map() };
      map.set(e.date, bucket);
    }
    bucket.entries.push(e);
    bucket.byType.set(e.contentType, (bucket.byType.get(e.contentType) ?? 0) + 1);
  }
  return map;
}

/**
 * 6 × 7 = 42-cell grid starting on Sunday before the month's 1st and
 * running through the Saturday after the month's last day.
 */
export function monthGridDays(monthStart: Date): Date[] {
  const firstDow = monthStart.getUTCDay();
  const start = addDaysUtc(monthStart, -firstDow);
  return Array.from({ length: 42 }, (_, i) => addDaysUtc(start, i));
}

export function formatDayHeading(date: Date): string {
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const month = date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  const day = date.getUTCDate();
  return `${weekday}, ${month} ${day}`;
}

export function formatDayShort(date: Date): string {
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const month = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = date.getUTCDate();
  return `${weekday} · ${month} ${day}`;
}

export function formatMonthHeading(monthStart: Date): string {
  const month = monthStart.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  return `${month} ${monthStart.getUTCFullYear()}`;
}

export const TYPE_ORDER: readonly ContentType[] = [
  'manga',
  'light_novel',
  'comic',
  'ebook',
  'audiobook',
];

export type TypeFilter = 'all' | ContentType;

export function parseTypeFilter(raw: string | null | undefined): ContentType | undefined {
  return TYPE_ORDER.find((t) => t === raw);
}

/** Query object for calendar links; omits unset values. */
export function calendarQuery(opts: {
  month?: string;
  type?: ContentType;
}): Record<string, string> {
  const q: Record<string, string> = {};
  if (opts.month) q.month = opts.month;
  if (opts.type) q.type = opts.type;
  return q;
}

export function formatMonthName(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
}

export function formatMonthDay(d: Date): string {
  return `${formatMonthName(d)} ${d.getUTCDate()}`;
}

/**
 * The release unit label to show next to the series title, or null when it
 * would just repeat the title (audiobooks without a volume title fall back to
 * the series title).
 */
export function unitLabelBesideTitle(e: CalendarEntry): string | null {
  const label = calendarUnitLabel(e);
  return label === e.seriesTitle ? null : label;
}

/** "today", "tomorrow" or "N days away" for a non-negative day count. */
export function daysAwayLabel(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `${days} days away`;
}

/** Pre-floor entries of a Future only series are never grabbed automatically. */
export const PRE_FLOOR_TITLE = 'Before the Future only start';

type MutedFields = Pick<CalendarEntry, 'monitoring'> & Partial<Pick<CalendarEntry, 'preFloor'>>;

/** Not monitored, or before a Future only series' start: nothing is grabbed automatically. */
export function isMutedEntry(e: MutedFields): boolean {
  return e.monitoring === 'none' || e.preFloor === true;
}

/**
 * Entries nothing will grab automatically (unmonitored series, units before a
 * Future only start) stay on the calendar but are drawn muted.
 */
export function unmonitoredClass(e: MutedFields): string {
  return isMutedEntry(e) ? 'opacity-55' : '';
}

/** Hover text for a muted entry. */
export function unmonitoredTitle(e: MutedFields): string | undefined {
  if (e.monitoring === 'none') return 'Not monitored';
  return e.preFloor === true ? PRE_FLOOR_TITLE : undefined;
}

/**
 * Empty-calendar copy for a content type filter: where that type's release
 * dates come from, so an empty month explains itself.
 */
export function emptyCalendarHint(type: ContentType | undefined): string {
  switch (type) {
    case 'manga':
      return 'Manga appear when MangaDex lists a volume date, or chapter dates for series tracked by chapter.';
    case 'comic':
      return 'Comic issues appear on their ComicVine on-sale date.';
    case 'light_novel':
      return 'Novels appear from volume dates, or NovelUpdates chapter dates when no volume is dated.';
    case 'ebook':
      return 'eBooks appear when Google Books or Open Library list a full publication date.';
    case 'audiobook':
      return 'Audiobooks appear when Apple Books lists a release date.';
    default:
      return 'Release dates come from your series metadata: volume and chapter dates, comic on-sale dates and book publication dates.';
  }
}
