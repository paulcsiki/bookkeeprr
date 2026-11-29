/**
 * Fold posture model (spec: 2026-11-23-foldable-foundation-design.md).
 *
 * The layout class (`classFor`) comes from the window size alone. Posture is the
 * optional refinement a native source can add on Android foldables: where the
 * hinge is, and whether the device is half-opened (tabletop / book). Without a
 * source every function here degrades to "flat, fold line at the window centre".
 */
import type { LayoutClass } from './breakpoints';

export type FoldPosture = 'flat' | 'tabletop' | 'book';
export type FoldOrientation = 'vertical' | 'horizontal';

/** Hinge rectangle in dp, window coordinates (mirrors an Android `Rect`). */
export interface FoldBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What a native source reports (Jetpack WindowManager `FoldingFeature`), or `null` for none. */
export interface FoldRaw {
  state: 'FLAT' | 'HALF_OPENED';
  /** Direction of the hinge line: a VERTICAL hinge splits the screen left / right. */
  orientation: 'HORIZONTAL' | 'VERTICAL';
  bounds: FoldBounds;
  isSeparating: boolean;
  occlusionType: 'NONE' | 'FULL';
}

export interface FoldInfo {
  posture: FoldPosture;
  /** Half-opened with a horizontal hinge, on the unfolded screen. */
  tabletop: boolean;
  /** Half-opened with a vertical hinge, on the unfolded screen. */
  book: boolean;
  /** Direction of the fold line; `null` when there is no signal (assume vertical). */
  orientation: FoldOrientation | null;
  /** The hinge rectangle; `null` when there is no signal. */
  bounds: FoldBounds | null;
  /** dp the hinge hides (0 unless the hinge occludes the screen). */
  hingeGap: number;
  /** Window x of a vertical fold line; the window centre when unknown, `null` off the unfolded screen. */
  lineX: number | null;
  /** Window y of a horizontal fold line; the window centre when unknown, `null` off the unfolded screen. */
  lineY: number | null;
  source: 'forced' | 'native' | 'none';
}

export const NO_FOLD: FoldInfo = {
  posture: 'flat',
  tabletop: false,
  book: false,
  orientation: null,
  bounds: null,
  hingeGap: 0,
  lineX: null,
  lineY: null,
  source: 'none',
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Defensive parse of a native payload; anything malformed is "no signal". */
export function parseFoldingFeature(input: unknown): FoldRaw | null {
  if (!isRecord(input)) return null;
  const { state, orientation, bounds, isSeparating, occlusionType } = input;
  if (state !== 'FLAT' && state !== 'HALF_OPENED') return null;
  if (orientation !== 'HORIZONTAL' && orientation !== 'VERTICAL') return null;
  if (!isRecord(bounds)) return null;
  const { left, top, right, bottom } = bounds;
  if (!finite(left) || !finite(top) || !finite(right) || !finite(bottom)) return null;
  if (right < left || bottom < top) return null;
  return {
    state,
    orientation,
    bounds: { left, top, right, bottom },
    isSeparating: isSeparating === true,
    occlusionType: occlusionType === 'FULL' ? 'FULL' : 'NONE',
  };
}

/** Half-opened + horizontal hinge is tabletop, half-opened + vertical hinge is book. */
export function postureOf(raw: FoldRaw | null): FoldPosture {
  if (!raw || raw.state !== 'HALF_OPENED') return 'flat';
  return raw.orientation === 'HORIZONTAL' ? 'tabletop' : 'book';
}

/** The raw feature the forced flag stands for (a hinge through the window centre). */
function forcedRaw(forced: string, width: number, height: number): FoldRaw | null {
  if (forced === 'tabletop') {
    return {
      state: 'HALF_OPENED',
      orientation: 'HORIZONTAL',
      bounds: { left: 0, top: height / 2, right: width, bottom: height / 2 },
      isSeparating: true,
      occlusionType: 'NONE',
    };
  }
  if (forced === 'book') {
    return {
      state: 'HALF_OPENED',
      orientation: 'VERTICAL',
      bounds: { left: width / 2, top: 0, right: width / 2, bottom: height },
      isSeparating: true,
      occlusionType: 'NONE',
    };
  }
  return null;
}

/**
 * A hinge line belongs to this window only if it spans it: a horizontal line runs
 * about the window's width, a vertical one about its height (3-button navigation can
 * take a tenth of the height off the window). During a fold the native source can
 * still describe the screen the window just left (a "half open, horizontal" line 466 dp
 * across a 951 dp window, say); acting on it would flash the tabletop layout.
 */
export function spansWindow(raw: FoldRaw, win: { width: number; height: number }): boolean {
  const { left, top, right, bottom } = raw.bounds;
  if (raw.orientation === 'HORIZONTAL') {
    const extent = right - left;
    return extent >= win.width * 0.9 && extent <= win.width * 1.1;
  }
  const extent = bottom - top;
  return extent >= win.height * 0.8 && extent <= win.height * 1.2;
}

/**
 * Resolves what the fold looks like for this window. Only the unfolded class has
 * a fold line; the forced flag (`EXPO_PUBLIC_MOBILE_E2E_FORCE_POSTURE`:
 * `flat` | `tabletop` | `book`) overrides the native source.
 */
export function resolveFold(
  raw: FoldRaw | null,
  layout: { class: LayoutClass; width: number; height: number },
  forced?: string,
): FoldInfo {
  if (layout.class !== 'foldable-unfolded') return NO_FOLD;
  const isForced = forced === 'flat' || forced === 'tabletop' || forced === 'book';
  const feature = isForced
    ? forcedRaw(forced, layout.width, layout.height)
    : raw && spansWindow(raw, layout)
      ? raw
      : null;
  const source: FoldInfo['source'] = isForced ? 'forced' : feature ? 'native' : 'none';
  const posture = postureOf(feature);
  const vertical = feature ? feature.orientation === 'VERTICAL' : true;
  const bounds = feature ? feature.bounds : null;
  const occluding = feature?.occlusionType === 'FULL' && bounds !== null;
  const hingeGap =
    occluding && bounds ? (vertical ? bounds.right - bounds.left : bounds.bottom - bounds.top) : 0;
  return {
    posture,
    tabletop: posture === 'tabletop',
    book: posture === 'book',
    orientation: feature ? (vertical ? 'vertical' : 'horizontal') : null,
    bounds,
    hingeGap,
    lineX: feature && vertical && bounds ? (bounds.left + bounds.right) / 2 : layout.width / 2,
    lineY: feature && !vertical && bounds ? (bounds.top + bounds.bottom) / 2 : layout.height / 2,
    source,
  };
}

/**
 * Cuts a frame into two panes at a fold line. `frameStart` / `frameLength` are the
 * frame's extent along the axis in window coordinates, `line` the fold's centre
 * on the same axis. Returns `null` when the line is not inside the frame (the
 * caller falls back to equal flex).
 */
export function splitExtents(
  frameStart: number,
  frameLength: number,
  line: number,
  gap: number,
): { first: number; gap: number; second: number } | null {
  const half = gap / 2;
  const first = line - half - frameStart;
  const second = frameStart + frameLength - (line + half);
  if (!(first > 0) || !(second > 0)) return null;
  return { first, gap, second };
}
