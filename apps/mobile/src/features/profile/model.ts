// Pure view-model helpers for the Profile screen (your own profile only).
// Kept free of React / native imports so they unit-test directly.

import type { ContentType, UserProfileResponse } from '@/api/schemas';

/** Display order for the format donut + legend. */
export const PROFILE_TYPE_ORDER: ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];

/** Server format-mix keys (`light_novel`, `audiobook`) to the app's short forms. */
const SERVER_TYPE: Record<string, ContentType> = {
  manga: 'manga',
  comic: 'comic',
  light_novel: 'novel',
  novel: 'novel',
  ebook: 'ebook',
  audiobook: 'audio',
  audio: 'audio',
};

/** Per-type minutes in app vocabulary, largest first, zero entries dropped. */
export function formatParts(byType: Record<string, number>): [ContentType, number][] {
  const acc: Partial<Record<ContentType, number>> = {};
  for (const [k, v] of Object.entries(byType)) {
    const type = SERVER_TYPE[k];
    if (!type || !(v > 0)) continue;
    acc[type] = (acc[type] ?? 0) + v;
  }
  return PROFILE_TYPE_ORDER.filter((t) => (acc[t] ?? 0) > 0)
    .map((t) => [t, acc[t]!] as [ContentType, number])
    .sort((a, b) => b[1] - a[1]);
}

