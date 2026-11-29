import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import type { NavigationProp } from '@react-navigation/native';
import { TabBar, iosTabBarOverlay, useKitPlatform, type KitTab } from '@/components/kit';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import { useTokens } from '@/theme/ThemeProvider';
import type { AppTabsParamList, RootStackParamList } from './types';
import { isReaderFocused, type FocusPathState } from './focus';
import { useShellTabBarStore } from '@/state/shellTabBarStore';
import { searchScopeForTab } from './nativeTabs';

export { searchScopeForTab };

const ROUTE_TO_TAB: Record<keyof AppTabsParamList, KitTab> = {
  Home: 'home',
  Library: 'library',
  Discover: 'discover',
  Settings: 'settings',
};
const TAB_TO_ROUTE: Record<KitTab, keyof AppTabsParamList> = {
  home: 'Home',
  library: 'Library',
  discover: 'Discover',
  settings: 'Settings',
};

/** True while the software keyboard is up (Android only; iOS never hides the bar). */
function useKeyboardVisible(enabled: boolean): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const show = Keyboard.addListener('keyboardDidShow', () => setVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);
  return enabled && visible;
}

/**
 * The phone shell's tab bar: the kit `TabBar` wired to the bottom-tab
 * navigator.
 * iOS: floating glass capsule (Home, Library, Discover, Settings) plus the
 *   round Search button, which opens the global Search screen in the scope of
 *   the current tab.
 * Android: M3 navigation bar; search lives in each screen's top search bar.
 *   Hidden while the keyboard is up (it would otherwise ride above it).
 * Hidden while the Reader is focused (on Android only a bottom safe-area
 * spacer remains, since its fullScreenModal does not cover the window).
 * `accessory` (the audiobook mini player) docks just above the bar: in flow on
 * Android, floating above the glass capsule on iOS. It hides with the bar.
 * Re-tapping the focused tab emits `tabPress`, which pops its stack to the top.
 */
export function ShellTabBar({
  state,
  navigation,
  accessory,
}: BottomTabBarProps & { accessory?: ReactNode }) {
  const android = useKitPlatform() === 'android';
  const keyboard = useKeyboardVisible(android && Platform.OS === 'android');
  const focused = state.routes[state.index];
  const active = (focused && ROUTE_TO_TAB[focused.name as keyof AppTabsParamList]) || 'home';

  const t = useTokens();
  const insets = useSafeAreaInsets();
  const landscape = usePhoneLandscape();
  const hidden = useShellTabBarStore((s) => s.hidden);
  if (keyboard || hidden) return null;
  if (isReaderFocused(state as unknown as FocusPathState)) {
    // Android: the Reader (a fullScreenModal bounded to the navigator) would
    // otherwise run under the system navigation bar once the in-flow tab bar
    // is gone; keep the bottom inset so its controls stay reachable. iOS
    // covers the window with the modal, so nothing is needed there.
    return android ? (
      <View
        testID="tab-bar-reader-inset"
        style={{ height: insets.bottom, backgroundColor: t.bg }}
      />
    ) : null;
  }

  const onChange = (tab: KitTab) => {
    const route = state.routes.find((r) => r.name === TAB_TO_ROUTE[tab]);
    if (!route) return;
    const isFocused = focused?.key === route.key;
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!isFocused && !event.defaultPrevented) navigation.navigate(route.name as never);
  };

  const onSearch = () => {
    navigation
      .getParent<NavigationProp<RootStackParamList>>()
      ?.navigate('Search', { scope: searchScopeForTab(active) });
  };

  const bar = <TabBar active={active} onChange={onChange} onSearch={onSearch} />;
  if (!accessory) return bar;
  if (android) {
    return (
      <View>
        {accessory}
        {bar}
      </View>
    );
  }
  // iOS: the kit bar is absolutely positioned over the content; float the
  // accessory just above its capsule.
  return (
    <>
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: iosTabBarOverlay(insets.bottom, landscape),
        }}
      >
        {accessory}
      </View>
      {bar}
    </>
  );
}
