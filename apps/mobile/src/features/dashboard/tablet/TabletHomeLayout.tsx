import type { ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SlidersHorizontal } from 'lucide-react-native';
import { DockedSearch } from '@/features/search/DockedSearch';
import {
  Eyebrow,
  Segmented,
  useBottomClearance,
  useKitPlatform,
  useShellInsets,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useMeasuredWidth } from '@/responsive/useMeasuredWidth';
import type { ScrollKeep } from '@/responsive/useScrollKeep';
import type { DashboardRange } from '@/api/hooks/useDashboard';
import type { WidgetId } from '@/api/schemas';
import { PERIOD_OPTIONS } from '../model';
import { WidgetPanelProvider } from '../widgets/panel';
import {
  PAIRED_HEIGHT,
  PAIR_MIN_WIDTH,
  ROW_GAP,
  packRows,
  pairWidths,
  rowWeights,
} from './packing';

/** Page column: max width and side gutter (design: 1180, 32). */
export const HOME_MAX_WIDTH = 1180;
export const HOME_GUTTER = 32;

/**
 * Tablet Home body (MagicPath "Tablet - Home"): greeting header, the summary
 * chips with the period switch and Customize on one row, then the widgets
 * packed into rows of one or two (same packing as the web dashboard). A pair
 * sits side by side once the column is 700 wide and shares one fixed height;
 * narrower, everything stacks. The shell owns the Activity button and the
 * avatar. Android carries a docked search bar first (iPad searches from its
 * tab).
 */
