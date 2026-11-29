import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Check } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import {
  Button,
  Chip,
  Eyebrow,
  Segmented,
  Sheet,
  SheetHeader,
  sheetListStyle,
} from '@/components/kit';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import type { SeriesSummary } from '@/api/schemas';
import {
  FRESH_OPTIONS,
  HEALTH_OPTIONS,
  MON_OPTIONS,
  READ_OPTIONS,
  SORT_OPTIONS,
  facetCounts,
} from './libraryModel';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Eyebrow>{title}</Eyebrow>
      {children}
    </View>
  );
}

export function FacetChips<T extends string>({
  value,
  options,
  counts,
  onChange,
  prefix,
  dots,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  counts: Record<string, number>;
  onChange: (v: T) => void;
  prefix: string;
  /** Solid colour dot per option (the On disk facet mirrors the card dots). */
  dots?: Partial<Record<string, string>> | undefined;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {options.map((o) => (
        <Chip
          key={o.value}
          testID={`${prefix}-${o.value}`}
          active={value === o.value}
          count={counts[o.value] ?? 0}
          dot={dots?.[o.value]}
          dotShape="round"
          onPress={() => onChange(o.value)}
        >
          {o.label}
        </Chip>
      ))}
    </View>
  );
}

/**
 * Sort and filter sheet (mock `FilterSheet`): View (grid / list), Sort by
 * (radio list), Reading / Monitoring / On disk facet chips with live counts,
 * then "Show N series". Reset returns facets and sort to their defaults. The
 * content type lives on the page's chip row, not here.
 * `pool` = rows after the type chip and search, before the facets.
 */
export function LibraryFilterSheet({
  open,
  onClose,
  pool,
  shown,
  coverSizes = false,
}: {
  open: boolean;
  onClose: () => void;
  pool: SeriesSummary[];
  shown: number;
  /** Phone grid: offer the S / M / L cover size (4 / 3 / 2 columns). */
  coverSizes?: boolean | undefined;
}) {
  const t = useTokens();
  const { height } = useWindowDimensions();
  const f = useLibraryFilter();
  const facets = {
    contentTypes: [],
    read: f.read,
    mon: f.mon,
    health: f.health,
    fresh: f.fresh,
  };
  const dirty = f.facetCount() > 0 || f.sort !== 'added_at:desc';
  return (
    <Sheet
      selfScrolling
      open={open}
      onClose={onClose}
      label="Sort and filter"
      tall
      testID="filter-sheet"
    >
      <SheetHeader
        title="Sort and filter"
        onClose={onClose}
        extra={
          <Pressable
            testID="btn-filter-reset"
            accessibilityRole="button"
            accessibilityState={{ disabled: !dirty }}
            disabled={!dirty}
            onPress={() => {
              f.setRead('all');
              f.setMon('all');
              f.setHealth('all');
              f.setFresh('all');
              f.setSort('added_at:desc');
            }}
            style={{ minHeight: 44, justifyContent: 'center', opacity: dirty ? 1 : 0.4 }}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.primary }}>
              Reset
            </Text>
          </Pressable>
        }
      />
      <ScrollView
        style={sheetListStyle(height, 0.6)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 20 }}
      >
        <Section title="View">
          <Segmented
            label="View"
            testID="filter-view"
            value={f.view}
            onChange={f.setView}
            options={[
              { value: 'grid', label: 'Grid' },
              { value: 'list', label: 'List' },
            ]}
          />
        </Section>
        {coverSizes && f.view === 'grid' ? (
          <Section title="Cover size">
            <Segmented
              label="Cover size"
              testID="filter-cover-size"
              value={f.coverSize}
              onChange={f.setCoverSize}
              options={[
                { value: 's', label: 'Small' },
                { value: 'm', label: 'Medium' },
                { value: 'l', label: 'Large' },
              ]}
            />
          </Section>
        ) : null}
        <Section title="Sort by">
          <View
            accessibilityRole="radiogroup"
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.elevated,
              overflow: 'hidden',
            }}
          >
            {SORT_OPTIONS.map((o, i) => {
              const on = f.sort === o.value;
              return (
                <Pressable
                  key={o.value}
                  testID={`filter-sort-${o.value}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => f.setSort(o.value)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    minHeight: 48,
                    paddingHorizontal: 14,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: t.border,
                    backgroundColor: pressed ? t.hover : TRANSPARENT,
                  })}
                >
                  <Text
                    style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}
                  >
                    {o.label}
                  </Text>
                  {on ? <Check size={18} color={t.primary} /> : null}
                </Pressable>
              );
            })}
          </View>
        </Section>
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
      </ScrollView>
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          borderTopWidth: 1,
          borderTopColor: t.border,
        }}
      >
        <Button
          testID="btn-filter-apply"
          size="lg"
          label={shown === 0 ? 'No series match' : `Show ${shown} series`}
          disabled={shown === 0}
          onPress={onClose}
        />
      </View>
    </Sheet>
  );
}
