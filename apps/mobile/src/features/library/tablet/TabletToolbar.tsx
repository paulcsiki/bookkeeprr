import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, type GestureResponderEvent } from 'react-native';
import { ArrowUpDown, FolderPlus, LayoutGrid, List, SlidersHorizontal } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { mixSolid, TRANSPARENT } from '@/theme/color';
import { Chip, useKitPlatform } from '@/components/kit';
import type { ContentType } from '@/api/schemas';
import type { LibraryCoverSize, LibrarySort, LibraryView } from '@/state/libraryFilterStore';
import { TYPE_ORDER, TYPE_TAB, sortLabel } from '../libraryModel';

/** One round tool button of the toolbar (iPad filled, Android outlined). */
function Tool({
  testID,
  label,
  onPress,
  active,
  children,
}: {
  testID: string;
  label: string;
  onPress: (e: GestureResponderEvent) => void;
  active?: boolean;
  children: ReactNode;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: active ? t.primary : android ? t.textMuted : t.border,
        backgroundColor: active
          ? t.primary
          : pressed
            ? t.hover
            : android
              ? TRANSPARENT
              : t.elevated,
      })}
    >
      {children}
    </Pressable>
  );
}

/** A capsule of icon / letter segments (View, Cover size). */
function Capsule<T extends string>({
  label,
  value,
  onChange,
  options,
  testPrefix,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: ReadonlyArray<{ value: T; a11y: string; node: (color: string) => ReactNode }>;
  testPrefix: string;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const tonal = mixSolid(t.primary, t.surface, 0.3);
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        overflow: 'hidden',
        borderRadius: 999,
        borderWidth: 1,
        borderColor: android ? t.textMuted : t.border,
        backgroundColor: android ? TRANSPARENT : t.sunken,
        padding: android ? 0 : 2,
      }}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        const ink = on ? (android ? t.text : t.primaryFg) : t.textMuted;
        return (
          <Pressable
            key={o.value}
            testID={`${testPrefix}-${o.value}`}
            accessibilityRole="radio"
            accessibilityLabel={o.a11y}
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            style={{
              width: 44,
              height: 36,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: android ? 0 : 18,
              borderLeftWidth: android && i > 0 ? 1 : 0,
              borderLeftColor: t.textMuted,
              backgroundColor: on ? (android ? tonal : t.primary) : TRANSPARENT,
            }}
          >
            {o.node(ink)}
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * The tablet Library toolbar (design: "type chips (scroll) + filters, sort,
 * view, new group"): content-type chips with counts on the leading side (or
 * "N series in this group"), then Filters (count badge), Sort (opens a context
 * menu), the grid / list switch, the S / M / L cover size (grid only) and New
 * group (admins). Sits on `bg` and gains a hairline once content scrolls
 * under it (Android: `elevated`).
 * testIDs: `library-toolbar`, `chip-all`, `chip-${type}`, `btn-filter`,
 * `library-sort`, `library-view-${grid|list}`, `library-cover-${s|m|l}`,
 * `btn-new-group`.
 */
export function TabletToolbar({
  counts,
  total,
  inGroupCount,
  contentTypes,
  onContentTypes,
  facetCount,
  sort,
  view,
  coverSize,
  scrolled,
  onFilter,
  onSort,
  onView,
  onCoverSize,
  onNewGroup,
  gutter,
}: {
  counts: Record<ContentType, number>;
  total: number;
  inGroupCount: number | null;
  contentTypes: ContentType[];
  onContentTypes: (t: ContentType[]) => void;
  facetCount: number;
  sort: LibrarySort;
  view: LibraryView;
  coverSize: LibraryCoverSize;
  scrolled: boolean;
  onFilter: () => void;
  onSort: (e: GestureResponderEvent) => void;
  onView: (v: LibraryView) => void;
  onCoverSize: (s: LibraryCoverSize) => void;
  onNewGroup?: (() => void) | undefined;
  gutter: number;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const filtering = facetCount > 0;
  const sorted = sort !== 'added_at:desc';
  return (
    <View
      testID="library-toolbar"
      style={{
        backgroundColor: android && scrolled ? t.elevated : t.bg,
        borderBottomWidth: 1,
        borderBottomColor: scrolled ? t.border : TRANSPARENT,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: gutter,
          paddingVertical: 12,
        }}
      >
        {inGroupCount !== null ? (
          <Text
            style={{
              flex: 1,
              fontFamily: fonts.sans.regular,
              fontSize: 14,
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
            contentContainerStyle={{ gap: 6, paddingRight: 16 }}
          >
            <Chip
              testID="chip-all"
              active={contentTypes.length === 0}
              count={total}
              onPress={() => onContentTypes([])}
            >
              All
            </Chip>
            {TYPE_ORDER.map((ct) => {
              const active = contentTypes.includes(ct);
              return (
                <Chip
                  key={ct}
                  testID={`chip-${ct}`}
                  kind={ct}
                  active={active}
                  count={counts[ct]}
                  zero={counts[ct] === 0 && !active}
                  onPress={() => onContentTypes(active ? [] : [ct])}
                >
                  {TYPE_TAB[ct]}
                </Chip>
              );
            })}
          </ScrollView>
        )}
        <View>
          <Tool
            testID="btn-filter"
            label={filtering ? `Filters, ${facetCount} on` : 'Filters'}
            active={filtering}
            onPress={onFilter}
          >
            <SlidersHorizontal size={18} color={filtering ? t.primaryFg : t.text} />
          </Tool>
          {filtering ? (
            <View
              pointerEvents="none"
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
        </View>
        <View>
          <Tool testID="library-sort" label={`Sort: ${sortLabel(sort)}`} onPress={onSort}>
            <ArrowUpDown size={18} color={sorted ? t.primary : t.text} />
          </Tool>
          {sorted ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 6,
                right: 6,
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: t.primary,
              }}
            />
          ) : null}
        </View>
        <Capsule
          label="View"
          testPrefix="library-view"
          value={view}
          onChange={onView}
          options={[
            { value: 'grid', a11y: 'Grid', node: (c) => <LayoutGrid size={18} color={c} /> },
            { value: 'list', a11y: 'List', node: (c) => <List size={18} color={c} /> },
          ]}
        />
        {view === 'grid' ? (
          <Capsule
            label="Cover size"
            testPrefix="library-cover"
            value={coverSize}
            onChange={onCoverSize}
            options={(['s', 'm', 'l'] as const).map((sz) => ({
              value: sz,
              a11y: `${sz === 's' ? 'Small' : sz === 'm' ? 'Medium' : 'Large'} covers`,
              node: (c: string) => (
                <Text
                  style={{
                    fontFamily: fonts.mono.medium,
                    fontSize: 12.5,
                    textTransform: 'uppercase',
                    color: c,
                  }}
                >
                  {sz}
                </Text>
              ),
            }))}
          />
        ) : null}
        {onNewGroup ? (
          <Tool testID="btn-new-group" label="New group" onPress={onNewGroup}>
            <FolderPlus size={18} color={t.text} />
          </Tool>
        ) : null}
      </View>
    </View>
  );
}
