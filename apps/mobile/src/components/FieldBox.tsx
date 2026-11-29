import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { mixSolid } from '@/theme/color';
import { fonts } from '@/theme/typography';

/** M3 outline colour (the tablet designs' `--outline`: muted foreground at 70%). */
export function useOutlineColor(): string {
  const t = useTokens();
  return mixSolid(t.textMuted, t.bg, 0.7);
}

/**
 * Frame of a text field.
 * Default (iPad / phone): 52px filled `sunken` field, 12 radius, `input` border
 * that turns primary on focus and red when invalid; the caller draws the label
 * above it.
 * `outlined` (Android tablet onboarding): the M3 outlined field, 56px, 4dp
 * radius, outline border (2px primary on focus), and the `label` sitting in the
 * outline over a `labelBg` patch (the colour of the surface behind the field).
 */
export function FieldBox({
  outlined,
  label,
  labelBg,
  focused,
  invalid,
  paddingRight = 4,
  children,
}: {
  outlined?: boolean | undefined;
  label?: string | undefined;
  labelBg?: string | undefined;
  focused?: boolean | undefined;
  invalid?: boolean | undefined;
  paddingRight?: number | undefined;
  children: ReactNode;
}) {
  const t = useTokens();
  const outline = useOutlineColor();
  if (!outlined) {
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          height: 52,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: invalid ? t.err : focused ? t.primary : t.input,
          backgroundColor: t.sunken,
          paddingLeft: 16,
          paddingRight,
        }}
      >
        {children}
      </View>
    );
  }
  const border = invalid ? t.err : focused ? t.primary : outline;
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          height: 56,
          borderRadius: 4,
          borderWidth: focused ? 2 : 1,
          borderColor: border,
          paddingLeft: focused ? 15 : 16,
          paddingRight: paddingRight - (focused ? 1 : 0),
        }}
      >
        {children}
      </View>
      {label ? (
        <Text
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -9,
            left: 12,
            paddingHorizontal: 4,
            fontFamily: fonts.sans.regular,
            fontSize: 12,
            lineHeight: 18,
            color: invalid ? t.err : focused ? t.primary : t.textMuted,
            backgroundColor: labelBg ?? t.bg,
          }}
        >
          {label}
        </Text>
      ) : null}
    </View>
  );
}
