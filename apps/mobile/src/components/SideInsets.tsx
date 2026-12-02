import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Platform, View, useWindowDimensions, type ViewStyle } from 'react-native';
import {
  SafeAreaInsetsContext,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';

/**
 * Landscape side insets (Android's navigation bar on the right or left edge,
 * the iPhone notch / Dynamic Island side), applied once for the whole app.
 *
 * `SideInsetsRoot` pads its subtree by the real left/right safe-area insets and
 * re-provides the safe-area context with those two set to 0, so every screen,
 * header, tab bar and floating button below it already sits clear of the
 * system bars and nothing pads twice (`SafeAreaView` edges, `useSafeAreaInsets`
 * all read 0 there). Top and bottom are untouched.
 *
 * A native `Modal` (sheets, menus) is its own window and does not inherit the
 * padding, so it reads the window's real insets through `useWindowSideInsets`.
 */
interface Sides {
  left: number;
  right: number;
}

const WindowSides = createContext<Sides | null>(null);

/** The window's real left/right insets, even below a `SideInsetsRoot`. */
export function useWindowSideInsets(): Sides {
  const raw = useContext(WindowSides);
  const insets = useSafeAreaInsets();
  return raw ?? { left: insets.left, right: insets.right };
}

/** Style that pads a Modal's content by the window side insets. */
export function useModalSidePadding(): ViewStyle {
  const { left, right } = useWindowSideInsets();
  return { paddingLeft: left, paddingRight: right };
}

/**
 * Side padding for a screen presented as a native iOS modal (the Reader, the
 * Search overlay, the sign-in certificate prompt). Those cover the whole
 * window instead of living inside `SideInsetsRoot`'s padded wrapper, so on
 * iOS they pad by the real notch-side insets themselves. On Android a stack
 * screen is bounded to the navigator, which already pads, so this is empty.
 */
export function nativeModalSidePadding(os: string, sides: Sides): ViewStyle {
  if (os !== 'ios') return {};
  return { paddingLeft: sides.left, paddingRight: sides.right };
}

export function useNativeModalSidePadding(): ViewStyle {
  return nativeModalSidePadding(Platform.OS, useWindowSideInsets());
}

/**
 * iOS 27's foldable inner display (`951x669` landscape, sensor strip on the
 * right) can report its 84 pt sensor-strip inset on `top` (`top >= 64, left = 0,
 * right = 0`) when the root scene switches displays. No iPad (`top <= 25` in
 * landscape) or landscape iPhone (`top = 0`) ever reports `top >= 64` while
 * `width > height`; move that mis-rotated sensor-strip inset to `right`.
 */
export function normalizeFoldableInsets<
  T extends { top: number; bottom: number; left: number; right: number },
>(os: string, width: number, height: number, insets: T): T {
  if (
    os === 'ios' &&
    width > height &&
    insets.top >= 64 &&
    insets.left === 0 &&
    insets.right === 0
  ) {
    return { ...insets, top: 0, right: insets.top };
  }
  return insets;
}

export function SideInsetsRoot({ children }: { children: ReactNode }) {
  const t = useTokens();
  const rawInsets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const insets = normalizeFoldableInsets(Platform.OS, width, height, rawInsets);
  const { left, right } = insets;
  const sides = useMemo(() => ({ left, right }), [left, right]);
  const inner = useMemo(() => ({ ...insets, left: 0, right: 0 }), [insets]);
  return (
    <WindowSides.Provider value={sides}>
      <View
        testID="side-insets-root"
        style={{ flex: 1, paddingLeft: left, paddingRight: right, backgroundColor: t.bg }}
      >
        <SafeAreaInsetsContext.Provider value={inner}>{children}</SafeAreaInsetsContext.Provider>
      </View>
    </WindowSides.Provider>
  );
}

/**
 * A screen presented as a native iOS modal (the Reader, Search, the cert prompt)
 * covers the window, and UIKit does not lay the covered root view out again while it
 * is hidden: the root's safe-area insets, and the `WindowSides` taken from them, stay
 * as they were when the modal opened. A foldable that folds or unfolds under it (the
 * Duo's cover screen carries an 84 pt right inset, its inner screen none) would keep
 * the old padding. This gives the subtree a safe-area provider of its own (seeded with
 * what the window reports now) and makes `WindowSides` follow it, so
 * `useWindowSideInsets` / `useModalSidePadding` / `useNativeModalSidePadding` below
 * read the live values. Left/right are zeroed for the children (the screen pads once).
 * Android and non-modal paths pass through.
 */
export function OwnWindowInsets({ children }: { children: ReactNode }) {
  const outer = useSafeAreaInsets();
  const sides = useWindowSideInsets();
  const { width, height } = useWindowDimensions();
  if (Platform.OS !== 'ios') return <>{children}</>;
  const initialMetrics = {
    frame: { x: 0, y: 0, width, height },
    insets: { top: outer.top, bottom: outer.bottom, left: sides.left, right: sides.right },
  };
  return (
    <SafeAreaProvider initialMetrics={initialMetrics}>
      <MeasuredWindowSides>{children}</MeasuredWindowSides>
    </SafeAreaProvider>
  );
}

function MeasuredWindowSides({ children }: { children: ReactNode }) {
  const rawInsets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const insets = normalizeFoldableInsets(Platform.OS, width, height, rawInsets);
  const { left, right } = insets;
  const sides = useMemo(() => ({ left, right }), [left, right]);
  const inner = useMemo(() => ({ ...insets, left: 0, right: 0 }), [insets]);
  return (
    <WindowSides.Provider value={sides}>
      <SafeAreaInsetsContext.Provider value={inner}>{children}</SafeAreaInsetsContext.Provider>
    </WindowSides.Provider>
  );
}
