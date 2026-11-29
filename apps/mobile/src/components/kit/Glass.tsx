import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { BlurView } from '@react-native-community/blur';
import { useTheme } from '@/theme/ThemeProvider';
import { useKitPlatform } from './platform';

/**
 * iOS glass surface (Mobile.css `.glass`): a real backdrop blur under a
 * translucent tint, a hairline border and a soft drop shadow. Used by the
 * floating tab bar, round bar buttons, the docked search field and scope
 * switch, floating sheets and the compact / push bars.
 *
 * Android never blurs (Material 3: solid surfaces). There `Glass` renders a
 * plain view filled with `solid` (default `elevated`).
 *
 * `tint` is the fill laid over the blur (default `glass`, card 58%); pass
 * `glassSheet` / `glassBar` / `glassBackdrop` for the denser surfaces.
 * `radius` rounds and clips the blur. `bordered={false}` drops the hairline,
 * `shadow={false}` the drop shadow (bars that sit flush with an edge).
 */
export function Glass({
  children,
  style,
  radius = 0,
  tint,
  solid,
  bordered = true,
  shadow = true,
  testID,
  pointerEvents,
  accessible,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number | undefined;
  tint?: string | undefined;
  solid?: string | undefined;
  bordered?: boolean | undefined;
  shadow?: boolean | undefined;
  testID?: string | undefined;
  pointerEvents?: ViewProps['pointerEvents'];
  accessible?: boolean | undefined;
}) {
  const { tokens: t, scheme } = useTheme();
  const android = useKitPlatform() === 'android';

  if (android) {
    return (
      <View
        testID={testID}
        pointerEvents={pointerEvents}
        accessible={accessible}
        style={[{ borderRadius: radius, backgroundColor: solid ?? t.elevated }, style]}
      >
        {children}
      </View>
    );
  }

  const fill = {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius,
  };
  return (
    <View
      testID={testID}
      pointerEvents={pointerEvents}
      accessible={accessible}
      style={[
        { borderRadius: radius },
        shadow
          ? {
              shadowColor: t.coverBase,
              shadowOpacity: 0.55,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 12 },
            }
          : null,
        style,
      ]}
    >
      <BlurView
        testID={testID ? `${testID}-blur` : undefined}
        pointerEvents="none"
        blurType={scheme === 'dark' ? 'ultraThinMaterialDark' : 'ultraThinMaterialLight'}
        blurAmount={22}
        reducedTransparencyFallbackColor={t.elevated}
        style={[fill, { overflow: 'hidden' }]}
      />
      <View
        pointerEvents="none"
        style={[
          fill,
          { backgroundColor: tint ?? t.glass },
          bordered ? { borderWidth: 1, borderColor: t.glassBorder } : null,
        ]}
      />
      {children}
    </View>
  );
}
