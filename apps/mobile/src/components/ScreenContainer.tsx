import { View, type ViewProps } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { useLayout } from '@/responsive/useLayout';
import { useTabBarInset } from '@/components/kit/TabBarInset';

interface ScreenContainerProps extends ViewProps {
  /**
   * Safe-area edges to inset. Defaults to top/left/right on phones and all four
   * on tablets. The bottom is omitted on phones because those screens sit inside
   * the bottom tab navigator, whose tab bar already owns the bottom inset —
   * applying it again here left a black dead-gap between the scroll content and
   * the tab bar that clipped the last widget. Screens WITHOUT a tab bar below
   * them (onboarding, full-screen modals)
   * pass `['top', 'bottom', 'left', 'right']` to restore the bottom inset.
   */
  edges?: readonly Edge[];
}

export function ScreenContainer({ style, children, edges, ...rest }: ScreenContainerProps) {
  const t = useTokens();
  const layout = useLayout();
  // Tablet screens use 28px horizontal padding per tablet-screens.jsx:159
  // (`padding: '16px 28px 18px'`); phone keeps 20px.
  const paddingHorizontal = layout.isTablet ? 28 : 20;
  // Tablet has no bottom tab bar (sidebar shell), so it keeps the bottom inset;
  // phones hand the bottom inset to the tab bar (see `edges` doc above).
  const resolvedEdges =
    edges ??
    (layout.isTablet
      ? (['top', 'bottom', 'left', 'right'] as const)
      : (['top', 'left', 'right'] as const));
  // iOS phone shell: the floating glass tab bar covers the bottom of the
  // screen. Screens on this legacy container stop above it (kit `Screen`
  // scrolls content under the glass instead). Modal screens that inset the
  // bottom edge themselves are presented over the tab bar and skip this.
  const shell = useTabBarInset();
  const paddingBottom =
    shell && shell.overlay > 0 && !resolvedEdges.includes('bottom') ? shell.overlay : 0;
  return (
    <SafeAreaView edges={resolvedEdges} style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={[{ flex: 1, paddingHorizontal, paddingBottom }, style]} {...rest}>
        {children}
      </View>
    </SafeAreaView>
  );
}
