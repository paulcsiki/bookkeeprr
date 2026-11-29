import { Pressable, Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { AdaptiveSheet, useKitPlatform } from '@/components/kit';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import type { SeriesSummary } from '@/api/schemas';
import {
  FRESH_OPTIONS,
  HEALTH_OPTIONS,
  MON_OPTIONS,
  READ_OPTIONS,
  facetCounts,
} from '../libraryModel';
import { FacetChips, Section } from '../LibraryFilterSheet';

/**
 * Tablet filters sheet (design `FilterSheet`): Reading, Monitoring, On disk
 * and Arrivals facet chips with live counts, "N series match" and Reset. Sort,
 * view and cover size live on the toolbar, so they are not repeated here.
 * iPad form sheet with X / check ("Show N"), Android side sheet with Save-style
 * actions pinned at the bottom. `pool` = rows after the type chip and search,
 * before the facets.
 * testIDs: `filter-sheet`, `filter-read-*`, `filter-mon-*`, `filter-health-*`,
 * `filter-fresh-*`, `btn-filter-reset`; `sheet-done` shows "Show N series".
 */
export function TabletFilterSheet({
  open,
  onClose,
  pool,
  shown,
}: {
  open: boolean;
  onClose: () => void;
  pool: SeriesSummary[];
  shown: number;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const f = useLibraryFilter();
  const facets = { contentTypes: [], read: f.read, mon: f.mon, health: f.health, fresh: f.fresh };
  const active = f.facetCount() > 0;
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Filters"
      title="Filters"
      onDone={onClose}
      doneLabel={shown === 0 ? 'No series match' : `Show ${shown}`}
      doneDisabled={shown === 0}
      testID="filter-sheet"
    >
      <View style={{ gap: 24 }}>
        <Section title="Reading">
          <FacetChips
            prefix="filter-read"
            value={f.read}
            options={READ_OPTIONS}
            counts={facetCounts(pool, facets, 'read', READ_OPTIONS)}
            onChange={f.setRead}
          />
        </Section>
        <Section title="Monitoring">
          <FacetChips
            prefix="filter-mon"
            value={f.mon}
            options={MON_OPTIONS}
            counts={facetCounts(pool, facets, 'mon', MON_OPTIONS)}
            onChange={f.setMon}
          />
        </Section>
        <Section title="On disk">
          <FacetChips
            prefix="filter-health"
            value={f.health}
            options={HEALTH_OPTIONS}
            counts={facetCounts(pool, facets, 'health', HEALTH_OPTIONS)}
            dots={{ complete: t.ok, missing: t.warn, downloading: t.info, error: t.err }}
            onChange={f.setHealth}
          />
        </Section>
        <Section title="Arrivals">
          <FacetChips
            prefix="filter-fresh"
            value={f.fresh}
            options={FRESH_OPTIONS}
            counts={facetCounts(pool, facets, 'fresh', FRESH_OPTIONS)}
            dots={{ new: t.primary }}
            onChange={f.setFresh}
          />
        </Section>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTopWidth: 1,
            borderTopColor: t.border,
            paddingTop: 16,
          }}
        >
          <Text
            testID="filter-match-count"
            style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.textMuted }}
          >
            {`${shown} series match`}
          </Text>
          <Pressable
            testID="btn-filter-reset"
            accessibilityRole="button"
            accessibilityState={{ disabled: !active }}
            disabled={!active}
            onPress={() => {
              f.setRead('all');
              f.setMon('all');
              f.setHealth('all');
              f.setFresh('all');
            }}
            style={({ pressed }) => ({
              minHeight: 40,
              paddingHorizontal: 12,
              justifyContent: 'center',
              borderRadius: android ? 20 : 0,
              opacity: active ? 1 : 0.4,
              backgroundColor: pressed && android ? t.hover : 'transparent',
            })}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.primary }}>
              Reset filters
            </Text>
          </Pressable>
        </View>
      </View>
    </AdaptiveSheet>
  );
}
