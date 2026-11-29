import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { splitExtents } from './fold';
import { useFoldMorphing } from './FoldTransition';
import { useFoldPosture } from './useFoldPosture';
import { useLayout } from './useLayout';

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A view's frame in window coordinates (the fold line is expressed in them).
 * `measureInWindow` includes the settle animation's scale, which would put the
 * cut a few dp off, so nothing is measured while the settle runs; the frame is
 * measured again when it ends.
 */
function useWindowFrame() {
  const morphing = useFoldMorphing();
  const ref = useRef<View>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const measure = useCallback(() => {
    ref.current?.measureInWindow((x, y, width, height) => {
      setFrame((prev) =>
        prev && prev.x === x && prev.y === y && prev.width === width && prev.height === height
          ? prev
          : { x, y, width, height },
      );
    });
  }, []);
  const onLayout = useCallback(
    (_e: LayoutChangeEvent) => {
      if (!morphing) measure();
    },
    [measure, morphing],
  );
  // The settle just ended: its scale is gone, measure the real frame.
  const wasMorphing = useRef(false);
  useEffect(() => {
    if (wasMorphing.current && !morphing) measure();
    wasMorphing.current = morphing;
  }, [morphing, measure]);
  return { ref, onLayout, frame };
}

interface SplitProps {
  testID?: string | undefined;
  /** Divider line between the panes (when the hinge leaves no gap). Default true. */
  divider?: boolean | undefined;
}

interface FoldSplitProps extends SplitProps {
  left: ReactNode;
  right: ReactNode;
  /** Flex of the panes when NOT split at the fold (tablet). Default 1 / 1.4. */
  leftFlex?: number;
  rightFlex?: number;
  leftStyle?: StyleProp<ViewStyle>;
  rightStyle?: StyleProp<ViewStyle>;
}

/**
 * The two-pane frame (spec: 2026-11-23-foldable-foundation-design.md).
 *
 * `splitAtFold` (unfolded foldable): the panes are cut exactly at the fold line
 * (the native hinge when known, else the window centre), measured in window
 * space so a rail beside the content does not shift the cut. A hinge that
 * occludes leaves a gap between the panes. Each pane clears the horizontal
 * safe-area inset that faces the fold. Equal flex until measured.
 * Tablet: the classic master / detail ratio (`leftFlex` 1, `rightFlex` 1.4).
 * One element path in every state: switching never remounts the panes.
 * testIDs: `${testID}`, `${testID}-left`, `${testID}-right`, `${testID}-hinge`.
 */
export function FoldSplit({
  left,
  right,
  leftFlex = 1,
  rightFlex = 1.4,
  leftStyle,
  rightStyle,
  divider = true,
  testID,
}: FoldSplitProps) {
  const t = useTokens();
  const { splitAtFold } = useLayout();
  const fold = useFoldPosture();
  const insets = useSafeAreaInsets();
  const { ref, onLayout, frame } = useWindowFrame();
  const cut =
    splitAtFold && frame && fold.lineX !== null
      ? splitExtents(frame.x, frame.width, fold.lineX, fold.hingeGap)
      : null;
  const leftInsets = splitAtFold ? { ...insets, right: 0 } : insets;
  const rightInsets = splitAtFold ? { ...insets, left: 0 } : insets;
  const hingeGap = cut?.gap ?? 0;
  const paneFlex = (flex: number) => (splitAtFold ? 1 : flex);
  const id = (suffix: string) => (testID ? `${testID}-${suffix}` : undefined);
  return (
    <View
      ref={ref}
      onLayout={onLayout}
      testID={testID}
      style={{ flex: 1, flexDirection: 'row', minWidth: 0 }}
    >
      <View
        testID={id('left')}
        style={[
          cut ? { width: cut.first, flexGrow: 0, flexShrink: 0 } : { flex: paneFlex(leftFlex) },
          {
            minWidth: 0,
            borderRightWidth: divider && hingeGap === 0 ? 1 : 0,
            borderRightColor: t.border,
          },
          leftStyle,
        ]}
      >
        <SafeAreaInsetsContext.Provider value={leftInsets}>{left}</SafeAreaInsetsContext.Provider>
      </View>
      {hingeGap > 0 ? <View testID={id('hinge')} style={{ width: hingeGap }} /> : null}
      <View
        testID={id('right')}
        style={[{ flex: cut ? 1 : paneFlex(rightFlex), minWidth: 0 }, rightStyle]}
      >
        <SafeAreaInsetsContext.Provider value={rightInsets}>{right}</SafeAreaInsetsContext.Provider>
      </View>
    </View>
  );
}

interface TabletopSplitProps extends SplitProps {
  top: ReactNode;
  bottom: ReactNode;
  topStyle?: StyleProp<ViewStyle>;
  bottomStyle?: StyleProp<ViewStyle>;
}

/**
 * Tabletop posture: media above the fold, controls below (the QR scanner).
 * Cut at the horizontal fold line (hinge bounds, else the window centre),
 * equal halves until measured. The top pane clears the bottom inset, the
 * bottom pane the top inset. testIDs: `${testID}`, `-top`, `-bottom`, `-hinge`.
 */
export function TabletopSplit({ top, bottom, topStyle, bottomStyle, testID }: TabletopSplitProps) {
  const fold = useFoldPosture();
  const insets = useSafeAreaInsets();
  const { ref, onLayout, frame } = useWindowFrame();
  const cut =
    frame && fold.lineY !== null
      ? splitExtents(frame.y, frame.height, fold.lineY, fold.hingeGap)
      : null;
  const hingeGap = cut?.gap ?? 0;
  const id = (suffix: string) => (testID ? `${testID}-${suffix}` : undefined);
  return (
    <View ref={ref} onLayout={onLayout} testID={testID} style={{ flex: 1, minHeight: 0 }}>
      <View
        testID={id('top')}
        style={[
          cut ? { height: cut.first, flexGrow: 0, flexShrink: 0 } : { flex: 1 },
          { minHeight: 0 },
          topStyle,
        ]}
      >
        <SafeAreaInsetsContext.Provider value={{ ...insets, bottom: 0 }}>
          {top}
        </SafeAreaInsetsContext.Provider>
      </View>
      {hingeGap > 0 ? <View testID={id('hinge')} style={{ height: hingeGap }} /> : null}
      <View testID={id('bottom')} style={[{ flex: 1, minHeight: 0 }, bottomStyle]}>
        <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
          {bottom}
        </SafeAreaInsetsContext.Provider>
      </View>
    </View>
  );
}
