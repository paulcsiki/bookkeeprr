import { Text, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Eyebrow } from '@/components/kit';
import type { Download } from '@/api/schemas';
import { formatBytes, formatSpeed } from '../activityMeta';
import { doneInLabel, queueSummary } from '../model';
import { SPARK_H, SPARK_W, useSpeedPoints } from '../QueueSummaryCard';

/**
 * The queue summary as one wide card (tablet design): Speed, Left and Done in,
 * the sparkline filling the middle, the client dots on the end. Same numbers
 * and device-sampled history as the phone card.
 */
export function QueueSummaryRow({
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
  const mono = { fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted };
  return (
    <View
      testID="activity-queue-summary"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 32,
        rowGap: 12,
        marginBottom: 16,
        paddingHorizontal: 20,
        paddingVertical: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      {stats.map(([k, v]) => (
        <View key={k}>
          <Eyebrow>{k}</Eyebrow>
          <Text
            style={{
              marginTop: 2,
              fontFamily: fonts.display.semibold,
              fontSize: 20,
              color: t.text,
            }}
          >
            {v}
          </Text>
        </View>
      ))}
      <Svg
        height={40}
        viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
        preserveAspectRatio="none"
        style={{ flex: 1, minWidth: 200 }}
        accessibilityLabel="Speed over the last 10 minutes"
      >
        <Polyline points={points} fill="none" stroke={t.info} strokeWidth={1.6} />
      </Svg>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {dot(torrentDown ? t.err : t.ok)}
          <Text style={mono}>{torrentClient}</Text>
        </View>
        {showSuwayomi ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {dot(t.ok)}
            <Text style={mono}>Suwayomi</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
