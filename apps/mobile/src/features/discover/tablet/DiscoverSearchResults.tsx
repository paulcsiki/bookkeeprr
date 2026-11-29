import { Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import { DiscoverScope } from '@/features/search/DiscoverScope';
import { DISCOVER_TYPES, TYPE_TAB, gridColumns } from '@/features/discover/model';

/**
 * Android tablet Discover search results (design `AndroidResults`), shown in
 * the page under the docked bar: scope chips (All types + the five types,
 * a check when selected), then the Discover scope of the global search (source
 * chips, sources-down banner, count and a card grid). `width` is the column
 * the grid lays out in. testIDs: `discover-scope-<type|all>`, plus
 * `search-discover-*` from the scope.
 */
export function DiscoverSearchResults({
  q,
  provider,
  scope,
  onScope,
  width,
  onOpenSeries,
}: {
  q: string;
  /** Discover's source filter, when the search scope is the page's type. */
  provider?: string | undefined;
  scope: ContentType | 'all';
  onScope: (s: ContentType | 'all') => void;
  width: number;
  onOpenSeries: (seriesId: number) => void;
}) {
  const t = useTokens();
  return (
    <View testID="discover-search-results" style={{ paddingTop: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {(['all', ...DISCOVER_TYPES] as const).map((x) => {
          const on = scope === x;
          return (
            <Pressable
              key={x}
              testID={`discover-scope-${x}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onScope(x)}
              style={{
                height: 32,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingLeft: on ? 8 : 12,
                paddingRight: 12,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: on ? t.primary : t.border,
                backgroundColor: on ? t.primary : t.elevated,
              }}
            >
              {on ? <Check size={14} color={t.primaryFg} /> : null}
              <Text
                style={{
                  fontFamily: fonts.sans.medium,
                  fontSize: 13,
                  color: on ? t.primaryFg : t.text,
                }}
              >
                {x === 'all' ? 'All types' : TYPE_TAB[x]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <DiscoverScope
        q={q}
        submitted={q}
        type={scope}
        provider={provider}
        onOpenSeries={onOpenSeries}
        onSearchAllTypes={scope === 'all' ? undefined : () => onScope('all')}
        contentWidth={width}
        columns={gridColumns(width)}
      />
    </View>
  );
}