/** Mock `minsLabel`: 45 -> "45m", 90 -> "1h 30m", 120 -> "2h", 6000 -> "100h". */
export function minsLabel(min: number): string {
  const m0 = Math.max(0, Math.round(min));
  if (m0 < 60) return `${m0}m`;
  const h = Math.floor(m0 / 60);
  const m = m0 % 60;
  if (h >= 100) return `${h.toLocaleString('en-US')}h`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Whole hours for the big numerics. */
export function hoursLabel(minutes: number): string {
  return String(Math.round(Math.max(0, minutes) / 60));
}

/** A brand-new account: nothing read, nothing in progress, nothing happened. */
export function isNewAccount(d: UserProfileResponse): boolean {
  return (
    d.stats.minutes === 0 &&
    d.continueItems.length === 0 &&
    d.finished.length === 0 &&
    d.activity.length === 0
  );
}

/** "#2" / "of 4"; a dash for a single-member server or an account with no reading. */
export function rankLabel(d: UserProfileResponse): { value: string; unit: string } {
  const multi = d.memberCount > 1;
  if (!multi || d.stats.minutes === 0)
    return { value: '-', unit: multi ? `of ${d.memberCount}` : '' };
  return { value: `#${d.serverRank}`, unit: `of ${d.memberCount}` };
}

/** Your email under your name, unless it is already the name (no display name set). */
export function visibleEmail(d: UserProfileResponse): string | null {
  if (!d.isYou) return null;
  const email = d.member.email?.trim();
  if (!email) return null;
  return email.toLowerCase() === d.member.name.trim().toLowerCase() ? null : email;
}

/** Section title for the in-progress rail, content-type aware. */
export function readingTitle(items: { contentType: ContentType }[]): string {
  const allAudio = items.length > 0 && items.every((i) => i.contentType === 'audio');
  return allAudio ? "You're listening to" : "You're reading";
}

/** Section title for the finished shelf, content-type aware. */
export function finishedTitle(items: { contentType: ContentType }[]): string {
  const allAudio = items.length > 0 && items.every((i) => i.contentType === 'audio');
  return allAudio ? 'Recently listened' : 'Recently finished';
}

/** Unit under the Finished tile: audiobook-first readers "listened". */
export function finishedUnit(favType: ContentType | null): string {
  return favType === 'audio' ? 'listened' : 'books';
}

export type ActivityGlyph = 'download' | 'plus' | 'book' | 'headphones';

/** Activity verb + glyph per kind (audiobooks are listened to, not read). */
export function activityVerb(
  kind: string,
  type: ContentType | null,
): { verb: string; glyph: ActivityGlyph } {
  const audio = type === 'audio';
  const readGlyph: ActivityGlyph = audio ? 'headphones' : 'book';
  switch (kind) {
    case 'finished':
      return { verb: audio ? 'Listened to' : 'Finished', glyph: readGlyph };
    case 'started':
      return { verb: audio ? 'Started listening to' : 'Started reading', glyph: readGlyph };
    case 'added':
      return { verb: 'Added', glyph: 'plus' };
    case 'imported':
      return { verb: 'Imported', glyph: 'plus' };
    case 'grabbed':
      return { verb: 'Grabbed', glyph: 'download' };
    default:
      return { verb: 'Moved', glyph: 'book' };
  }
}

/** "Vol. 3" / "Issue 12" / the volume title, or null. */
export function volumeLabel(
  contentType: ContentType,
  volumeNumber: number | null,
  volumeTitle: string | null,
): string | null {
  if (volumeTitle) return volumeTitle;
  if (volumeNumber != null) return `${contentType === 'comic' ? 'Issue' : 'Vol.'} ${volumeNumber}`;
  return null;
}

/** Average minutes per week over the trend window (rounded). */
export function trendAverage(trend: number[]): number {
  if (trend.length === 0) return 0;
  return Math.round(trend.reduce((a, b) => a + b, 0) / trend.length);
}

/** SVG polyline points for the trend in a `w` x `h` box (4px top headroom). */
export function trendPoints(trend: number[], w: number, h: number): { x: number; y: number }[] {
  const max = Math.max(1, ...trend);
  const n = Math.max(1, trend.length - 1);
  const usable = h - 8;
  return trend.map((v, i) => ({
    x: (i / n) * w,
    y: h - 4 - (Math.max(0, v) / max) * usable,
  }));
}

// ---------------------------------------------------------------- heatmap

/** Weeks shown in the heatmap: 52 full weeks plus the current one. */
export const HEAT_WEEKS = 53;

function dayMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

function dayString(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Today's UTC day (the server buckets reading by UTC day). */
export function utcToday(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Intensity level 0..4 for `value` relative to the window's busiest day. */
export function heatLevel(value: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (!(value > 0) || !(max > 0)) return 0;
  const r = value / max;
  if (r <= 0.25) return 1;
  if (r <= 0.5) return 2;
  if (r <= 0.75) return 3;
  return 4;
}

/**
 * The year grid: `HEAT_WEEKS` columns of 7 days (Sunday first), the last
 * column holding today. Days after today are `null` (not drawn). Levels are
 * relative to the busiest day in the window.
 */
export function heatGrid(
  heatmap: { date: string; value: number }[],
  today: string,
): (0 | 1 | 2 | 3 | 4 | null)[][] {
  const byDay = new Map<string, number>();
  for (const d of heatmap) byDay.set(d.date, (byDay.get(d.date) ?? 0) + d.value);
  const todayMs = dayMs(today);
  const dow = new Date(todayMs).getUTCDay();
  const start = todayMs - ((HEAT_WEEKS - 1) * 7 + dow) * 86_400_000;
  let max = 0;
  for (let i = 0; i < HEAT_WEEKS * 7; i++) {
    const ms = start + i * 86_400_000;
    if (ms > todayMs) break;
    max = Math.max(max, byDay.get(dayString(ms)) ?? 0);
  }
  const weeks: (0 | 1 | 2 | 3 | 4 | null)[][] = [];
  for (let w = 0; w < HEAT_WEEKS; w++) {
    const col: (0 | 1 | 2 | 3 | 4 | null)[] = [];
    for (let d = 0; d < 7; d++) {
      const ms = start + (w * 7 + d) * 86_400_000;
      col.push(ms > todayMs ? null : heatLevel(byDay.get(dayString(ms)) ?? 0, max));
    }
    weeks.push(col);
  }
  return weeks;
}

/** Mix ratio of `primary` into `elevated2` per heat level (mock: 25 + v * 18 %). */
export function heatMix(level: number): number {
  return level <= 0 ? 0 : (25 + level * 18) / 100;
}