export function TabletHomeLayout({
  eyebrow,
  greeting,
  name,
  banner,
  notices,
  chips,
  period,
  onPeriod,
  showPeriod,
  onCustomize,
  customizeDisabled,
  refreshing,
  onRefresh,
  scrollKeep,
  loading,
  skeleton,
  slots,
  footer,
  onFindInDiscover,
  testID = 'screen-home',
}: {
  eyebrow: string;
  greeting: string;
  name: string;
  banner?: ReactNode;
  /** Error banner and the offline rail: in flow between the toolbar and the grid. */
  notices?: ReactNode;
  chips?: ReactNode;
  period: DashboardRange;
  onPeriod: (p: DashboardRange) => void;
  showPeriod: boolean;
  onCustomize: () => void;
  customizeDisabled?: boolean | undefined;
  refreshing: boolean;
  onRefresh: () => void;
  /** Keeps the scroll position across a fold (see `useScrollKeep`). */
  scrollKeep?: ScrollKeep | undefined;
  loading: boolean;
  skeleton: ReactNode;
  /** The widgets that render, in the user's order. */
  slots: { id: WidgetId; node: ReactNode }[];
  footer?: ReactNode;
  onFindInDiscover: (term: string) => void;
  testID?: string;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // The audiobook mini player floats over the page: end the scroll clear of it.
  const bottomClearance = useBottomClearance(64);
  const android = useKitPlatform() === 'android';
  const { trailing } = useShellInsets();
  const { width: contentWidth, onLayout } = useMeasuredWidth(
    (w) => Math.min(w, HOME_MAX_WIDTH) - HOME_GUTTER * 2,
  );

  const byId = new Map(slots.map((s) => [s.id, s.node]));
  const rows = packRows(slots.map((s) => s.id));
  const slot = (id: WidgetId, width: number, paired: boolean) => (
    <WidgetPanelProvider key={id} value={{ tablet: true, paired, width }}>
      <View testID={`home-slot-${id}`} style={paired ? { flex: 1, minHeight: 0 } : undefined}>
        {byId.get(id)}
      </View>
    </WidgetPanelProvider>
  );

  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        testID={`${testID}-scroll`}
        ref={scrollKeep?.ref}
        onLayout={scrollKeep?.onLayout}
        onContentSizeChange={scrollKeep?.onContentSizeChange}
        onScroll={scrollKeep?.onScroll}
        scrollEventThrottle={32}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={t.primary}
            colors={[t.primary]}
            progressBackgroundColor={t.elevated}
          />
        }
        contentContainerStyle={{ paddingTop: android ? Math.max(insets.top, 20) : 24 }}
      >
        <View
          testID={`${testID}-column`}
          onLayout={onLayout}
          style={{
            width: '100%',
            maxWidth: HOME_MAX_WIDTH,
            alignSelf: 'center',
            paddingHorizontal: HOME_GUTTER,
            paddingBottom: bottomClearance,
          }}
        >
          {android ? (
            <View
              testID="home-docked-search-row"
              style={{ zIndex: 30, marginBottom: 24, paddingTop: 8, paddingRight: trailing }}
            >
              <DockedSearch scope="library" onFindInDiscover={onFindInDiscover} />
            </View>
          ) : null}
          {banner ? <View style={{ marginBottom: 20, gap: 12 }}>{banner}</View> : null}

          <View>
            <Eyebrow>{eyebrow}</Eyebrow>
            <Text
              accessibilityRole="header"
              style={{
                marginTop: 6,
                fontFamily: android ? fonts.display.medium : fonts.display.semibold,
                fontSize: 38,
                lineHeight: 42,
                letterSpacing: -0.76,
                color: t.text,
              }}
            >
              {`${greeting}, `}
              <Text testID="home-greeting-name" style={{ color: t.primary }}>
                {name}
              </Text>
            </Text>
          </View>

          <View
            testID="home-toolbar"
            style={{
              marginTop: 16,
              flexDirection: contentWidth < 820 ? 'column' : 'row',
              alignItems: contentWidth < 820 ? 'stretch' : 'center',
              gap: 12,
            }}
          >
            <View style={contentWidth < 820 ? undefined : { flex: 1, minWidth: 0 }}>{chips}</View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {showPeriod ? (
                <View style={{ width: 280, flexShrink: 1 }}>
                  <Segmented
                    testID="home-period"
                    size="sm"
                    label="Stats period"
                    value={period}
                    onChange={onPeriod}
                    options={PERIOD_OPTIONS}
                  />
                </View>
              ) : null}
              <Pressable
                testID="home-customize"
                accessibilityRole="button"
                accessibilityState={{ disabled: !!customizeDisabled }}
                onPress={onCustomize}
                style={({ pressed }) => ({
                  height: 40,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: android ? t.textMuted : t.border,
                  backgroundColor: pressed ? t.hover : android ? 'transparent' : t.elevated,
                  paddingHorizontal: 16,
                  opacity: customizeDisabled ? 0.45 : 1,
                })}
              >
                <SlidersHorizontal size={16} color={android ? t.primary : t.text} />
                <Text
                  style={{
                    fontFamily: fonts.sans.medium,
                    fontSize: 14,
                    color: android ? t.primary : t.text,
                  }}
                >
                  Customize
                </Text>
              </Pressable>
            </View>
          </View>

          {notices ? <View style={{ marginTop: 20, gap: 16 }}>{notices}</View> : null}

          <View style={{ marginTop: 24, gap: ROW_GAP }}>
            {loading
              ? skeleton
              : rows.map((row) => {
                  const [a, b] = row;
                  if (a && b && contentWidth >= PAIR_MIN_WIDTH) {
                    const [wa, wb] = pairWidths(a, b, contentWidth);
                    const [fa, fb] = rowWeights(a, b);
                    return (
                      <View
                        key={`${a}-${b}`}
                        testID={`home-row-${a}-${b}`}
                        style={{ flexDirection: 'row', gap: ROW_GAP, height: PAIRED_HEIGHT }}
                      >
                        <View style={{ flex: fa, minWidth: 0 }}>{slot(a, wa, true)}</View>
                        <View style={{ flex: fb, minWidth: 0 }}>{slot(b, wb, true)}</View>
                      </View>
                    );
                  }
                  return row.map((id) => (
                    <View key={id} testID={`home-row-${id}`}>
                      {slot(id, contentWidth, false)}
                    </View>
                  ));
                })}
            {footer}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
