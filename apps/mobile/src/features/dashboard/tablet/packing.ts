// Row packing for the tablet dashboard: the same rules as the web dashboard
// (rows of one or two widgets) and the MagicPath tablet Home. Pure.

import type { WidgetId } from '@/api/schemas';

export type Span = 'full' | 'wide' | 'rail';

export const WIDGET_SPAN: Record<WidgetId, Span> = {
  continue: 'full',
  personal: 'wide',
  goals: 'rail',
  leaderboard: 'wide',
  format: 'rail',
  feed: 'wide',
  releases: 'rail',
  server: 'full',
  recent: 'full',
};

/** Content width from which a row of two sits side by side; below it everything stacks. */
export const PAIR_MIN_WIDTH = 700;
/** Shared height of a paired row; whatever does not fit scrolls inside its card. */
export const PAIRED_HEIGHT = 344;
export const ROW_GAP = 16;

/** Packs ordered widget ids into rows of one or two (full-width widgets always sit alone). */
export function packRows(order: readonly WidgetId[]): WidgetId[][] {
  const rows: WidgetId[][] = [];
  let i = 0;
  while (i < order.length) {
    const a = order[i]!;
    if (WIDGET_SPAN[a] === 'full') {
      rows.push([a]);
      i += 1;
      continue;
    }
    const b = order[i + 1];
    if (b && WIDGET_SPAN[b] !== 'full') {
      rows.push([a, b]);
      i += 2;
    } else {
      rows.push([a]);
      i += 1;
    }
  }
  return rows;
}

/** Flex weights of a pair: wide + rail is 1.6 : 1 (either way round), otherwise even. */
export function rowWeights(a: WidgetId, b: WidgetId): [number, number] {
  const sa = WIDGET_SPAN[a];
  const sb = WIDGET_SPAN[b];
  if (sa === 'wide' && sb === 'rail') return [1.6, 1];
  if (sa === 'rail' && sb === 'wide') return [1, 1.6];
  return [1, 1];
}

/** Pixel widths of the two cells of a pair inside a row `width` wide. */
export function pairWidths(a: WidgetId, b: WidgetId, width: number): [number, number] {
  const [wa, wb] = rowWeights(a, b);
  const usable = Math.max(0, width - ROW_GAP);
  const first = Math.floor((usable * wa) / (wa + wb));
  return [first, usable - first];
}
