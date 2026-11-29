// UTC date helpers for the release calendar. Mirrors the web app's
// apps/web/src/app/(app)/calendar/lib.ts so both clients bucket releases onto
// the same grid cells regardless of device timezone (release dates are
// calendar dates, not instants). "Today" is the device's LOCAL date on both
// (here `todayUtc`, on web `localToday`), expressed as a UTC-midnight Date.

import { releaseUnitLabel, toContentTypeKey } from '@bookkeeprr/logic';
import type { CalendarEntry } from '@/api/schemas';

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
 * Today's LOCAL calendar date, expressed as a UTC-midnight Date so it lines up
 * with the UTC-keyed grid. Reading the UTC date instead would put a New York
 * evening on tomorrow and a Tokyo morning on yesterday.
 */
export function todayUtc(): Date {
  const now = new Date();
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

/** `YYYY-MM` key for a month, e.g. `2026-06`. */
export function monthKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function parseMonthKey(s: string | null | undefined): Date {
  if (!s || !/^\d{4}-\d{2}$/.test(s)) return startOfMonthUtc(todayUtc());
  const [y, m] = s.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return startOfMonthUtc(todayUtc());
  return new Date(Date.UTC(y, m - 1, 1));
}

/**
 * 6 × 7 = 42-cell grid starting on the Sunday before the month's 1st and
 * running through the Saturday after the month's last day.
 */
export function monthGridDays(monthStart: Date): Date[] {
  const firstDow = monthStart.getUTCDay();
  const start = addDaysUtc(monthStart, -firstDow);
  return Array.from({ length: 42 }, (_, i) => addDaysUtc(start, i));
}

/**
 * The `from`/`to` query range (to exclusive, matching GET /api/calendar)
 * covering the full 42-cell grid of `month` (`YYYY-MM`).
 */
export function monthGridRange(month: string): { from: string; to: string } {
  const days = monthGridDays(parseMonthKey(month));
  const first = days[0]!;
  const last = days[days.length - 1]!;
  return { from: ymd(first), to: ymd(addDaysUtc(last, 1)) };
}

/**
 * The release unit label to show next to the series title ("Vol. 3", "#51"),
 * or null when it would just repeat the title (audiobooks without a volume
 * title fall back to the series title).
 */
export function unitLabelBesideTitle(e: CalendarEntry): string | null {
  const label = releaseUnitLabel({
    contentType: toContentTypeKey(e.contentType),
    volumeNumber: e.volumeNumber,
    volumeTitle: e.volumeTitle,
    seriesTitle: e.seriesTitle,
  });
  return label === e.seriesTitle ? null : label;
}
