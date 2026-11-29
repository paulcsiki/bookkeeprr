/**
 * Pure audiobook chapter helpers for the player, the chapter list and the mini
 * player. Chapters are `{ title, sec }` starts on the whole-book timeline.
 */

export interface AudioChapter {
  title: string;
  sec: number;
}

/** Index of the chapter playing at `sec` (the last start at or before it). */
export function chapterIndexAt(chapters: readonly AudioChapter[], sec: number): number {
  let idx = 0;
  for (let i = 0; i < chapters.length; i++) {
    if (sec >= (chapters[i]?.sec ?? 0)) idx = i;
  }
  return idx;
}

/** Start and length of chapter `i` (the last one runs to `totalSec`). */
export function chapterBounds(
  chapters: readonly AudioChapter[],
  i: number,
  totalSec: number,
): { start: number; len: number } {
  const start = chapters[i]?.sec ?? 0;
  const end = chapters[i + 1]?.sec ?? totalSec;
  return { start, len: Math.max(0, end - start) };
}

/** `m:ss` / `h:mm:ss` for a duration, rounded down. */
export function mmss(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** `16h 10m` / `42m` for a long duration. */
export function hoursMinutes(sec: number): string {
  const total = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) / 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Playback speeds the speed pill cycles through (mock). */
export const SPEEDS = [0.8, 1, 1.2, 1.5, 1.75, 2] as const;

/** The speed after `rate`: the next listed one above it, wrapping around. */
export function nextSpeed(rate: number): number {
  const higher = SPEEDS.find((s) => s > rate + 1e-6);
  return higher ?? SPEEDS[0];
}

/** Sleep timer choices: minutes, or the end of the current chapter. */
export type SleepChoice = number | 'chapter' | null;
export const SLEEP_CHOICES: { label: string; value: SleepChoice }[] = [
  { label: 'Off', value: null },
  { label: '5m', value: 5 },
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '45m', value: 45 },
  { label: '60m', value: 60 },
  { label: 'End of chapter', value: 'chapter' },
];
