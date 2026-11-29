import { View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { Skeleton } from '@/components/kit';

/** Loading layout (mock `Skeleton`): hero card, shelf covers, a tile card. */
export function HomeSkeleton() {
  const t = useTokens();
  const card = {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.surface,
    padding: 16,
  };
  return (
    <View testID="home-skeleton" accessibilityLabel="Loading" style={{ gap: 16 }}>
      <View style={[card, { flexDirection: 'row', gap: 16 }]}>
        <Skeleton width={104} height={156} style={{ borderRadius: 10 }} />
        <View style={{ flex: 1, gap: 10, paddingTop: 8 }}>
          <Skeleton width={64} height={12} />
          <Skeleton width="100%" height={20} />
          <Skeleton width={96} height={12} />
          <View style={{ flex: 1 }} />
          <Skeleton width="100%" height={8} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} width={112} height={168} style={{ borderRadius: 8 }} />
        ))}
      </View>
      <View style={card}>
        <Skeleton width={128} height={16} />
        <View style={{ marginTop: 16, gap: 8 }}>
          {[0, 1].map((r) => (
            <View key={r} style={{ flexDirection: 'row', gap: 8 }}>
              <Skeleton width="48%" height={68} style={{ borderRadius: 16 }} />
              <Skeleton width="48%" height={68} style={{ borderRadius: 16 }} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
