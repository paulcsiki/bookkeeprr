import type { ReactNode } from 'react';
import { Pressable, Text, View, type ViewStyle } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';

/** Mono uppercase caption (`.eyebrow`): above titles, sections and groups. */
export function Eyebrow({
  children,
  color,
  testID,
}: {
  children: ReactNode;
  color?: string | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <Text testID={testID} numberOfLines={1} style={[text.eyebrow, { color: color ?? t.textMuted }]}>
      {children}
    </Text>
  );
}

/**
 * Widget / content card (mock home `Card`): radius 22, card surface, hairline
 * border, 16px padding. `tone="danger"` gives the red-bordered danger-zone
 * card used in settings and `tone="warn"` the amber one. `title` / `desc`
 * render the settings `Card` header; `action` is a trailing header control
 * (centred on the title, it never makes the header taller). With a header the
 * children stack with `gap` (default 16, the settings form rhythm; pass 0 to
 * lay them out yourself).
 */
export function Card({
  children,
  title,
  desc,
  tone,
  action,
  gap = 16,
  radius = 22,
  style,
  testID,
}: {
  children: ReactNode;
  title?: string | undefined;
  desc?: string | undefined;
  tone?: 'danger' | 'warn' | undefined;
  action?: ReactNode | undefined;
  gap?: number | undefined;
  radius?: number | undefined;
  style?: ViewStyle | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const toneColor = tone === 'danger' ? t.err : tone === 'warn' ? t.warn : undefined;
  return (
    <View
      testID={testID}
      style={[
        {
          borderRadius: radius,
          borderWidth: 1,
          borderColor: toneColor ?? t.border,
          backgroundColor: t.surface,
          padding: 16,
        },
        style,
      ]}
    >
      {title || action ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24 }}>
          <Text
            accessibilityRole="header"
            style={[
              text.cardTitle,
              { flex: 1, minWidth: 0, fontSize: 16, color: tone === 'danger' ? t.err : t.text },
            ]}
          >
            {title}
          </Text>
          {action ? (
            <View
              testID={testID ? `${testID}-action` : undefined}
              style={{
                flexShrink: 0,
                flexDirection: 'row',
                alignItems: 'center',
                marginVertical: -8,
              }}
            >
              {action}
            </View>
          ) : null}
        </View>
      ) : null}
      {desc ? (
        <Text style={[text.bodySm, { marginTop: 4, fontSize: 13.5, color: t.textMuted }]}>
          {desc}
        </Text>
      ) : null}
      {title || desc || action ? <View style={{ marginTop: 14, gap }}>{children}</View> : children}
    </View>
  );
}

/**
 * Card header row (mock `Head`): 28px icon tile, 15.5px title with an optional
 * muted " · sub", and a trailing action (usually `SeeAll`).
 */
export function CardHeader({
  icon: Icon,
  title,
  sub,
  action,
  iconColor,
  testID,
}: {
  icon: LucideIcon;
  title: string;
  sub?: string | undefined;
  action?: ReactNode | undefined;
  iconColor?: string | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 32,
        marginBottom: 14,
      }}
    >
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.elevated,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon size={14} color={iconColor ?? t.textMuted} strokeWidth={2} />
      </View>
      <Text numberOfLines={1} style={[text.cardTitle, { flex: 1, color: t.text }]}>
        {title}
        {sub ? (
          <Text
            style={{ fontFamily: text.rowLabel.fontFamily, color: t.textMuted }}
          >{` · ${sub}`}</Text>
        ) : null}
      </Text>
      {action}
    </View>
  );
}

/** Trailing "See all ›" link for card headers and sections. */
export function SeeAll({
  label = 'See all',
  onPress,
  testID,
}: {
  label?: string | undefined;
  onPress?: (() => void) | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        minHeight: 44,
        paddingHorizontal: 8,
        marginRight: -8,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text style={[text.label, { fontSize: 14, color: t.primary }]}>{label}</Text>
      <ChevronRight size={16} color={t.primary} />
    </Pressable>
  );
}

/** Page section (mock series-detail `Section`): eyebrow title + action, 24px top gap. */
export function Section({
  title,
  action,
  children,
  first,
  testID,
}: {
  title: string;
  action?: ReactNode | undefined;
  children: ReactNode;
  first?: boolean | undefined;
  testID?: string | undefined;
}) {
  return (
    <View testID={testID} style={{ marginTop: first ? 0 : 24 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32, marginBottom: 10 }}>
        <View style={{ flex: 1 }}>
          <Eyebrow>{title}</Eyebrow>
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}
