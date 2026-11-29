/**
 * Pure tap-zone + paging helpers for the comics reader. No DOM, no React —
 * safe to unit-test in a node environment. The component wires these to touch
 * coordinates and gesture events; the math lives here so it stays testable.
 *
 * Ported verbatim from the web reader (`apps/web/src/components/reader/lib/
 * comics-nav.ts`) to keep web/mobile parity; the web unit test vectors are
 * mirrored under `tests/unit/reader/comics-nav.test.ts`.
 */

/** Center dead-zone bounds (fraction of width). A tap inside toggles chrome. */
const CENTER_LO = 0.32;
const CENTER_HI = 0.68;

export type TapAction = 'forward' | 'back' | 'toggle';

/**
 * Resolve a horizontal tap into a paging action.
 *
 * `relX` is the tap's x-fraction across the page (0 = left edge, 1 = right).
 * The center band (`CENTER_LO`..`CENTER_HI`) toggles chrome. Otherwise the edge
 * tapped maps to forward/back through the reading direction: in LTR the right
 * edge advances; in RTL the left edge advances.
 */
export function tapAction(relX: number, rtl: boolean): TapAction {
  if (relX > CENTER_LO && relX < CENTER_HI) return 'toggle';
  const tappedRight = relX >= CENTER_HI;
  const forward = rtl ? !tappedRight : tappedRight;
  return forward ? 'forward' : 'back';
}

function clampIndex(idx: number, count: number): number {
  if (count <= 0) return 0;
  if (idx < 0) return 0;
  if (idx > count - 1) return count - 1;
  return idx;
}

/** Advance `idx` by `step` pages, clamped to the document. */
export function nextIndex(idx: number, count: number, step: number): number {
  return clampIndex(idx + step, count);
}

/** Retreat `idx` by `step` pages, clamped to the document. */
export function prevIndex(idx: number, count: number, step: number): number {
  return clampIndex(idx - step, count);
}

/**
 * The page pair shown in a two-up spread, ordered for the reading direction.
 * LTR shows `[idx, idx+1]` (left→right); RTL shows `[idx+1, idx]` so the
 * higher-numbered page sits on the right. The caller filters out-of-range
 * indices before rendering.
 */
export function pagePair(idx: number, rtl: boolean): [number, number] {
  return rtl ? [idx + 1, idx] : [idx, idx + 1];
}

/**
 * The page groups of a two-page spread view, in reading order. With
 * `coverAlone` the first page sits on its own and facing pages pair from page
 * 1 (`[0] [1,2] [3,4] ...`); otherwise from page 0. A trailing odd page is
 * alone. Ported from the web reader so both pair the same facing pages.
 */
export function spreadPairs(count: number, coverAlone: boolean): number[][] {
  const out: number[][] = [];
  if (count <= 0) return out;
  let p = 0;
  if (coverAlone) {
    out.push([0]);
    p = 1;
  }
  for (; p < count; p += 2) out.push(p + 1 < count ? [p, p + 1] : [p]);
  return out;
}

/** Index of the pair containing page `idx` (clamped to the pair list). */
export function pairIndexOf(pairs: number[][], idx: number): number {
  const i = pairs.findIndex((pair) => pair.includes(idx));
  if (i !== -1) return i;
  return idx < 0 ? 0 : Math.max(0, pairs.length - 1);
}

/**
 * Where each page of a visible spread sits inside its half of the stage, so
 * the two pages meet at the gutter: the left-hand page hugs the right edge of
 * its slot and the right-hand page hugs the left edge. A lone page is centred.
 * `slot` is the on-screen position (0 = left), not the reading order.
 */
export function spreadSlotJustify(
  slot: number,
  shown: number,
): 'flex-end' | 'flex-start' | 'center' {
  if (shown < 2) return 'center';
  return slot === 0 ? 'flex-end' : 'flex-start';
}

/** The on-screen (left to right) order of a spread's pages for a direction. */
export function spreadOnScreen(pair: number[], rtl: boolean): number[] {
  return rtl ? [...pair].reverse() : [...pair];
}

/**
 * Which half of the stage holds a lone page when a hinge occludes the middle
 * (an unfolded foldable), so it never straddles the hinge. The cover sits on
 * the facing side (right in left-to-right, left in right-to-left); a trailing
 * odd page stays where it would have paired (left in LTR, right in RTL).
 */
export function loneSpreadHalf(page: number, rtl: boolean): 'left' | 'right' {
  if (page === 0) return rtl ? 'left' : 'right';
  return rtl ? 'right' : 'left';
}
