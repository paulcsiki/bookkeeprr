import { View, type ViewStyle } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';

/**
 * Thin progress bar (mock `Progress`): 4px, `elevated2` track, primary fill.
 * `pct` is clamped to 0..100. `tone` swaps the fill for a status colour.
 */
export function ProgressBar({
  pct,
  tone = 'primary',
  height = 4,
  style,
  testID = 'progress-bar',
}: {
  pct: number;
  tone?: 'primary' | 'ok' | 'warn' | 'err' | 'info' | 'neutral' | undefined;
  height?: number | undefined;
  style?: ViewStyle | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const value = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const fill = {
    primary: t.primary,
    ok: t.ok,
    warn: t.warn,
    err: t.err,
    info: t.info,
    neutral: t.textMuted,
  }[tone];
  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value) }}
      style={[
        { height, borderRadius: 999, overflow: 'hidden', backgroundColor: t.elevated2 },
        style,
      ]}
    >
      <View
        testID={`${testID}-fill`}
        style={{ height: '100%', width: `${value}%`, borderRadius: 999, backgroundColor: fill }}
      />
    </View>
  );
}
