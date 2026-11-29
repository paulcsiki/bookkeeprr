// Small building blocks shared by the series detail tabs and sheets. All
// colours come from tokens; badges and pills are solid.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
  type ViewStyle,
} from 'react-native';
import { FolderInput, PackageCheck, type LucideIcon } from 'lucide-react-native';
import { ProgressBar } from '@/components/kit';
import { useReduceMotion } from '@/lib/useReduceMotion';
import type { UnitState } from '@/api/schemas';
import { useMe } from '@/api/hooks/useMe';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/** True only once the server confirmed an admin; unknown hides admin actions. */
export function useIsAdmin(): boolean {
  return useMe().data?.role === 'admin';
}

/** 44px outlined `elevated` button (mock secondary hero / card buttons). */
export function SoftButton({
  label,
  icon: Icon,
  onPress,
  testID,
  disabled,
  tone,
  style,
}: {
  label: string;
  icon?: LucideIcon | undefined;
  onPress: (e: GestureResponderEvent) => void;
  testID?: string | undefined;
  disabled?: boolean | undefined;
  tone?: 'primary' | 'warn' | 'danger' | undefined;
  style?: ViewStyle | undefined;
}) {
  const t = useTokens();
  const fill = tone === 'primary' ? t.primary : t.elevated;
  const ink =
    tone === 'primary'
      ? t.primaryFg
      : tone === 'danger'
        ? t.err
        : tone === 'warn'
          ? t.warn
          : t.text;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flex: 1,
          height: 44,
          borderRadius: 12,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          paddingHorizontal: 12,
          backgroundColor: pressed && tone !== 'primary' ? t.hover : fill,
          borderWidth: tone === 'primary' ? 0 : 1,
          borderColor: tone === 'warn' ? t.warn : tone === 'danger' ? t.err : t.border,
          opacity: disabled ? 0.4 : 1,
        },
        style,
      ]}
    >
      {Icon ? <Icon size={16} color={ink} strokeWidth={2} /> : null}
      <Text
        numberOfLines={1}
        style={{
          fontFamily: tone === 'primary' ? fonts.sans.semibold : fonts.sans.medium,
          fontSize: 14.5,
          color: ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Bordered `card` block (mock `rounded-2xl border bg-card`). */
export function Panel({
  children,
  style,
  testID,
  borderColor,
}: {
  children: ReactNode;
  style?: ViewStyle | undefined;
  testID?: string | undefined;
  borderColor?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      style={[
        {
          borderRadius: 16,
          borderWidth: 1,
          borderColor: borderColor ?? t.border,
          backgroundColor: t.surface,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Small solid badge with arbitrary fill (cover overlays, release scores). */
export function SolidBadge({
  bg,
  fg,
  icon: Icon,
  children,
  testID,
}: {
  bg: string;
  fg: string;
  icon?: LucideIcon | undefined;
  children: ReactNode;
  testID?: string | undefined;
}) {
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        alignSelf: 'flex-start',
        borderRadius: 999,
        paddingHorizontal: 6,
        paddingVertical: 3,
        backgroundColor: bg,
      }}
    >
      {Icon ? <Icon size={10} color={fg} strokeWidth={2.4} /> : null}
      <Text style={{ fontFamily: fonts.mono.medium, fontSize: 10, lineHeight: 12, color: fg }}>
        {children}
      </Text>
    </View>
  );
}

/** Muted helper copy under a section title. */
export function Hint({ children, color }: { children: ReactNode; color?: string | undefined }) {
  const t = useTokens();
  return (
    <Text
      style={{
        fontFamily: fonts.sans.regular,
        fontSize: 13,
        lineHeight: 18,
        color: color ?? t.textMuted,
      }}
    >
      {children}
    </Text>
  );
}

/* ---------- live acquisition pieces (shared by tiles and chapter rows) ---------- */

const IN_FLIGHT: readonly UnitState[] = ['searching', 'queued', 'downloading', 'importing'];
// Matches the spec and web (useJustImported): 1.5 s.
const FLASH_MS = 1500;

/**
 * Units that landed while this component was mounted: a unit seen in flight
 * and then owned flashes "Imported" once (per unit, per mount). Units owned
 * from the start never flash.
 */
export function useImportedFlash(
  entries: readonly { id: number; state: UnitState }[],
): ReadonlySet<number> {
  const prev = useRef(new Map<number, UnitState>());
  const done = useRef(new Set<number>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [flashing, setFlashing] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const fresh: number[] = [];
    for (const e of entries) {
      const before = prev.current.get(e.id);
      if (e.state === 'owned' && before && IN_FLIGHT.includes(before) && !done.current.has(e.id)) {
        done.current.add(e.id);
        fresh.push(e.id);
      }
      prev.current.set(e.id, e.state);
    }
    if (fresh.length === 0) return;
    setFlashing((cur) => new Set([...cur, ...fresh]));
    timers.current.push(
      setTimeout(() => {
        setFlashing((cur) => {
          const next = new Set(cur);
          fresh.forEach((id) => next.delete(id));
          return next;
        });
      }, FLASH_MS),
    );
  });
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );
  return flashing;
}

/** Small solid dot (warn while searching). */
export function StateDot({ testID, color }: { testID?: string | undefined; color: string }) {
  return (
    <View
      testID={testID}
      style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }}
    />
  );
}

/** Solid "Imported" badge; fades in unless the OS asks for reduced motion. */
export function ImportedBadge({ testID }: { testID?: string | undefined }) {
  const t = useTokens();
  const reduce = useReduceMotion();
  const opacity = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) {
      opacity.setValue(1);
      return;
    }
    Animated.timing(opacity, { toValue: 1, duration: 250, useNativeDriver: true }).start();
  }, [reduce, opacity]);
  return (
    <Animated.View style={{ opacity }}>
      <SolidBadge testID={testID} bg={t.ok} fg={t.statusFg} icon={PackageCheck}>
        Imported
      </SolidBadge>
    </Animated.View>
  );
}

/** Solid "Importing" badge. */
export function ImportingBadge() {
  const t = useTokens();
  return (
    <SolidBadge bg={t.info} fg={t.statusFg} icon={FolderInput}>
      Importing
    </SolidBadge>
  );
}

/**
 * Thin bottom bar over a tile or row: determinate while the percent is known,
 * otherwise a sliding indeterminate segment (static under reduced motion).
 * Absolutely positioned, so it never changes the host's size.
 */
export function UnitBar({ id, pct }: { id: number; pct: number | null }) {
  const t = useTokens();
  const reduce = useReduceMotion();
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const segment = w * 0.4;
  useEffect(() => {
    if (pct !== null || reduce || w === 0) return;
    x.setValue(-segment);
    const loop = Animated.loop(
      Animated.timing(x, { toValue: w, duration: 1200, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [pct, reduce, w, segment, x]);
  const frame: ViewStyle = { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3 };
  if (pct !== null) {
    return (
      <View style={frame} pointerEvents="none">
        <ProgressBar pct={pct} tone="info" height={3} testID={`unit-bar-${id}`} />
      </View>
    );
  }
  return (
    <View
      testID={`unit-indeterminate-${id}`}
      pointerEvents="none"
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={[frame, { overflow: 'hidden', backgroundColor: t.elevated2 }]}
    >
      <Animated.View
        style={{
          width: segment || '40%',
          height: 3,
          backgroundColor: t.info,
          transform: [{ translateX: reduce ? 0 : x }],
        }}
      />
    </View>
  );
}
