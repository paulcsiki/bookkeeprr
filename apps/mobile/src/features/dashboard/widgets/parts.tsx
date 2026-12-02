import type { ReactNode } from 'react';
import { Pressable, Text, View, type ViewStyle } from 'react-native';
import { ArrowDown, ArrowUp } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { deltaPct, fmtMins } from '../model';

/** Minutes as a display-font value with a muted unit (mock `Mins`). */
export function Mins({ m, size = 26 }: { m: number; size?: number }) {
  const t = useTokens();
  const f = fmtMins(m);
  return (
    <Text
      numberOfLines={1}
      style={{ fontFamily: fonts.display.semibold, fontSize: size, color: t.text }}
    >
      {f.v}
      <Text style={{ fontFamily: fonts.display.medium, fontSize: size * 0.6, color: t.textMuted }}>
        {f.u}
      </Text>
    </Text>
  );
}

/** A display-font number with an optional muted unit. */
export function BigNum({
  value,
  unit,
  size = 26,
  testID,
}: {
  value: string | number;
  unit?: string | undefined;
  size?: number | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <Text
      testID={testID}
      numberOfLines={1}
      style={{ fontFamily: fonts.display.semibold, fontSize: size, color: t.text }}
    >
      {value}
      {unit ? (
        <Text
          style={{ fontFamily: fonts.display.medium, fontSize: size * 0.55, color: t.textMuted }}
        >
          {` ${unit}`}
        </Text>
      ) : null}
    </Text>
  );
}

/** Percent change vs the previous period: green up arrow, muted down arrow, nothing at 0. */
export function Delta({ cur, prev, testID }: { cur: number; prev: number; testID?: string }) {
  const t = useTokens();
  const d = deltaPct(cur, prev);
  if (d === undefined || d === 0) return null;
  const up = d > 0;
  const color = up ? t.ok : t.textMuted;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <View
      testID={testID}
      accessibilityLabel={`${up ? 'Up' : 'Down'} ${Math.abs(d)} percent`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
    >
      <Icon size={12} color={color} strokeWidth={2.4} />
      <Text
        style={{ fontFamily: fonts.mono.medium, fontSize: 11, color }}
      >{`${Math.abs(d)}%`}</Text>
    </View>
  );
}

/** Rounded `elevated` stat tile with an eyebrow label (mock 2x2 grids). */
export function StatTile({
  label,
  trailing,
  children,
  testID,
}: {
  label: string;
  trailing?: ReactNode | undefined;
  children: ReactNode;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      style={{ flex: 1, minWidth: 0, borderRadius: 16, backgroundColor: t.elevated, padding: 12 }}
    >
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          columnGap: 4,
          rowGap: 2,
        }}
      >
        {/* The label never truncates: when the label and the trailing delta
            don't fit on one line (narrow tiles), the delta wraps below. */}
        <Text numberOfLines={1} style={[text.eyebrow, { fontSize: 10.5, color: t.textMuted }]}>
          {label}
        </Text>
        {trailing}
      </View>
      <View style={{ marginTop: 4 }}>{children}</View>
    </View>
  );
}

/** Lays tiles out `columns` (default two) per row with 8px gaps. */
export function TileGrid({
  children,
  columns = 2,
}: {
  children: ReactNode[];
  columns?: number | undefined;
}) {
  const rows: ReactNode[][] = [];
  for (let i = 0; i < children.length; i += columns) rows.push(children.slice(i, i + columns));
  return (
    <View style={{ gap: 8 }}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          {r}
        </View>
      ))}
    </View>
  );
}

/** Muted one-line empty note inside a card. */
export function CardNote({ children, testID }: { children: ReactNode; testID?: string }) {
  const t = useTokens();
  return (
    <Text
      testID={testID}
      style={[text.bodySm, { fontSize: 13.5, lineHeight: 19, color: t.textMuted }]}
    >
      {children}
    </Text>
  );
}

/** Primary text action for card headers (mock "Edit"). */
export function HeaderTextButton({
  label,
  onPress,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 8,
        marginRight: -8,
        opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
      })}
    >
      <Text style={[text.label, { fontSize: 14, color: t.primary }]}>{label}</Text>
    </Pressable>
  );
}

/** Small square colour swatch / dot. */
export function Swatch({
  color,
  size = 10,
  round,
  style,
}: {
  color: string;
  size?: number;
  round?: boolean;
  style?: ViewStyle;
}) {
  return (
    <View
      style={[
        { width: size, height: size, borderRadius: round ? size / 2 : 3, backgroundColor: color },
        style,
      ]}
    />
  );
}
