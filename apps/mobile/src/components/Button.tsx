import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
  type PressableProps,
  type ViewStyle,
} from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface Props extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  /**
   * primary   - solid accent (mock `Primary`).
   * secondary - `elevated` fill + hairline border (mock `Secondary`).
   * outline   - transparent + border.
   * ghost     - transparent, foreground text.
   * danger    - solid `err` fill with the dark status ink (destructive confirm).
   * link      - text-only accent button, 44px tap height (mock `TextBtn`).
   */
  variant?: ButtonVariant | undefined;
  /** sm 40px / md 48px (default) / lg 52px full-width sheet + onboarding CTA. */
  size?: ButtonSize | undefined;
  icon?: LucideIcon | undefined;
  /** Shows a spinner and blocks presses. */
  loading?: boolean | undefined;
  testID?: string | undefined;
  style?: ViewStyle | undefined;
}

const SIZES: Record<ButtonSize, { height: number; radius: number; font: number; pad: number }> = {
  sm: { height: 40, radius: 12, font: 14, pad: 14 },
  md: { height: 48, radius: 14, font: 15, pad: 18 },
  lg: { height: 52, radius: 16, font: 16, pad: 20 },
};

export function Button({
  label,
  variant = 'primary',
  size = 'md',
  icon: Icon,
  loading,
  disabled,
  style,
  ...rest
}: Props) {
  const t = useTokens();
  const s = SIZES[size];
  const bg =
    variant === 'primary'
      ? t.primary
      : variant === 'danger'
        ? t.err
        : variant === 'secondary'
          ? t.elevated
          : 'transparent';
  const fg =
    variant === 'primary'
      ? t.primaryFg
      : variant === 'danger'
        ? t.statusFg
        : variant === 'link'
          ? t.primary
          : t.text;
  const bordered = variant === 'secondary' || variant === 'outline';
  const blocked = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!blocked, busy: !!loading }}
      disabled={blocked}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          gap: 8,
          minHeight: variant === 'link' ? 44 : s.height,
          paddingHorizontal: variant === 'link' ? 8 : s.pad,
          borderRadius: s.radius,
          backgroundColor: pressed && bordered ? t.hover : bg,
          opacity: blocked ? 0.45 : pressed && !bordered ? 0.85 : 1,
          ...(bordered ? { borderWidth: 1, borderColor: t.border } : null),
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : Icon ? (
        <View>
          <Icon size={18} color={fg} strokeWidth={2} />
        </View>
      ) : null}
      <Text style={[text.button, { fontSize: s.font, color: fg }]}>{label}</Text>
    </Pressable>
  );
}
