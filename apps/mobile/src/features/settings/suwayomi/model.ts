// Pure rules of the Suwayomi settings and links pages.

import type { SuwayomiLinkItem, SuwayomiSource } from '@/api/schemas/suwayomi';
import type { ContentType } from '@/api/schemas';

/** Proposals at or above this score count as confident (bulk confirm, green badge). */
export const CONFIDENT_SCORE = 0.9;

/** "97% match" from a 0..1 score; null for a manual pick. */
export const scorePercent = (score: number | null): number | null =>
  score === null ? null : Math.round(score * 100);

/** Proposed links that can be confirmed in one go (no volume/chapter question open). */
export const confidentLinks = (proposed: readonly SuwayomiLinkItem[]): SuwayomiLinkItem[] =>
  proposed.filter((l) => (l.score ?? 0) >= CONFIDENT_SCORE && !l.needsGranularityChoice);

/** '' -> ok without a value; a number >= 0 -> ok; anything else -> not ok. */
export function parseThrough(raw: string): { ok: boolean; value?: number } {
  const t = raw.trim().replace(',', '.');
  if (t === '') return { ok: true };
  if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false };
  return { ok: true, value: Number(t) };
}

export interface PreferredSource {
  id: string;
  name: string;
}

/**
 * Rows of the preferred-sources list: the chosen ones first, in priority order
 * (named after the installed source when it is still there), then the other
 * installed ones, off. The built-in Local source (id "0") is never shown.
 */
export function sourceRows(
  preferred: readonly PreferredSource[],
  installed: readonly SuwayomiSource[] | undefined,
): { id: string; name: string; lang: string | null; nsfw: boolean; on: boolean; index: number }[] {
  const visible = (installed ?? []).filter((s) => s.id !== '0');
  const byId = new Map(visible.map((s) => [s.id, s]));
  const chosen = preferred.filter((p) => p.id !== '0');
  const chosenIds = new Set(chosen.map((p) => p.id));
  return [
    ...chosen.map((p, index) => {
      const src = byId.get(p.id);
      return {
        id: p.id,
        name: src?.displayName ?? p.name,
        lang: src?.lang ?? null,
        nsfw: src?.isNsfw ?? false,
        on: true,
        index,
      };
    }),
    ...visible
      .filter((s) => !chosenIds.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.displayName,
        lang: s.lang,
        nsfw: s.isNsfw,
        on: false,
        index: -1,
      })),
  ];
}

/** Move the preferred source at `index` one place up (-1) or down (+1). */
export function moveSource<T>(order: readonly T[], index: number, dir: -1 | 1): T[] {
  const next = order.slice();
  const j = index + dir;
  if (index < 0 || j < 0 || j >= next.length) return next;
  [next[index], next[j]] = [next[j]!, next[index]!];
  return next;
}

/** The link sheet's source chips: preferred first (saved order), then the rest installed. */
export function linkSourceOptions(
  preferred: readonly PreferredSource[],
  installed: readonly SuwayomiSource[] | undefined,
): PreferredSource[] {
  const visible = (installed ?? []).filter((s) => s.id !== '0');
  const byId = new Map(visible.map((s) => [s.id, s]));
  const pref = preferred.filter((p) => p.id !== '0');
  const prefIds = new Set(pref.map((p) => p.id));
  return [
    ...pref.map((p) => ({ id: p.id, name: byId.get(p.id)?.displayName ?? p.name })),
    ...visible.filter((s) => !prefIds.has(s.id)).map((s) => ({ id: s.id, name: s.displayName })),
  ];
}

export const ORIGIN = (url: string): string | null => {
  try {
    return new URL(url.trim()).origin;
  } catch {
    return null;
  }
};

/** Series type words for the link cards (the API says light_novel / audiobook). */
export function kitType(t: string): ContentType {
  if (t === 'light_novel') return 'novel';
  if (t === 'audiobook') return 'audio';
  return t as ContentType;
}
