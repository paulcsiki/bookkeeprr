/* Shared clock for the live demo (web and phone). Every state is a pure function of t (ms). */
/* ------------------------------------------------------------------ timeline (ms) */

export const APP_W = 1280;
export const APP_H = 880;

export const T_DIALOG = 1700;
export const T_TYPE = 2700;
export const TYPE_MS = 90;
export const TITLE = 'Vinland Saga';
export const T_TYPED = T_TYPE + TITLE.length * TYPE_MS;
export const T_RESULTS = T_TYPED + 470;
export const T_MENU = 5600;
export const T_SHEET = 6700;
export const T_ADD = 8600;
export const T_SERIES = 10000;
export const HYD_META = 1200;
export const HYD_VOLS = 2400;
export const HYD_SEARCH = 4200;
export const VOL_STAGGER = 1100;
export const V_SEARCH = 1300;
export const V_QUEUED = 700;
export const V_DL = 3200;
export const V_IMPORT = 700;
export const T_ACT = 19000;
export const T_BACK = 28000;
export const T_END = 36000;

export const VOLS = 14;
export const SERIES_ID = 417;

export type Page = 'library' | 'series' | 'activity';
export type StepKey = 'search' | 'add' | 'watch' | 'activity';
export const STEPS: { key: StepKey; label: string; at: number }[] = [
  { key: 'search', label: 'Search', at: 0 },
  { key: 'add', label: 'Add', at: T_SHEET },
  { key: 'watch', label: 'Watch it fill', at: T_SERIES },
  { key: 'activity', label: 'Activity', at: T_ACT },
];

export function stepAt(t: number): StepKey {
  if (t < T_SHEET) return 'search';
  if (t < T_SERIES) return 'add';
  if (t >= T_ACT && t < T_BACK) return 'activity';
  return 'watch';
}
export function pageAt(t: number): Page {
  if (t < T_SERIES) return 'library';
  if (t >= T_ACT && t < T_BACK) return 'activity';
  return 'series';
}

export type VState = 'skeleton' | 'missing' | 'searching' | 'queued' | 'downloading' | 'importing' | 'owned' | 'upcoming';
export type Vol = { n: number; s: VState; pct: number; e: number };

export function volAt(i: number, t: number): Vol {
  const n = i + 1;
  const st = t - T_SERIES;
  if (st < HYD_VOLS) return { n, s: 'skeleton', pct: 0, e: -1 };
  if (i === VOLS - 1) return { n, s: 'upcoming', pct: 0, e: -1 };
  const vt = st - HYD_VOLS;
  if (i === VOLS - 2) {
    // the newest volume is out but nobody has released it yet
    const e = vt - 3 * VOL_STAGGER;
    return { n, s: e >= 0 && e < 2600 ? 'searching' : 'missing', pct: 0, e };
  }
  const e = vt - i * VOL_STAGGER;
  if (e < 0) return { n, s: 'missing', pct: 0, e };
  if (e < V_QUEUED) return { n, s: 'searching', pct: 0, e };
  if (e < V_SEARCH) return { n, s: 'queued', pct: 0, e };
  if (e < V_SEARCH + V_DL) return { n, s: 'downloading', pct: Math.min(99, Math.round(((e - V_SEARCH) / V_DL) * 100)), e };
  if (e < V_SEARCH + V_DL + V_IMPORT) return { n, s: 'importing', pct: 100, e };
  return { n, s: 'owned', pct: 100, e };
}

export const SIZE_MIB = (n: number) => 380 + ((n * 37) % 90);
export const SPEED_MIB = (n: number) => 2.1 + ((n * 7) % 18) / 10;
