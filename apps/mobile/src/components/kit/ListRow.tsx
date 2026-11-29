import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT, mixSolid } from '@/theme/color';
import { text } from '@/theme/typography';
import { Badge, badgeColors, type BadgeTone } from './Badge';
import { Eyebrow } from './Card';

/**
 * Grouped list (mock settings `Group`): optional eyebrow title, a radius-16
 * card holding `ListRow`s, optional footnote. Rows draw their own separators;
 * the group marks its final row `last` itself (conditional rows that render
 * nothing are skipped), so callers never have to.
 */
export function ListGroup({
  title,
  foot,
  children,
  first,
  testID,
}: {
  title?: string | undefined;
  foot?: ReactNode | undefined;
  children: ReactNode;
  first?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View testID={testID} style={{ marginTop: first ? 12 : 24 }}>
      {title ? (
        <View style={{ paddingHorizontal: 4, marginBottom: 8 }}>
          <Eyebrow>{title}</Eyebrow>
        </View>
      ) : null}
      <View
        style={{
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
          overflow: 'hidden',
        }}
      >
        {markLast(children)}
      </View>
      {foot ? (
        <Text style={[text.rowSub, { marginTop: 8, paddingHorizontal: 4, color: t.textMuted }]}>
          {foot}
        </Text>
      ) : null}
    </View>
  );
}

/** Give the last real element child `last` unless it already sets it. */
function markLast(children: ReactNode): ReactNode {
  const all = Children.toArray(children);
  let lastIndex = -1;
  all.forEach((child, i) => {
    if (isValidElement(child)) lastIndex = i;
  });
  if (lastIndex < 0) return children;
  return all.map((child, i) => {
    if (i !== lastIndex) return child;
    const el = child as ReactElement<{ last?: boolean }>;
    return el.props.last === undefined ? cloneElement(el, { last: true }) : el;
  });
}

export type ListRowTint = Exclude<BadgeTone, 'neutral'>;

/**
 * Settings / navigation row (mock settings `Row`). 54px min height, optional
 * 32px icon tile (neutral `elevated2`, or a solid `tint` with its paired ink),
 * label + sub, then badge, value and trailing (default: a chevron when
 * pressable). `danger` paints the label red and drops the chevron.
 * `disabledReason` dims the row, blocks presses and replaces `sub`.
 * `selected` marks the open page of a master-detail list (tablet settings): a
 * solid primary mix behind the row and `aria-current`-style selected state.
 */
export function ListRow({
  icon: Icon,
  tint,
  label,
  sub,
  value,
  badge,
  onPress,
  danger,
  disabledReason,
  trailing,
  last,
  selected,
  testID,
}: {
  icon?: LucideIcon | undefined;
  tint?: ListRowTint | undefined;
  label: string;
  sub?: string | undefined;
  value?: string | undefined;
  badge?: { label: string; tone: BadgeTone } | undefined;
  onPress?: (() => void) | undefined;
  danger?: boolean | undefined;
  disabledReason?: string | undefined;
  trailing?: ReactNode | undefined;
  last?: boolean | undefined;
  selected?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const tile = tint ? badgeColors(t, tint) : { bg: t.elevated2, fg: t.text };
  const subText = disabledReason ?? sub;
  const body = (
    <>
      {Icon ? (
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 9,
            backgroundColor: tile.bg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon size={17} color={tile.fg} strokeWidth={2} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[text.rowLabel, { color: danger ? t.err : t.text }]}>
          {label}
        </Text>
        {subText ? (
          <Text numberOfLines={1} style={[text.rowSub, { color: t.textMuted }]}>
            {subText}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <Badge tone={badge.tone} size="md">
          {badge.label}
        </Badge>
      ) : null}
      {value ? (
        <Text numberOfLines={1} style={[text.body, { fontSize: 14, color: t.textMuted }]}>
          {value}
        </Text>
      ) : null}
      {trailing ?? (onPress && !danger ? <ChevronRight size={16} color={t.textMuted} /> : null)}
    </>
  );
  const rowStyle = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: last ? 0 : 1,
    borderBottomColor: t.border,
  };
  if (!onPress) {
    return (
      <View testID={testID} style={rowStyle}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabledReason, selected: !!selected }}
      disabled={!!disabledReason}
      onPress={onPress}
      style={({ pressed }) => [
        rowStyle,
        {
          opacity: disabledReason ? 0.45 : 1,
          backgroundColor: selected
            ? mixSolid(t.primary, t.surface, 0.18)
            : pressed
              ? t.hover
              : TRANSPARENT,
        },
      ]}
    >
      {body}
    </Pressable>
  );
}
