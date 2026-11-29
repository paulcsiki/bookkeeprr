import { Pressable, Text, View } from 'react-native';
import { Download } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Cover } from '@/components/Cover';
import { TypePill, useDeviceNoun } from '@/components/kit';
import type { OfflineSeriesRow } from '@/features/system/offlineContent';
import { CornerDisc } from './GridCard';
import { LibraryRowShell } from './ListRow';

const volumesLine = (n: number, device: string) =>
  `${n} ${n === 1 ? 'volume' : 'volumes'} on ${device}`;

/** Grid tile for a series saved on this phone (offline library). */
export function OfflineTile({ row, onPress }: { row: OfflineSeriesRow; onPress: () => void }) {
  const t = useTokens();
  const device = useDeviceNoun();
  return (
    <Pressable
      testID={`offline-series-${row.readableKey}`}
      accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${volumesLine(row.volumeCount, device)}`}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
    >
      <Cover uri={row.coverUrl} type={row.contentType} title={row.title}>
        <View style={{ position: 'absolute', top: 6, left: 6, zIndex: 2 }}>
          <TypePill type={row.contentType} size="xs" />
        </View>
        <View style={{ position: 'absolute', bottom: 8, right: 6, zIndex: 2 }}>
          <CornerDisc bg={t.elevated2} label={`On ${device}`}>
            <Download size={12} color={t.text} />
          </CornerDisc>
        </View>
      </Cover>
      <Text
        numberOfLines={2}
        style={{ marginTop: 6, fontFamily: fonts.sans.semibold, fontSize: 13, color: t.text }}
      >
        {row.title}
      </Text>
      <Text style={{ fontFamily: fonts.mono.regular, fontSize: 10.5, color: t.textMuted }}>
        {`${row.volumeCount} ${row.volumeCount === 1 ? 'vol' : 'vols'}`}
      </Text>
    </Pressable>
  );
}

/** List row for a series saved on this phone. */
export function OfflineRow({ row, onPress }: { row: OfflineSeriesRow; onPress: () => void }) {
  const t = useTokens();
  const device = useDeviceNoun();
  return (
    <LibraryRowShell
      testID={`offline-series-${row.readableKey}`}
      label={`${row.title}, ${volumesLine(row.volumeCount, device)}`}
      onPress={onPress}
      leading={
        <Cover uri={row.coverUrl} type={row.contentType} title={row.title} size="sm" radius={6} />
      }
    >
      <Text
        numberOfLines={1}
        style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
      >
        {row.title}
      </Text>
      <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <TypePill type={row.contentType} size="xs" />
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
          {volumesLine(row.volumeCount, device)}
        </Text>
      </View>
    </LibraryRowShell>
  );
}
