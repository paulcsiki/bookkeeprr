// Pure model for the redesigned phone calendar (MagicPath "Mobile - Calendar").
// Dates are calendar dates (YYYY-MM-DD, UTC), like the server and the web
// calendar, so releases land on the same cells regardless of device timezone.

import type { CalendarEntry, ContentType } from '@/api/schemas';
import { meaningfulVolumeTitle } from '@bookkeeprr/logic';
import { addDaysUtc, parseYmd, unitLabelBesideTitle, ymd } from '@/lib/calendar';

export const CAL_TYPES: readonly ContentType[] = ['manga', 'novel', 'comic', 'ebook', 'audio'];

/** Chip labels (plural, like the Library chips). */
export const CAL_TYPE_TAB: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  novel: 'Light novels',
  ebook: 'eBooks',
  audio: 'Audiobooks',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const monthName = (d: Date): string => MONTHS[d.getUTCMonth()]!;

/** Whole days from `today` to `date` (both YYYY-MM-DD). */
export function dayDiff(date: string, today: string): number {
  return Math.round((parseYmd(date).getTime() - parseYmd(today).getTime()) / 86_400_000);
}

/** "Today", "Tomorrow", "In 3 days", "2 days ago", else "Nov 3". */
export function relDay(date: string, today: string): string {
  const d = dayDiff(date, today);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  if (d > 1 && d < 7) return `In ${d} days`;
  if (d < -1 && d > -7) return `${-d} days ago`;
  const x = parseYmd(date);
  return `${monthName(x).slice(0, 3)} ${x.getUTCDate()}`;
}

/** "Saturday, November 21". */
export function longDay(date: string): string {
  const x = parseYmd(date);
  return `${WEEKDAYS[x.getUTCDay()]}, ${monthName(x)} ${x.getUTCDate()}`;
}

export const isMonitored = (e: CalendarEntry): boolean => e.monitoring !== 'none';

/**
 * A grab target: monitored, and not below the series' "Future only" start
 * (`preFloor`, from the server). Entries that are not targets are muted.
 */
export const isTarget = (e: CalendarEntry): boolean => isMonitored(e) && e.preFloor !== true;

export type ReleaseStatusKind =
  'ondisk' | 'downloading' | 'missing' | 'notGrabbed' | 'willGrab' | 'notMonitored';

export type ReleaseStatus = { kind: ReleaseStatusKind; label: string };

/**
 * The row's status pill. On disk and an active download come from the server;
 * the rest is derived: a past release that is not on disk is Missing when the
 * series is monitored (Not grabbed otherwise); today or later it is Will grab
 * (monitored) or Not monitored. Under "Future only", a unit at or below the
 * series' start (`preFloor`) is not a target: Not grabbed when past, Not a
 * target when upcoming. Without the server's verdict (older servers, or
 * `null`), a past release of a "Future only" series is Not grabbed, never
 * Missing: the app can't tell a real miss from one before the start.
 */
export function releaseStatus(e: CalendarEntry, today: string): ReleaseStatus {
  if (e.onDisk) return { kind: 'ondisk', label: 'On disk' };
  if (e.download) {
    const { status, progress } = e.download;
    const label =
      status === 'queued'
        ? 'Queued'
        : status === 'downloading'
          ? progress === null
            ? 'Downloading'
            : `${Math.round(progress * 100)}%`
          : 'Importing';
    return { kind: 'downloading', label };
  }
  const past = dayDiff(e.date, today) < 0;
  const preFloor = e.preFloor === true;
  if (past) {
    const unknownFloor = e.monitoring === 'future' && e.preFloor == null;
    return isMonitored(e) && !preFloor && !unknownFloor
      ? { kind: 'missing', label: 'Missing' }
      : { kind: 'notGrabbed', label: 'Not grabbed' };
  }
  if (isMonitored(e) && preFloor) return { kind: 'notMonitored', label: 'Not a target' };
  return isMonitored(e)
    ? { kind: 'willGrab', label: 'Will grab' }
    : { kind: 'notMonitored', label: 'Not monitored' };
}

/**
 * The "Future only" start, worded without a unit ("the start you set (12)"),
 * or '' without one. Entries do not say whether the series counts volumes,
 * chapters, issues or books, so naming a unit would be a guess.
 */
export function floorUnit(e: Pick<CalendarEntry, 'futureFloor'>): string {
  if (e.futureFloor == null) return '';
  return `the start you set (${e.futureFloor})`;
}

