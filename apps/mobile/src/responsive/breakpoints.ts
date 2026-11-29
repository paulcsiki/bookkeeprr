/**
 * Layout classes (spec: 2026-11-23-mobile-tablet-foundation-design.md).
 *
 *   phone              compact window: phone shell, bottom sheets, one column.
 *   tablet             iPad / Android tablet: tablet shell (top tab bar, sidebar or rail).
 *   foldable-unfolded  a book-style foldable's inner screen: tablet-style chrome,
 *                      two panes split exactly at the fold, 700px breakpoint.
 *
 * The class follows the WINDOW size, never the device model. A folded cover
 * screen (390 wide) is simply `phone`.
 */
export type LayoutClass = 'phone' | 'tablet' | 'foldable-unfolded';

export const BREAKPOINTS = {
  /** Windows whose shortest side is below this are `phone` (the classic sw600 rule). */
  tabletMinShortSide: 600,
  /** Near-square windows (long / short <= this) are an unfolded foldable. */
  foldableMaxAspect: 1.3,
  /** Tablets: two-pane / multi-column layouts from this width; below it, one column. */
  tabletTwoPaneMinWidth: 900,
  /** Unfolded foldables: two panes (split 50/50 at the fold) from this width. */
  foldableTwoPaneMinWidth: 700,
  /** The sidebar docks beside the content from this width, below it it overlays. */
  wideMinWidth: 900,
} as const;

// Shared max width for the left-aligned detail-hero poster on tablet. The
// full-bleed `flush` hero used on phones balloons to fill a wide pane, so on
// tablet both series/collection detail screens cap the poster at this width and
// align it to the start of the pane. Single source of truth for both screens.
export const DETAIL_HERO_MAX_WIDTH = 340;

/**
 * Classifies a window. Uses the shortest side so rotating a phone never turns
 * it into a tablet (and never remounts the shell or closes a sheet), and the
 * aspect ratio to tell a near-square foldable inner screen from a tablet.
 * `hinge` is true while the native fold source reports a hinge on this window
 * (a flat or half-open book foldable): a tablet-sized window with a hinge is an
 * unfolded foldable whatever its aspect (the iPhone Duo's inner screen is
 * 951 x 669 pt, ratio 1.42). Folded, the source reports nothing and the cover
 * screen is a phone by size.
 */
export function classFor(width: number, height: number, hinge = false): LayoutClass {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  if (short < BREAKPOINTS.tabletMinShortSide) return 'phone';
  if (hinge) return 'foldable-unfolded';
  return long / short <= BREAKPOINTS.foldableMaxAspect ? 'foldable-unfolded' : 'tablet';
}

/** Two-pane layouts allowed: tablets from 900 wide, unfolded foldables from 700. */
export function twoPaneFor(cls: LayoutClass, width: number): boolean {
  if (cls === 'phone') return false;
  return (
    width >=
    (cls === 'foldable-unfolded'
      ? BREAKPOINTS.foldableTwoPaneMinWidth
      : BREAKPOINTS.tabletTwoPaneMinWidth)
  );
}

/** Wide enough for the sidebar to dock beside the content. */
export function wideFor(cls: LayoutClass, width: number): boolean {
  return cls !== 'phone' && width >= BREAKPOINTS.wideMinWidth;
}
