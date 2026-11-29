import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTokens } from '@/theme/ThemeProvider';
import { mixSolid } from '@/theme/color';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';

const DECK: readonly ContentType[] = ['manga', 'novel', 'comic', 'ebook', 'audio'];
const CYCLE_MS = 2600;
const W = 60;
const H = 84;

/**
 * Discover's loading state (mock `Riffle`): a deck of five content-type-tinted
 * cards shuffling (Mobile.css `bk-riffle`: lift, fan right, fall back), a
 * label and a mono sub line. Each card runs the same loop, started 520ms
 * apart so the deck keeps riffling. Reduced motion slows the loop to 8s.
 * Numeric transforms only (native driver).
 */
export function Riffle({
  label,
  sub,
  testID = 'riffle',
}: {
  label: string;
  sub?: string | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const progress = useRef(DECK.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    let cancelled = false;
    const loops: Animated.CompositeAnimation[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        const duration = reduce ? 8000 : CYCLE_MS;
        progress.forEach((value, i) => {
          const loop = Animated.loop(
            Animated.timing(value, {
              toValue: 1,
              duration,
              easing: Easing.bezier(0.55, 0.05, 0.35, 1),
              useNativeDriver: true,
            }),
          );
          loops.push(loop);
          timers.push(setTimeout(() => loop.start(), Math.round((i * duration) / DECK.length)));
        });
      });
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      loops.forEach((l) => l.stop());
    };
  }, [progress]);

  const steps = [0, 0.14, 0.26, 0.42, 1];
  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={{ alignItems: 'center', paddingVertical: 56 }}
    >
      <View style={{ width: W, height: H }}>
        {DECK.map((type, i) => {
          const v = progress[i]!;
          const tint = t[type];
          return (
            <Animated.View
              key={type}
              style={{
                position: 'absolute',
                width: W,
                height: H,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: t.border,
                overflow: 'hidden',
                opacity: v.interpolate({ inputRange: steps, outputRange: [0.45, 1, 1, 0.45, 0.45] }),
                transform: [
                  {
                    translateX: v.interpolate({
                      inputRange: steps,
                      outputRange: [0, 0, W * 0.78, 0, 0],
                    }),
                  },
                  {
                    translateY: v.interpolate({
                      inputRange: steps,
                      outputRange: [0, H * -0.07, H * -0.12, 0, 0],
                    }),
                  },
                  {
                    rotate: v.interpolate({
                      inputRange: steps,
                      outputRange: ['-7deg', '0deg', '13deg', '-7deg', '-7deg'],
                    }),
                  },
                  {
                    scale: v.interpolate({
                      inputRange: steps,
                      outputRange: [0.84, 1, 1.03, 0.84, 0.84],
                    }),
                  },
                ],
              }}
            >
              <Svg width={W} height={H}>
                <Defs>
                  <LinearGradient id={`rf-${type}`} x1="0" y1="0" x2="0.35" y2="1">
                    <Stop offset="0" stopColor={mixSolid(tint, t.surface, 0.55)} />
                    <Stop offset="1" stopColor={mixSolid(tint, t.surface, 0.16)} />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width={W} height={H} fill={`url(#rf-${type})`} />
              </Svg>
            </Animated.View>
          );
        })}
      </View>
      <Text
        style={{
          marginTop: 28,
          fontFamily: fonts.sans.semibold,
          fontSize: 15,
          color: t.text,
          textAlign: 'center',
        }}
      >
        {label}
      </Text>
      {sub ? (
        <Text
          style={{
            marginTop: 4,
            fontFamily: fonts.mono.regular,
            fontSize: 12,
            color: t.textMuted,
            textAlign: 'center',
          }}
        >
          {sub}
        </Text>
      ) : null}
    </View>
  );
}
