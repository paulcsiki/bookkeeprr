import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';

interface Props {
  children: ReactNode; // a lucide icon, already colored
  onPress?: (() => void) | undefined;
  onDark?: boolean | undefined; // sits over a dark/image surface (e.g. cover hero)
  badge?: boolean | undefined;
  /** Visibly dim the button to signal an unavailable action (e.g. an
   * online-only feature while offline). onPress is left wired so a gate can
   * still toast on tap. */
  disabled?: boolean | undefined;
  accessibilityLabel?: string | undefined;
  testID?: string | undefined;
  /** md 36px (default, legacy app bars) / lg 44px (redesign header buttons, mock `IconBtn`). */
  size?: 'md' | 'lg' | undefined;
}

// Round icon button used in headers and over cover heroes: `elevated` fill +
// hairline border (mock `IconBtn`), pressed state `hover`.
export function IconButton({
  children,
  onPress,
  onDark,
  badge,
  disabled,
  accessibilityLabel,
  testID,
  size = 'md',
}: Props) {
  const t = useTokens();
  const px = size === 'lg' ? 44 : 36;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      style={({ pressed }) => ({
        width: px,
        height: px,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        backgroundColor: onDark ? t.onDarkSurface : pressed ? t.hover : t.elevated,
        borderWidth: 1,
        borderColor: onDark ? t.onDarkBorder : t.border,
        // Match the dim convention used by Button.tsx for disabled controls.
        opacity: disabled ? 0.45 : 1,
      })}
    >
      {children}
      {badge ? (
        <View
          style={{
            position: 'absolute',
            top: size === 'lg' ? 8 : 5,
            right: size === 'lg' ? 8 : 5,
            width: size === 'lg' ? 8 : 6,
            height: size === 'lg' ? 8 : 6,
            borderRadius: 999,
            borderWidth: size === 'lg' ? 2 : 0,
            borderColor: t.bg,
            backgroundColor: t.primary,
          }}
        />
      ) : null}
    </Pressable>
  );
}
