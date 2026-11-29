import { ScrollView, View, Text, Pressable } from 'react-native';
import { Cover } from '@/components/Cover';
import { ContentTypePill } from '@/components/Pill';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';

// Empty-cover gradient hues per content type.
export const HUE: Record<ContentType, number> = {
  manga: 12,
  novel: 220,
  comic: 45,
  ebook: 160,
  audio: 290,
};

export interface RailCard {
  key: string;
  title: string;
  sub: string;
  contentType: ContentType;
  coverUrl: string | null;
  soon?: boolean;
  onPress?: () => void;
}

/** A horizontal rail of cover cards (recently added / upcoming releases). */
export function CoverRail({ items }: { items: RailCard[] }) {
  const t = useTokens();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 12 }}
    >
      {items.map((it) => (
        <Pressable key={it.key} onPress={it.onPress} style={{ width: 118 }}>
          <Cover uri={it.coverUrl} hue={HUE[it.contentType]} title={it.title}>
            <View style={{ position: 'absolute', top: 7, left: 7 }}>
              <ContentTypePill type={it.contentType} size="xs" />
            </View>
          </Cover>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.medium, fontSize: 12, color: t.text, marginTop: 6 }}
          >
            {it.title}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              fontFamily: fonts.mono.regular,
              fontSize: 9,
              letterSpacing: 0.3,
              textTransform: 'uppercase',
              color: it.soon ? t.warn : t.textMuted,
              marginTop: 2,
            }}
          >
            {it.sub}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
