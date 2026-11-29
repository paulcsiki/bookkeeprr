import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/**
 * Collapsible group of fields (design `<details>`: Claims, Header names): an
 * `elevated` box whose header shows the label and a mono summary of the
 * current values, and opens to the fields. testIDs: `${testID}` (the header
 * button) and `${testID}-body`.
 */
export function Disclosure({
  label,
  summary,
  children,
  testID,
}: {
  label: string;
  summary: string;
  children: ReactNode;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const [open, setOpen] = useState(false);
  return (
    <View
      style={{
        borderRadius: 12,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.elevated,
        overflow: 'hidden',
      }}
    >
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={label}
        onPress={() => setOpen((v) => !v)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          minHeight: 48,
          paddingHorizontal: 14,
        }}
      >
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}>
          {label}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            textAlign: 'right',
            fontFamily: fonts.mono.regular,
            fontSize: 11.5,
            color: t.textMuted,
          }}
        >
          {summary}
        </Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <ChevronDown size={16} color={t.textMuted} />
        </View>
      </Pressable>
      {open ? (
        <View
          testID={testID ? `${testID}-body` : undefined}
          style={{ gap: 14, padding: 14, borderTopWidth: 1, borderTopColor: t.border }}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}
