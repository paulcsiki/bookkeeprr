import type { NavigationProp } from '@react-navigation/native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MiniPlayer, MINI_PLAYER_IOS_HEIGHT } from '@/features/reader/MiniPlayer';
import { useNowPlaying } from '@/state/nowPlayingStore';
import { useShellTabBarStore } from '@/state/shellTabBarStore';
import { openReaderInLibrary } from './openSeriesInLibrary';
import type { AppTabsParamList } from './types';
import { ShellTabBar } from './ShellTabBar';
import { useNativeMiniOverlay, useNativeShellTabs } from './nativeTabs';
import { useNativeTabInsetStore } from '@/state/nativeTabInsetStore';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import { iosTabBarOverlay, useKitPlatform, type TabBarInset } from '@/components/kit';

/**
 * The phone's navigation chrome. Four tabs (Home, Library, Discover, Settings);
 * Activity is not a tab (Home header button); search is its own root screen
 * (iOS tab-bar Search button, Android per-screen top search bars).
 *
 * The navigator itself lives in `TabletAppShell` (one navigator for every
 * layout class, so folding never remounts the screens); on the phone class it
 * draws this bar and provides `usePhoneTabInset()` through `TabBarInsetProvider`.
 */

/**
 * How much of the bottom the phone tab bar covers (iPhone: what the native tab
 * bar and its docked mini player reserve, as UIKit measured it; iPad windows of
 * phone size: the drawn floating glass bar plus the mini player; Android: none,
 * both are in layout flow). Screens learn it from `TabBarInsetProvider`.
 */
export function usePhoneTabInset(): TabBarInset {
  const insets = useSafeAreaInsets();
  const ios = useKitPlatform() === 'ios';
  const native = useNativeShellTabs();
  const nativeMiniOverlay = useNativeMiniOverlay();
  const nativeBottom = useNativeTabInsetStore((s) => s.bottom);
  const miniVisible = useNowPlaying((s) => s.current !== null && !s.playerOpen);
  const landscape = usePhoneLandscape();
  const hidden = useShellTabBarStore((s) => s.hidden);
  if (hidden) return { overlay: 0 };
  // iPhone: the native bar (and, on iOS 26+, the accessory mini player) reserve
  // their own room; what UIKit measured is the clearance. Below iOS 26 the
  // shell draws the mini player above the bar itself, so add its height.
  if (native) return { overlay: nativeBottom + (nativeMiniOverlay ? MINI_PLAYER_IOS_HEIGHT : 0) };
  return {
    overlay: ios
      ? iosTabBarOverlay(insets.bottom, landscape) + (miniVisible ? MINI_PLAYER_IOS_HEIGHT : 0)
      : 0,
  };
}

/** The tab bar of the phone shell (`Tab.Navigator`'s `tabBar`). */
export function PhoneTabBar(props: BottomTabBarProps) {
  return (
    <ShellTabBar
      {...props}
      accessory={
        // The audiobook mini player docks above the tab bar while a book is
        // loaded and the full player is closed.
        <MiniPlayer
          onOpen={(np) =>
            openReaderInLibrary(props.navigation as unknown as NavigationProp<AppTabsParamList>, {
              ...(np.volumeId !== null ? { volumeId: String(np.volumeId) } : {}),
              coverUrl: np.coverUrl,
              title: np.title,
              contentType: np.contentType,
            })
          }
        />
      }
    />
  );
}
