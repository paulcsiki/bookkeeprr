/**
 * Pure helpers deciding whether a saved bookmark marks "the place on screen",
 * per format. No DOM, no React.
 */

import type { ReaderBookmark } from '@bookkeeprr/types';

type Matcher = (b: ReaderBookmark) => boolean;

/** Paged formats (comics, PDF): any of the 0-based pages on screen. */
export function matchesPages(pages: number[]): Matcher {
  return (b) => b.locator !== null && 'page' in b.locator && pages.includes(b.locator.page);
}

/** EPUB (iframe renderer): same spine item and page within it. */
export function matchesSpinePage(spineIdx: number, pageInItem: number): Matcher {
  return (b) =>
    b.locator !== null &&
    'spineIdx' in b.locator &&
    b.locator.spineIdx === spineIdx &&
    Math.round(b.locator.pageInItem) === Math.round(pageInItem);
}

/**
 * Position-addressed formats (foliate fraction, audio seconds): within
 * `tolerance` of the current 0..1 position.
 */
export function matchesNear(position: number, tolerance: number): Matcher {
  return (b) => Math.abs(b.position - position) <= tolerance;
}

/** `h:mm:ss` / `m:ss` for a seconds offset. */
export function clockLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
