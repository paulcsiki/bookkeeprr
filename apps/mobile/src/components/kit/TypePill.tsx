import { Text, View } from 'react-native';
import type { ContentType } from '@/api/schemas';
import { useTokens } from '@/theme/ThemeProvider';
import type { Tokens } from '@/theme/tokens';
import { fonts } from '@/theme/typography';

/** Full content-type names (mock TYPE_NAME). */
export const TYPE_NAME: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comic',
  novel: 'Light novel',
  ebook: 'eBook',
  audio: 'Audiobook',
};

/** Short names for the `xs` pill and tight rows. */
export const TYPE_SHORT: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comic',
  novel: 'Novel',
  ebook: 'eBook',
  audio: 'Audio',
};

/** The fixed accent colour for a content type. */
export function typeColor(t: Tokens, type: ContentType): string {
  return { manga: t.manga, comic: t.comic, novel: t.novel, ebook: t.ebook, audio: t.audio }[type];
}

/**
 * Solid content-type pill (never translucent): the type accent as the fill with
 * the dark `statusFg` ink, mono uppercase. `xs` uses the short label.
 */
export function TypePill({
  type,
  size = 'sm',
  testID,
}: {
  type: ContentType;
  size?: 'xs' | 'sm' | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const xs = size === 'xs';
  return (
    <View
      testID={testID ?? `type-pill-${type}`}
      accessibilityLabel={TYPE_NAME[type]}
      style={{
        alignSelf: 'flex-start',
        flexShrink: 0,
        borderRadius: 999,
        paddingHorizontal: xs ? 6 : 8,
        paddingVertical: xs ? 3 : 4,
        backgroundColor: typeColor(t, type),
      }}
    >
      <Text
        style={{
          fontFamily: fonts.mono.medium,
          fontSize: xs ? 9.5 : 10.5,
          lineHeight: xs ? 11 : 12,
          letterSpacing: xs ? 0.95 : 1.26,
          textTransform: 'uppercase',
          color: t.statusFg,
        }}
      >
        {xs ? TYPE_SHORT[type] : TYPE_NAME[type]}
      </Text>
    </View>
  );
}
