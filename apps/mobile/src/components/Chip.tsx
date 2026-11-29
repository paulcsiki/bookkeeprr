import type { ReactNode } from 'react';
import { Pressable, Text, ScrollView, View } from 'react-native';
import { Check, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import { useKitPlatform } from './kit/platform';

// Filter chip (mock library `Chips`), solid in every state:
//   inactive (any kind)  = `elevated` fill, hairline border, foreground text
//   active  + no kind    = solid primary fill + primaryFg
//   active  + kind       = solid content-type fill + the dark status ink
//   zero                 = dim, non-interactive
// The optional `count` renders in mono after the label; `dot` draws a small
// solid colour mark before it: a square by default (Discover's content-type
// chips), or a ringed circle with `dotShape="round"` (Library status colours).
// Android: M3 filter chip shape - 32px tall, 8dp corners, a leading check
// when selected.
export function Chip({
  accessibilityLabel,
  active,
  children,
  count,
  dot,
  dotShape,
  fontFamily,
  kind,
  onPress,
  testID,
  zero,
}: {
  accessibilityLabel?: string | undefined;
  active?: boolean | undefined;
  children: ReactNode;
  count?: number | undefined;
  dot?: string | undefined;
  dotShape?: 'square' | 'round' | undefined;
  /** Label face override (the reader's font chips show each font in itself). */
  fontFamily?: string | undefined;
  kind?: ContentType | undefined;
  onPress?: (() => void) | undefined;
  testID?: string | undefined;
  zero?: boolean | undefined;
}) {
  const t = useTokens();
  const m3 = useKitPlatform() === 'android';
  const typeColor = kind
    ? { manga: t.manga, comic: t.comic, novel: t.novel, ebook: t.ebook, audio: t.audio }[kind]
    : undefined;

  let bg = t.elevated;
  let fg = t.text;
  let line = t.border;
  let countFg = t.textMuted;

  if (active) {
    bg = typeColor ?? t.primary;
    line = bg;
    fg = typeColor ? t.statusFg : t.primaryFg;
    countFg = fg;
  }

  return (
    <Pressable
      onPress={zero ? undefined : onPress}
      testID={testID}
      disabled={zero}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: !!active, disabled: !!zero }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: m3 ? 32 : 36,
        paddingHorizontal: 12,
        paddingLeft: m3 && active ? 8 : 12,
        borderRadius: m3 ? 8 : 999,
        backgroundColor: bg,
        borderWidth: 1,
        borderColor: line,
        opacity: zero ? 0.45 : 1,
      }}
    >
      {m3 && active ? <Check size={16} color={fg} strokeWidth={2.4} /> : null}
      {dot ? (
        <View
          testID={testID ? `${testID}-dot` : undefined}
          style={
            dotShape === 'round'
              ? {
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  borderWidth: 1,
                  borderColor: t.border,
                  backgroundColor: dot,
                }
              : { width: 8, height: 8, borderRadius: 2, backgroundColor: dot }
          }
        />
      ) : null}
      <Text style={{ fontFamily: fontFamily ?? fonts.sans.medium, fontSize: 13.5, color: fg }}>
        {children}
      </Text>
      {count !== undefined ? (
        <Text
          style={{
            fontFamily: fonts.mono.regular,
            fontSize: 11,
            color: countFg,
            opacity: active ? 0.8 : 1,
          }}
        >
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 14 }}
    >
      {children}
    </ScrollView>
  );
}

/**
 * Non-filter info chip (mock home stat chips, series hero `Chip`): `elevated`
 * fill, hairline border, optional leading icon (`iconColor` defaults to muted)
 * or coloured dot. Pressable when `onPress` is given.
 */
export function InfoChip({
  children,
  icon: Icon,
  iconColor,
  dot,
  onPress,
  testID,
}: {
  children: ReactNode;
  icon?: LucideIcon | undefined;
  iconColor?: string | undefined;
  dot?: string | undefined;
  onPress?: (() => void) | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const inner = (
    <>
      {dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /> : null}
      {Icon ? <Icon size={14} color={iconColor ?? t.textMuted} /> : null}
      {typeof children === 'string' ? (
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}>
          {children}
        </Text>
      ) : (
        children
      )}
    </>
  );
  const style = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    flexShrink: 0,
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.elevated,
  };
  if (!onPress) {
    return (
      <View testID={testID} style={style}>
        {inner}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [style, pressed ? { backgroundColor: t.hover } : null]}
    >
      {inner}
    </Pressable>
  );
}
