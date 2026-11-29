import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { useLayout } from '@/responsive/useLayout';
import { useHideShellTabBar } from '@/state/shellTabBarStore';
import { useKitPlatform } from './platform';

/**
 * A bar pinned to the bottom edge of a full screen inside the phone tab shell
 * (a wizard's Next / Confirm footer). On iOS the shell's tab bar floats over the
 * bottom of every screen, so a hand-rolled footer ends up underneath it and taps
 * land on a tab. This footer hides the shell tab bar while it is mounted (the
 * same way Downloads' Select mode does) and pads past the home indicator.
 *
 * Android's bar is in layout flow and tablets / unfolded foldables draw none,
 * so nothing is hidden there. Settings forms use `Screen`'s `floating` bar and
 * long lists use `useBottomClearance` instead; both already clear the tab bar.
 * A new pinned footer should use this component: a guard test fails on a
 * hand-rolled one.
 */
export function PinnedFooter({
  children,
  testID,
  style,
}: {
  children: ReactNode;
  testID?: string | undefined;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const { twoPane } = useLayout();
  useHideShellTabBar(useKitPlatform() !== 'android' && !twoPane);
  return (
    <View
      testID={testID}
      style={[
        {
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 12),
          borderTopWidth: 1,
          borderTopColor: t.border,
          backgroundColor: t.bg,
          gap: 8,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
