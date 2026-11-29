import { Pressable, ScrollView, Text, View } from 'react-native';
import { SlidersHorizontal } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Chip } from '@/components/kit';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import type { ContentType } from '@/api/schemas';
import { TYPE_ORDER, TYPE_TAB } from './libraryModel';

/**
 * Content-type chips with the sort-and-filter button at the end of the row
 * (design ruling: no in-page filter field). Exclusive: All or one type; tapping
 * the active type returns to All. Inside a group the chips give way to
 * "N series in this group". The filter button fills primary with a count badge
 * while facets are on.
 * testIDs: `${prefix}chip-all`, `${prefix}chip-${type}`, `${prefix}btn-filter`.
 */
export function TypeChipsBar({
  counts,
  total,
  inGroupCount,
  facetCount,
  onFilter,
  prefix = '',
  gutter,
}: {
  counts: Record<ContentType, number>;
  total: number;
  /** Set inside a group: replaces the chips with a count line. */
  inGroupCount?: number | null | undefined;
  facetCount: number;
  onFilter: () => void;
  prefix?: string | undefined;
  gutter: number;
}) {
  const t = useTokens();
  const { contentTypes, setContentTypes } = useLibraryFilter();
  const on = facetCount > 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: gutter - 8 }}>
      {inGroupCount != null ? (
        <Text
          style={{
            flex: 1,
            paddingLeft: gutter,
            fontFamily: fonts.sans.regular,
            fontSize: 13.5,
            color: t.textMuted,
          }}
        >
          {`${inGroupCount} series in this group`}
        </Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 6, paddingLeft: gutter, paddingRight: 4 }}
        >
          <Chip
            testID={`${prefix}chip-all`}
            active={contentTypes.length === 0}
            count={total}
            onPress={() => setContentTypes([])}
          >
            All
          </Chip>
          {TYPE_ORDER.map((ct) => {
            const active = contentTypes.includes(ct);
            return (
              <Chip
                key={ct}
                testID={`${prefix}chip-${ct}`}
                kind={ct}
                active={active}
                count={counts[ct]}
                zero={counts[ct] === 0 && !active}
                onPress={() => setContentTypes(active ? [] : [ct])}
              >
                {TYPE_TAB[ct]}
              </Chip>
            );
          })}
        </ScrollView>
      )}
      <Pressable
        testID={`${prefix}btn-filter`}
        accessibilityRole="button"
        accessibilityLabel={on ? `Sort and filter, ${facetCount} on` : 'Sort and filter'}
        onPress={onFilter}
        style={({ pressed }) => ({
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: on ? t.primary : t.border,
          backgroundColor: on ? t.primary : pressed ? t.hover : t.elevated,
        })}
      >
        <SlidersHorizontal size={18} color={on ? t.primaryFg : t.text} />
        {on ? (
          <View
            style={{
              position: 'absolute',
              top: -4,
              right: -4,
              minWidth: 20,
              height: 20,
              borderRadius: 10,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: t.text,
              borderWidth: 2,
              borderColor: t.bg,
            }}
          >
            <Text style={{ fontFamily: fonts.mono.medium, fontSize: 10.5, color: t.bg }}>
              {facetCount}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}
