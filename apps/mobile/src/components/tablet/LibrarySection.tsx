import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import type { ContentType } from '@/api/schemas';
import { useLibrary } from '@/api/hooks/useLibrary';
import { typeCounts } from '@/features/library/libraryModel';
import { CONTENT_TYPE_ORDER } from '@/navigation/tabletNav';
import { TYPE_PLURAL, typeColor } from '@/components/kit';

/**
 * The sidebar / expanded rail's collapsible "Library" section: the five
 * content types with their series counts. Picking one filters the Library by
 * that type (the caller sets the filter and opens Library). Counts come from
 * the cached library list (the same query the Library screen uses).
 * `compact` is the Android rail's pill-shaped rows.
 * testIDs: `${prefix}-library-toggle`, `${prefix}-type-${type}`.
 */
export function LibrarySection({
  prefix,
  activeType,
  onType,
  compact,
}: {
  prefix: string;
  activeType?: ContentType | null | undefined;
  onType: (type: ContentType) => void;
  compact?: boolean | undefined;
}) {
  const t = useTokens();
  const [open, setOpen] = useState(true);
  const lib = useLibrary({ sort: 'added_at:desc' });
  const counts = useMemo(() => typeCounts(lib.data?.rows ?? []), [lib.data]);
  return (
    <View style={{ marginTop: 16 }}>
      <Pressable
        testID={`${prefix}-library-toggle`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{
          height: 36,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: compact ? 16 : 12,
        }}
      >
        <Text
          style={{ flex: 1, fontFamily: fonts.sans.semibold, fontSize: 13, color: t.textMuted }}
        >
          Library
        </Text>
        <View style={{ transform: [{ rotate: open ? '0deg' : '-90deg' }] }}>
          <ChevronDown size={16} color={t.textMuted} />
        </View>
      </Pressable>
      {open
        ? CONTENT_TYPE_ORDER.map((type) => {
            const on = activeType === type;
            return (
              <Pressable
                key={type}
                testID={`${prefix}-type-${type}`}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => onType(type)}
                style={({ pressed }) => ({
                  height: 40,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: compact ? 16 : 12,
                  borderRadius: compact ? 20 : 12,
                  backgroundColor: on ? t.elevated2 : pressed ? t.hover : TRANSPARENT,
                })}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    backgroundColor: typeColor(t, type),
                  }}
                />
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    fontFamily: on ? fonts.sans.semibold : fonts.sans.regular,
                    fontSize: 14.5,
                    color: t.text,
                  }}
                >
                  {TYPE_PLURAL[type]}
                </Text>
                <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
                  {lib.data ? counts[type] : ''}
                </Text>
              </Pressable>
            );
          })
        : null}
    </View>
  );
}
