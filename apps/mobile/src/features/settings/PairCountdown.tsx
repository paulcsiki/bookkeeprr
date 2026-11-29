import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform, View, Text } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { formatCountdown, formatCountdownLong, REFRESH_THRESHOLD_MS } from '@bookkeeprr/logic';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';

const SIZE = 44;
const STROKE = 4;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Warn while the code has time left, err once it is about to be refreshed. */
export function countdownTone(remainingMs: number): 'warn' | 'err' {
  return remainingMs <= REFRESH_THRESHOLD_MS ? 'err' : 'warn';
}

/** Whole-minute spoken form, e.g. "Code expires in about 5 minutes". */
export function countdownAnnouncement(remainingMs: number): string {
  const minutes = Math.ceil(Math.max(0, remainingMs) / 60_000);
  if (minutes <= 0) return 'Code expired';
  return `Code expires in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

interface Props {
  remainingMs: number;
  totalMs: number;
}

/** Countdown ring for the pairing code, ported from the web dialog. */
export function PairCountdown({ remainingMs, totalMs }: Props) {
  const t = useTokens();
  const clamped = Math.max(0, remainingMs);
  const fraction = totalMs > 0 ? Math.min(1, clamped / totalMs) : 0;
  const stroke = countdownTone(remainingMs) === 'err' ? t.err : t.warn;
  // Screen readers get an update once a minute, not every second. Android
  // speaks the live region below; iOS ignores live regions, so announce there
  // whenever the rounded minute changes (not on first mount).
  const announcement = countdownAnnouncement(clamped);
  const lastAnnounced = useRef(announcement);
  useEffect(() => {
    if (lastAnnounced.current === announcement) return;
    lastAnnounced.current = announcement;
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
      <View
        style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke={t.border}
            strokeWidth={STROKE}
          />
          <Circle
            testID="pair-countdown-arc"
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke={stroke}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
            strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
            rotation={-90}
            originX={SIZE / 2}
            originY={SIZE / 2}
          />
        </Svg>
        <Text
          testID="pair-countdown-time"
          style={{ fontFamily: fonts.mono.regular, fontSize: 10, color: t.text }}
        >
          {formatCountdown(clamped)}
        </Text>
      </View>
      <Text
        style={[text.bodySm, { color: t.textMuted, flexShrink: 1 }]}
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        {`Code expires in ${formatCountdownLong(clamped)}`}
      </Text>
      <Text
        testID="pair-countdown-live"
        accessibilityLiveRegion="polite"
        style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
      >
        {announcement}
      </Text>
    </View>
  );
}
