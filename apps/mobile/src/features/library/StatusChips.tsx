import { useEffect, useRef } from 'react';
import { Animated, Text, View } from 'react-native';
import { ArrowDown, Check, Minus, X, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { badgeColors } from '@/components/kit';
import { useReduceMotion } from '@/lib/useReduceMotion';
import { DOT_LABEL, DOT_TONE, type DotState } from './cardStatus';

/** Solid fill colour of a dot state (ok / warn / info / err token). */
export function useDotColor(state: DotState): string {
  const t = useTokens();
  return badgeColors(t, DOT_TONE[state]).bg;
}

const GLYPH: Record<DotState, LucideIcon> = {
  complete: Check,
  missing: Minus,
  downloading: ArrowDown,
  error: X,
};

/** How many times the "new this week" ripple runs before it settles. */
export const RIPPLE_RUNS = 3;

/**
 * On-disk status dot in a solid card-coloured chip (cover top-right, list
 * rows), with a glyph per state so it never relies on colour alone: Check /
 * Minus (warn ink on warn) / ArrowDown (blinking) / X. `fresh` (a release
 * landed this week) adds a static primary ring plus a ripple that runs three
 * times and stops. Reduce motion: no blink, no ripple, the ring stays.
 */
export function CoverStatusDot({
  state,
  fresh = false,
  size = 'md',
  testID,
  label,
}: {
  state: DotState;
  fresh?: boolean | undefined;
  size?: 'sm' | 'md' | undefined;
  testID?: string | undefined;
  /** Spoken label; defaults to the state name. */
  label?: string | undefined;
}) {
  const t = useTokens();
  const color = useDotColor(state);
  const reduce = useReduceMotion();
  const ripple = useRef(new Animated.Value(0)).current;
  const blink = useRef(new Animated.Value(1)).current;
  const box = size === 'md' ? 24 : 18;
  const inner = size === 'md' ? 16 : 12;
  const glyph = size === 'md' ? 10 : 8;
  const blinking = state === 'downloading' && !reduce;
  const rippling = fresh && !reduce;
  const Glyph = GLYPH[state];
  const ink = state === 'missing' ? t.warnOn : t.statusFg;

  useEffect(() => {
    if (!rippling) return;
    ripple.setValue(0);
    const run = Animated.loop(
      Animated.timing(ripple, { toValue: 1, duration: 1800, useNativeDriver: true }),
      { iterations: RIPPLE_RUNS, resetBeforeIteration: true },
    );
    run.start();
    return () => run.stop();
  }, [rippling, ripple]);

  useEffect(() => {
    if (!blinking) {
      blink.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.35, duration: 600, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [blinking, blink]);

  const ring = {
    position: 'absolute' as const,
    top: -2,
    left: -2,
    width: box + 4,
    height: box + 4,
    borderRadius: (box + 4) / 2,
    borderWidth: 2,
    borderColor: t.primary,
  };

  return (
    <View
      testID={testID}
      accessibilityRole="image"
      accessibilityLabel={label ?? DOT_LABEL[state]}
      style={{ width: box, height: box }}
    >
      {rippling ? (
        <Animated.View
          testID={testID ? `${testID}-ripple` : undefined}
          pointerEvents="none"
          style={[
            ring,
            {
              opacity: ripple.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.9, 0, 0] }),
              transform: [
                { scale: ripple.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) },
              ],
            },
          ]}
        />
      ) : null}
      {fresh ? (
        <View testID={testID ? `${testID}-ring` : undefined} pointerEvents="none" style={ring} />
      ) : null}
      <View
        style={{
          width: box,
          height: box,
          borderRadius: box / 2,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Animated.View
          style={{
            width: inner,
            height: inner,
            borderRadius: inner / 2,
            backgroundColor: color,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: blinking ? blink : 1,
          }}
        >
          <Glyph size={glyph} color={ink} strokeWidth={4} />
        </Animated.View>
      </View>
    </View>
  );
}

/** Solid primary NEW chip; `long` adds the label ("NEW · Vol 14") for list rows. */
export function NewChip({
  label,
  long = false,
  testID,
}: {
  label: string;
  long?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      accessibilityLabel={label ? `New this week: ${label}` : 'New this week'}
      style={{
        height: 20,
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 6,
        borderRadius: 999,
        backgroundColor: t.primary,
      }}
    >
      <Text
        style={{
          fontFamily: fonts.mono.medium,
          fontSize: 9.5,
          letterSpacing: 0.8,
          color: t.primaryFg,
        }}
      >
        NEW
      </Text>
      {long && label ? (
        <Text style={{ fontFamily: fonts.mono.medium, fontSize: 9.5, color: t.primaryFg }}>
          {` · ${label}`}
        </Text>
      ) : null}
    </View>
  );
}

/** Card footer: availability only, one line, with a dot in the same colour. */
export function AvailabilityLine({
  state,
  text,
  testID,
}: {
  state: DotState;
  text: string;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const color = useDotColor(state);
  return (
    <View
      testID={testID}
      style={{ marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text
        numberOfLines={1}
        style={{
          flexShrink: 1,
          fontFamily: fonts.mono.regular,
          fontSize: 11.5,
          lineHeight: 15,
          color: t.text,
          opacity: 0.8,
        }}
      >
        {text}
      </Text>
    </View>
  );
}
