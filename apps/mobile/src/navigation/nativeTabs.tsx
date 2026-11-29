import { useEffect, type ComponentType, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused, type NavigationProp } from '@react-navigation/native';
import type {
  NativeBottomTabIcon,
  NativeBottomTabNavigationOptions,
} from '@react-navigation/bottom-tabs/unstable';
import { useKitPlatform, type KitTab } from '@/components/kit';
import { isIPhone } from '@/responsive/deviceKind';
import { reportNativeTabBottom } from '@/state/nativeTabInsetStore';
import { useNowPlaying } from '@/state/nowPlayingStore';
import { fonts } from '@/theme/typography';
import type { Tokens } from '@/theme/tokens';

type SFSymbolName = Extract<NativeBottomTabIcon, { type: 'sfSymbol' }>['name'];
import type { RootStackParamList, SearchScope } from './types';

/**
 * The real iOS tab bar (UITabBar, Liquid Glass on iOS 26) for iPhones, via
 * `@react-navigation/bottom-tabs/unstable` (react-native-screens native tabs).
 * Everything that is not an iPhone keeps the JS bars: Android's M3 bar, and the
 * drawn glass bar on iPad windows of phone size (Split View), so the navigator
 * type never changes while an app runs.
 */

/** True when the phone shell uses the native tab bar (an iPhone). */
export function useNativeShellTabs(): boolean {
  return useKitPlatform() === 'ios' && isIPhone();
}

/** First iOS major with the system bottom accessory (UITabAccessory) and the search role. */
export const NATIVE_ACCESSORY_MIN_IOS = 26;

/**
 * True when the system tab bar can host the mini player as its bottom accessory
 * (iOS 26+). Below that (the app supports iOS 16.4+) the shell docks the
 * mini player itself above the bar.
 */
export function nativeAccessorySupported(): boolean {
  return (
    Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= NATIVE_ACCESSORY_MIN_IOS
  );
}

/** True while the shell must draw the mini player above the native bar (iPhone below iOS 26). */
export function useNativeMiniOverlay(): boolean {
  const native = useNativeShellTabs();
  const miniVisible = useNowPlaying((s) => s.current !== null && !s.playerOpen);
  return native && miniVisible && !nativeAccessorySupported();
}

/** Route of the iOS 26 search-role tab: a button that opens the global Search. */
export const SEARCH_TAB_ROUTE = 'SearchTab';

/** The Search screen's starting scope follows the tab it is opened from. */
export function searchScopeForTab(tab: KitTab): SearchScope {
  return tab === 'discover' ? 'discover' : 'library';
}

const ROUTE_TO_SCOPE_TAB: Record<string, KitTab> = {
  Home: 'home',
  Library: 'library',
  Discover: 'discover',
  Settings: 'settings',
};

/** Tab-press handler of the search-role tab (the tab itself is never selected). */
export function openGlobalSearchFromTab(navigation: {
  getState: () => { routes: { name: string }[]; index: number };
  getParent: () => unknown;
}): void {
  const state = navigation.getState();
  const focused = state.routes[state.index]?.name ?? 'Home';
  const tab = ROUTE_TO_SCOPE_TAB[focused] ?? 'home';
  const parent = navigation.getParent() as NavigationProp<RootStackParamList> | undefined;
  parent?.navigate('Search', { scope: searchScopeForTab(tab) });
}

/** SF Symbol tab icon: outline when idle, filled when selected (Apple's convention). */
export function sfIcon(base: string, fillable = true) {
  return ({ focused }: { focused: boolean }): NativeBottomTabIcon => ({
    type: 'sfSymbol',
    // Names are SF Symbols (checked on device); the library types them as a closed union.
    name: (focused && fillable ? `${base}.fill` : base) as SFSymbolName,
  });
}

export interface NativeTabOptionsInput {
  t: Tokens;
  /** The bar is hidden (a screen asked, the Reader is up, or this is not the phone class). */
  hidden: boolean;
  /** Animate showing / hiding (off while the Reader's modal covers the window). */
  animateVisibility: boolean;
  /** The audiobook mini player's accessory renderer, or undefined when there is none. */
  accessory: NativeBottomTabNavigationOptions['bottomAccessory'];
}

/** Navigator-level options (they apply to the focused screen, as the view reads them there). */
export function nativeTabScreenOptions({
  t,
  hidden,
  animateVisibility,
  accessory,
}: NativeTabOptionsInput): NativeBottomTabNavigationOptions {
  return {
    headerShown: false,
    tabBarActiveTintColor: t.primary,
    tabBarLabelStyle: { fontFamily: fonts.sans.medium },
    tabBarStyle: { display: hidden ? 'none' : 'flex' },
    tabBarVisibilityAnimationEnabled: animateVisibility,
    // No auto-minimise: the design keeps the bar fixed (a one-line change to opt in).
    tabBarMinimizeBehavior: 'none',
    // Never the iPad-style sidebar, even on a Plus / Max in landscape.
    tabBarControllerMode: 'tabBar',
    // Clearance comes from the measured safe area (NativeTabScene), not from
    // UIKit adjusting whichever ScrollView happens to be first.
    overrideScrollViewContentInsetAdjustmentBehavior: false,
    ...(accessory ? { bottomAccessory: accessory } : null),
  };
}

/** Reports the bottom safe-area inset of a native tab's own view while that tab is focused. */
function NativeInsetReporter({ active }: { active: boolean }) {
  const { bottom } = useSafeAreaInsets();
  useEffect(() => {
    if (active) reportNativeTabBottom(bottom);
  }, [active, bottom]);
  return null;
}

/**
 * Wraps a tab's root screen so the native bar's inset can be measured: a nested
 * `SafeAreaProvider` on a full-size, touch-transparent view inside the tab's
 * UIKit view reports what UIKit reserves for the bar (and the accessory). The
 * screens themselves keep the shell's window insets and clear the bar through
 * `TabBarInsetProvider`, so nothing double-counts.
 */
export function withNativeTabScene<P extends object>(Screen: ComponentType<P>): ComponentType<P> {
  function NativeTabScene(props: P): ReactNode {
    const focused = useIsFocused();
    return (
      <View style={{ flex: 1 }}>
        <Screen {...props} />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <SafeAreaProvider>
            <NativeInsetReporter active={focused} />
          </SafeAreaProvider>
        </View>
      </View>
    );
  }
  NativeTabScene.displayName = `NativeTabScene(${Screen.displayName ?? Screen.name ?? 'Screen'})`;
  return NativeTabScene as ComponentType<P>;
}
