// Pure helpers for the Home dashboard: the widget registry (shared order and
// presets with the web dashboard), prefs merging, and the number / time / date
// formatting the widgets use. No React, no I/O: unit-tested directly.

import {
  Activity,
  BookOpen,
  CalendarDays,
  Globe,
  Grid3x3,
  Plus,
  Target,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react-native';
import type { ContentType, DashboardPrefs, ReaderContentType, WidgetId } from '@/api/schemas';
import type { DashboardRange } from '@/api/hooks/useDashboard';

/** Canonical widget order (mirrors the web `DEFAULT_ORDER`). */
export const DEFAULT_ORDER: WidgetId[] = [
  'continue',
  'personal',
  'goals',
  'leaderboard',
  'format',
  'feed',
  'releases',
  'server',
  'recent',
];

/** The "Household" preset: social widgets first (web `SOCIAL_ORDER`). */
export const SOCIAL_ORDER: WidgetId[] = [
  'continue',
  'leaderboard',
  'feed',
  'releases',
  'personal',
  'goals',
  'format',
  'server',
  'recent',
];

export const WIDGET_META: Record<WidgetId, { label: string; desc: string }> = {
  continue: { label: 'Continue reading', desc: 'Pick up where you left off' },
  personal: { label: 'Your reading stats', desc: 'Time, units, books & streak' },
  goals: { label: 'Reading goals', desc: 'Yearly, weekly & streak targets' },
  leaderboard: { label: 'Household leaderboard', desc: 'Friendly ranking of members' },
  format: { label: 'By format', desc: 'Reading time by media type' },
  feed: { label: 'Household activity', desc: 'What everyone is reading' },
  releases: { label: 'Upcoming releases', desc: 'New volumes and issues on the way' },
  server: { label: 'Server totals', desc: 'Combined stats across members' },
  recent: { label: 'Recently added', desc: 'Latest additions to the library' },
};

export const WIDGET_ICON: Record<WidgetId, LucideIcon> = {
  continue: BookOpen,
  personal: Activity,
  goals: Target,
  leaderboard: Trophy,
  format: Grid3x3,
  feed: Users,
  releases: CalendarDays,
  server: Globe,
  recent: Plus,
};

/** Widgets whose numbers follow the stats period. */
export const PERIOD_WIDGETS: readonly WidgetId[] = ['personal', 'format', 'server'];

export const PERIOD_NOTE: Record<DashboardRange, string> = {
  week: 'this week',
  month: 'this month',
  year: 'this year',
  all: 'all time',
};

export const PERIOD_OPTIONS: { value: DashboardRange; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
  { value: 'all', label: 'All' },
];

/** Every widget on, in the canonical order. */
export function defaultPrefs(): KnownPrefs {
  return {
    order: [...DEFAULT_ORDER],
    enabled: Object.fromEntries(DEFAULT_ORDER.map((id) => [id, true])),
  };
}

/** A preset: its order with every widget switched on. */
export function presetPrefs(order: readonly WidgetId[]): KnownPrefs {
  return { order: [...order], enabled: Object.fromEntries(order.map((id) => [id, true])) };
}

/** Prefs limited to the widgets this build knows (what Home and Customize use). */
export type KnownPrefs = { order: WidgetId[]; enabled: Record<string, boolean> };

/**
 * Complete, valid prefs from a possibly stale or partial stored blob (same
 * rules as the web `mergePrefs`): known ids keep their stored position,
 * unknown ones drop, missing ones append in default order; a widget is on
 * unless explicitly disabled.
 */
export function mergePrefs(stored: Partial<DashboardPrefs> | null | undefined): KnownPrefs {
  const known = new Set<string>(DEFAULT_ORDER);
  const seen = new Set<WidgetId>();
  const order: WidgetId[] = [];
  const isKnown = (id: string): id is WidgetId => known.has(id);
  for (const id of stored?.order ?? []) {
    if (isKnown(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of DEFAULT_ORDER) if (!seen.has(id)) order.push(id);
  const raw = stored?.enabled ?? {};
  const enabled: Record<string, boolean> = {};
  for (const id of DEFAULT_ORDER) enabled[id] = raw[id] !== false;
  return { order, enabled };
}

/** Enabled widgets in display order. */
export function visibleWidgets(prefs: KnownPrefs): WidgetId[] {
  return prefs.order.filter((id) => prefs.enabled[id] !== false);
}

/** Swap a widget with its neighbour; out-of-range moves return the order unchanged. */
export function moveWidget(order: readonly WidgetId[], index: number, dir: -1 | 1): WidgetId[] {
  const j = index + dir;
  if (index < 0 || index >= order.length || j < 0 || j >= order.length) return [...order];
  const next = [...order];
  [next[index], next[j]] = [next[j]!, next[index]!];
  return next;
}

/** Minutes as a display value + unit: 45 -> 45 m, 95 -> 1h 35 m, 120 -> 2 h. */
export function fmtMins(min: number): { v: string; u: string } {
  const m0 = Math.max(0, Math.round(min));
  if (m0 < 60) return { v: String(m0), u: 'm' };
  const h = Math.floor(m0 / 60);
  const m = m0 % 60;
  if (h >= 100) return { v: groupThousands(h), u: 'h' };
  return { v: m ? `${h}h ${m}` : String(h), u: m ? 'm' : 'h' };
}

/** Minutes as one label: "45m", "1h 35m", "2h". */
export function minsLabel(min: number): string {
  const f = fmtMins(min);
  return `${f.v}${f.u}`;
}

function groupThousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Large counts compacted: 12,400 -> "12.4k"; under 10,000 grouped with commas. */
export function compactNum(n: number): string {
  if (n >= 10000) return `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k`;
  return groupThousands(n);
}

/** Percent change vs the previous period; undefined when there is nothing to compare. */
export function deltaPct(cur: number, prev: number): number | undefined {
  if (prev <= 0) return cur > 0 ? 100 : undefined;
  return Math.round(((cur - prev) / prev) * 100);
}

/** Server reader / DB content-type keys to the app's `ContentType`. */
export function toContentType(c: ReaderContentType | ContentType | string): ContentType {
  switch (c) {
    case 'light_novel':
    case 'novel':
      return 'novel';
    case 'audiobook':
    case 'audio':
      return 'audio';
    case 'comic':
      return 'comic';
    case 'ebook':
      return 'ebook';
    default:
      return 'manga';
  }
}

/** Display order of formats (matches the type chips). */
export const TYPE_ORDER: ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];

/** Fold the server's `format.byType` (raw DB keys) onto app content types. */
export function formatMinutes(
  byType: Record<string, number>,
): Partial<Record<ContentType, number>> {
  const out: Partial<Record<ContentType, number>> = {};
  for (const [k, v] of Object.entries(byType)) {
    if (k === 'other' || !v) continue;
    const t = toContentType(k);
    out[t] = (out[t] ?? 0) + v;
  }
  return out;
}

/** Time-of-day greeting for an hour 0..23. */
export function greeting(hour: number): string {
  return hour < 5
    ? 'Late night'
    : hour < 12
      ? 'Good morning'
      : hour < 18
        ? 'Good afternoon'
        : 'Good evening';
}

export function firstName(name: string | null | undefined): string {
  if (!name) return 'reader';
  const trimmed = name.trim();
  // An email-style username greets by its local part.
  const base = trimmed.includes('@') ? trimmed.split('@')[0]! : trimmed;
  return base.split(/\s+/)[0] || 'reader';
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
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
];

/** "Friday, November 20" for the header eyebrow. */
export function dateEyebrow(d: Date): string {
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** Compact relative time: "just now", "5m ago", "3h ago", "yesterday", "4d ago", "3w ago". */
export function relativeAgo(iso: string | number | null | undefined, now: number): string | null {
  if (iso == null) return null;
  const at = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days}d ago`;
  const w = Math.round(days / 7);
  if (w < 9) return `${w}w ago`;
  return `${Math.round(days / 30)}mo ago`;
}

/** Monday-first index of today (0 = Monday) for the week bar chart. */
export function mondayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

/** Feed verb for an activity kind (unknown kinds pass through). */
export function feedVerb(kind: string): string {
  const known: Record<string, string> = {
    finished: 'finished',
    started: 'started',
    added: 'added',
    imported: 'imported',
    grabbed: 'grabbed',
    moved: 'moved',
  };
  return known[kind] ?? kind;
}
