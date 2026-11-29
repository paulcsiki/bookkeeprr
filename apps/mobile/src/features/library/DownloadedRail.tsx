import { View, Text, ScrollView, Pressable } from 'react-native';
import { count } from '@bookkeeprr/logic';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Cover, Eyebrow, TypePill, useDeviceNoun } from '@/components/kit';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';

/**
 * Horizontal rail of the user's downloaded readables (Home, offline only):
 * kit covers (the cached `file://` copy, so it renders with no network) with a
 * type pill, the title and a mono volume count. Bleeds to the screen edges
 * inside the 20px gutter. Returns null when empty; the Home screen owns the
 * empty-state copy.
 */
export function DownloadedRail({
  items,
  onOpen,
}: {
  items: OfflineItem[];
  onOpen: (item: OfflineItem) => void;
}) {
  const t = useTokens();
  const device = useDeviceNoun();
  if (items.length === 0) return null;
  return (
    <View testID="downloaded-rail">
      <View style={{ paddingHorizontal: 2 }}>
        <Eyebrow>{`On ${device}`}</Eyebrow>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -20, marginTop: 8 }}
        contentContainerStyle={{ gap: 12, paddingHorizontal: 20, paddingBottom: 4 }}
      >
        {items.map((item) => (
          <Pressable
            key={item.readableKey}
            testID={`downloaded-card-${item.readableKey}`}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            onPress={() => onOpen(item)}
            style={({ pressed }) => ({ width: 112, opacity: pressed ? 0.8 : 1 })}
          >
            <Cover uri={item.coverUrl} title={item.title} type={item.contentType}>
              <View style={{ position: 'absolute', top: 6, left: 6 }}>
                <TypePill type={item.contentType} size="xs" />
              </View>
            </Cover>
            <Text
              numberOfLines={1}
              style={{ marginTop: 6, fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}
            >
              {item.title}
            </Text>
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
              {count(item.volumeCount, 'volume')}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