/** "Vol. 3 · Town of Strife": content-aware unit plus the volume title, or ''. */
export function unitLine(e: CalendarEntry): string {
  const unit = unitLabelBesideTitle(e);
  const t = meaningfulVolumeTitle(e.volumeTitle, e.volumeNumber);
  const title = t && t !== unit ? t : null;
  return [unit, title].filter((x): x is string => !!x).join(' · ');
}

export type TypeFilter = ContentType | 'all';

export function filterEntries(
  entries: readonly CalendarEntry[],
  type: TypeFilter,
  monitoredOnly: boolean,
): CalendarEntry[] {
  return entries.filter(
    (e) => (type === 'all' || e.contentType === type) && (!monitoredOnly || isMonitored(e)),
  );
}

export const inMonth = (e: CalendarEntry, monthStart: Date): boolean =>
  e.date.startsWith(ymd(monthStart).slice(0, 7));

export function typeCounts(entries: readonly CalendarEntry[]): Record<ContentType, number> {
  const out: Record<ContentType, number> = { manga: 0, comic: 0, novel: 0, ebook: 0, audio: 0 };
  for (const e of entries) out[e.contentType] += 1;
  return out;
}

export type MonthStats = { total: number; disk: number; missing: number; coming: number };

export function monthStats(entries: readonly CalendarEntry[], today: string): MonthStats {
  let disk = 0;
  let missing = 0;
  let coming = 0;
  for (const e of entries) {
    const k = releaseStatus(e, today).kind;
    if (k === 'ondisk') disk += 1;
    else if (k === 'missing') missing += 1;
    else if (k === 'willGrab' || k === 'downloading') coming += 1;
  }
  return { total: entries.length, disk, missing, coming };
}

/** Cells for the month grid: 35 when the sixth week is all next month, else 42. */
export function monthCells(monthStart: Date): Date[] {
  const start = addDaysUtc(monthStart, -monthStart.getUTCDay());
  const cells = Array.from({ length: 42 }, (_, i) => addDaysUtc(start, i));
  const month = monthStart.getUTCMonth();
  return cells.slice(35).every((c) => c.getUTCMonth() !== month) ? cells.slice(0, 35) : cells;
}

/** The distinct content types releasing on a day, at most three (grid dots). */
export function dayDots(entries: readonly CalendarEntry[]): ContentType[] {
  return [...new Set(entries.map((e) => e.contentType))].slice(0, 3);
}

export function groupByDay(entries: readonly CalendarEntry[]): Map<string, CalendarEntry[]> {
  const map = new Map<string, CalendarEntry[]>();
  for (const e of entries) map.set(e.date, [...(map.get(e.date) ?? []), e]);
  return map;
}

/** Agenda: releases from today on, grouped by day, soonest first. */
export function agendaDays(
  entries: readonly CalendarEntry[],
  today: string,
): { date: string; entries: CalendarEntry[] }[] {
  const upcoming = entries
    .filter((e) => e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  return [...groupByDay(upcoming)].map(([date, list]) => ({ date, entries: list }));
}

/** The first release after the end of `monthStart`'s month, if any. */
export function nextAfterMonth(
  entries: readonly CalendarEntry[],
  monthStart: Date,
): CalendarEntry | null {
  const end = ymd(new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)));
  return (
    [...entries].filter((e) => e.date > end).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
  );
}

/** The feed URL with its token masked, for display. */
export function maskFeedUrl(url: string): string {
  return url.replace(/([?&]token=)[^&]*/, '$1••••');
}

/** Google Calendar's "add by URL" link for a webcal feed. */
export function googleCalendarUrl(webcalUrl: string): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`;
}

// ---- Tablet month grid ----------------------------------------------------

/** Height a release chip takes in a day cell (19 plus the 3 gap). */
export const CELL_CHIP_HEIGHT = 22;
/** Day number row (28) plus the cell padding and gap. */
export const CELL_HEADER_HEIGHT = 36;

/** How many release chips fit in a day cell of this height (at least one). */
export function cellFit(cellHeight: number): number {
  return Math.max(1, Math.floor((cellHeight - CELL_HEADER_HEIGHT) / CELL_CHIP_HEIGHT));
}

/**
 * The chips a day cell shows and how many it folds into "+N more": a day that
 * fits shows everything; otherwise one fewer chip (at least one) and the rest.
 */
export function cellChips<T>(list: readonly T[], fit: number): { shown: T[]; extra: number } {
  if (list.length <= fit) return { shown: [...list], extra: 0 };
  const shown = list.slice(0, Math.max(1, fit - 1));
  return { shown, extra: list.length - shown.length };
}

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
