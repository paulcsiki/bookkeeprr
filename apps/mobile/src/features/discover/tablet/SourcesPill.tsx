import { Pressable, Text, View } from 'react-native';
import { ChevronDown, Globe } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/**
 * Tablet Discover header control (design: "N sources ready" pill): the
 * ready count, a solid warn chip when sources need attention, a chevron.
 * Opens the Metadata sources sheet. testIDs: `discover-sources`,
 * `discover-sources-badge` (the warn chip).
 */
export function SourcesPill({
  ready,
  attention,
  onPress,
}: {
  ready: number;
  attention: number;
  onPress: () => void;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID="discover-sources"
      accessibilityRole="button"
      accessibilityLabel={`${ready} sources ready, ${attention} need attention`}
      onPress={onPress}
      style={({ pressed }) => ({
        height: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 14,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: pressed ? t.hover : t.elevated,
      })}
    >
      <Globe size={16} color={t.text} />
      <Text style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.text }}>
        <Text style={{ fontFamily: fonts.mono.medium }}>{ready}</Text> sources ready
      </Text>
      {attention > 0 ? (
        <View
          testID="discover-sources-badge"
          style={{
            borderRadius: 999,
            paddingHorizontal: 8,
            paddingVertical: 2,
            backgroundColor: t.warn,
          }}
        >
          <Text style={{ fontFamily: fonts.mono.medium, fontSize: 11, color: t.warnOn }}>
            {`${attention} need attention`}
          </Text>
        </View>
      ) : null}
      <ChevronDown size={16} color={t.textMuted} />
    </Pressable>
  );
}
