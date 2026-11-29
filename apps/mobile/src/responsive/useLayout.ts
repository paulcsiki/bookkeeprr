import { useEffect } from 'react';
import { Dimensions, useWindowDimensions } from 'react-native';
import { isIPhone } from './deviceKind';
import { classFor, twoPaneFor, wideFor, type LayoutClass } from './breakpoints';
import { attachFoldSource } from './foldSource';
import { useFoldStore } from './foldStore';

export interface LayoutInfo {
  class: LayoutClass;
  width: number;
  height: number;
  /** Tablet-style chrome and gutters: tablet or unfolded foldable (not `phone`). */
  isTablet: boolean;
  /** Two-pane / multi-column layouts allowed (tablet >= 900 wide, unfolded >= 700). */
  twoPane: boolean;
  /**
   * @deprecated Alias of `twoPane` (the name predates the tablet wave: it used
   * to mean "width >= 900"). New code reads `twoPane`.
   */
  isLandscape: boolean;
  /** >= 900 wide: the sidebar docks beside the content instead of overlaying it. */
  wide: boolean;
  /** Unfolded foldable: two panes are exactly 50% / 50%, split at the fold. */
  splitAtFold: boolean;
}

/**
 * Pure resolution behind `useLayout`: classifies the window (see `classFor`),
 * unless a forced class is given (the phone-sized e2e simulators).
 */
export function resolveLayout(
  width: number,
  height: number,
  forced?: string,
  barsHeight = 0,
  hinge = false,
): LayoutInfo {
  let cls: LayoutClass;
  let twoPane: boolean;
  let wide: boolean;
  if (forced === 'tablet-portrait' || forced === 'tablet-landscape') {
    cls = 'tablet';
    twoPane = forced === 'tablet-landscape';
    wide = twoPane;
  } else if (forced === 'foldable-unfolded') {
    cls = 'foldable-unfolded';
    twoPane = true;
    wide = false;
  } else {
    cls = classFor(width, height + barsHeight, hinge);
    twoPane = twoPaneFor(cls, width);
    wide = wideFor(cls, width);
  }
  return {
    class: cls,
    width,
    height,
    isTablet: cls !== 'phone',
    twoPane,
    isLandscape: twoPane,
    wide,
    splitAtFold: cls === 'foldable-unfolded',
  };
}

/** The most a system bar (3-button navigation, status bar) is allowed to add back. */
const MAX_BARS_DP = 120;

/**
 * Height the system bars take from a window that spans the whole screen width.
 * An unfolded foldable in landscape is 841 x 701 dp; with 3-button navigation
 * the app window is about 841 x 613 dp, an aspect over 1.3 that would class it
 * as a tablet (one pane, no fold split). The class is decided on the window plus
 * these bars; layout sizes stay the window's. Zero in split screen (the window
 * no longer spans the screen) and when the sizes are not trustworthy.
 */
export function systemBarsHeight(
  win: { width: number; height: number },
  screen: { width: number; height: number },
): number {
  const gap = screen.height - win.height;
  if (Math.abs(screen.width - win.width) > 1) return 0;
  return gap > 0 && gap <= MAX_BARS_DP ? gap : 0;
}

/**
 * The one layout hook. Shortest side below 600 is `phone` whatever the
 * orientation, near-square windows are `foldable-unfolded`, everything else
 * `tablet`. `EXPO_PUBLIC_MOBILE_E2E_FORCE_TABLET` forces a class for the
 * phone-sized e2e simulators: `tablet-portrait` (one column),
 * `tablet-landscape` (two panes), `foldable-unfolded` (two panes at the fold).
 */
export function useLayout(): LayoutInfo {
  const { width, height } = useWindowDimensions();
  const bars = systemBarsHeight({ width, height }, Dimensions.get('screen'));
  // The class itself depends on the hinge (a book foldable whose inner screen is
  // not near-square), so the fold source is listened to from here, not only
  // from the posture hook of an already-unfolded screen.
  useEffect(() => attachFoldSource(), []);
  const reported = useFoldStore((s) => s.raw !== null);
  // On iOS a window of tablet size on anything but an iPad can only be the iPhone Duo's
  // inner screen (951 x 669 pt): class it foldable without waiting for the hinge, so a
  // cold start does not flash the tablet layout and copy, and a fold does not flip the
  // class twice (phone -> tablet -> foldable).
  const hinge = reported || isIPhone();
  return resolveLayout(width, height, process.env.EXPO_PUBLIC_MOBILE_E2E_FORCE_TABLET, bars, hinge);
}

/** Sugar for `useLayout().class`. */
export function useLayoutClass(): LayoutClass {
  return useLayout().class;
}
