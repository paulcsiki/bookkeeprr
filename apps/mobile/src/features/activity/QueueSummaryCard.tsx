import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Eyebrow } from '@/components/kit';
import type { Download } from '@/api/schemas';
import { formatBytes, formatSpeed } from './activityMeta';
import { doneInLabel, queueSummary } from './model';

/** Speed samples kept for the sparkline: one per 5s poll = the last 10 minutes. */
const MAX_SAMPLES = 120;
export const SPARK_W = 190;
export const SPARK_H = 32;
const W = SPARK_W;
const H = SPARK_H;

/**
 * Polyline points of the device-sampled speed history: one sample per refetch
 * (`tick`), not per render, for an evenly spaced last-10-minutes line.
 */
export function useSpeedPoints(speed: number, tick: number): string {
  const [samples, setSamples] = useState<number[]>([]);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  useEffect(() => {
    setSamples((prev) => [...prev, speedRef.current].slice(-MAX_SAMPLES));
  }, [tick]);
  const max = Math.max(1, ...samples);
  return samples.length > 1
    ? samples
        .map(
          (v, i) =>
            `${((i / (samples.length - 1)) * W).toFixed(1)},${(H - 1 - (v / max) * (H - 2)).toFixed(1)}`,
        )
        .join(' ')
    : `0,${H - 1} ${W},${H - 1}`;
}

/**
 * Queue summary (mock section above the queue): Speed, Left, Done in, a speed
 * sparkline sampled on this device once per poll (`tick`), and client dots.
 */
export function QueueSummaryCard({
  rows,
  now,
  tick,
  torrentClient,
  torrentDown,
  showSuwayomi,
}: {
  rows: Download[];
  now: number;
  tick: number;
  torrentClient: string;
  torrentDown: boolean;
  showSuwayomi: boolean;
}) {
  const t = useTokens();
  const s = queueSummary(rows, now);
  const points = useSpeedPoints(s.speed, tick);
  const stats: [string, string][] = [
    ['Speed', formatSpeed(s.speed)],
    ['Left', formatBytes(s.left)],
    ['Done in', doneInLabel(s.doneIn)],
  ];
  const dot = (color: string) => (
    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
  );
  const mono = { fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted };
  return (
    <View
      testID="activity-queue-summary"
      style={{
        marginBottom: 12,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {stats.map(([k, v]) => (
          <View key={k} style={{ flex: 1 }}>
            <Eyebrow>{k}</Eyebrow>
            <Text
              numberOfLines={1}
              style={{
                marginTop: 2,
                fontFamily: fonts.display.semibold,
                fontSize: 17,
                color: t.text,
              }}
            >
              {v}
            </Text>
          </View>
        ))}
      </View>
      <Svg
        width="100%"
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        style={{ marginTop: 12 }}
        accessibilityLabel="Speed over the last 10 minutes"
      >
        <Polyline points={points} fill="none" stroke={t.info} strokeWidth={1.6} />
      </Svg>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {dot(torrentDown ? t.err : t.ok)}
          <Text style={mono}>{torrentClient}</Text>
        </View>
        {showSuwayomi ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {dot(t.ok)}
            <Text style={mono}>Suwayomi</Text>
          </View>
        ) : null}
        <Text style={[mono, { marginLeft: 'auto' }]}>last 10 min</Text>
      </View>
    </View>
  );
}
