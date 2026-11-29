import { useEffect, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TriangleAlert, X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import type { Download } from '@/api/schemas';
import { kindOf } from './failureKinds';

const DISMISS_KEY = 'bookkeeprr.activity.failBannerDismissed';

/** One-line summary of the failed downloads, dismissed per failed-count. */
export function FailureBanner({ rows }: { rows: Download[] }) {
  const t = useTokens();
  const failed = rows.filter((r) => r.status === 'failed');
  const total = failed.length;
  const [loaded, setLoaded] = useState(false);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const v = await AsyncStorage.getItem(DISMISS_KEY);
        if (alive && v !== null) setDismissedAt(Number(v));
      } catch {
        /* storage unavailable: show the banner */
      }
      if (alive) setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!loaded || total === 0 || dismissedAt === total) return null;

  const n = (k: string): number => failed.filter((r) => kindOf(r) === k).length;
  const parts = (
    [
      [n('stalled'), 'stalled'],
      [n('health_rejected'), 'health check rejected'],
      [n('missing'), 'missing'],
    ] as const
  )
    .filter(([c]) => c > 0)
    .map(([c, l]) => `${c} ${l}`);
  const noun = total === 1 ? 'download' : 'downloads';
  const head =
    parts.length > 0 ? `${total} failed ${noun}: ${parts.join(', ')}.` : `${total} failed ${noun}.`;

  const dismiss = (): void => {
    setDismissedAt(total);
    AsyncStorage.setItem(DISMISS_KEY, String(total)).catch(() => {
      /* storage unavailable: dismissed for this view only */
    });
  };

  return (
    <View
      testID="failure-banner"
      accessibilityRole="alert"
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        marginHorizontal: 14,
        marginTop: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: t.border,
        borderLeftWidth: 2,
        borderLeftColor: t.warn,
        backgroundColor: t.surface,
      }}
    >
      <TriangleAlert size={16} color={t.warn} strokeWidth={2} style={{ marginTop: 2 }} />
      <Text style={[text.bodySm, { color: t.text, flex: 1 }]}>
        {`${head} Stalls usually resolve with a re-search.`}
      </Text>
      <Pressable
        testID="failure-banner-dismiss"
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        hitSlop={8}
        onPress={dismiss}
      >
        <X size={16} color={t.textMuted} strokeWidth={2} />
      </Pressable>
    </View>
  );
}
