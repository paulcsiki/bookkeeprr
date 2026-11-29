import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { useQuickReturn } from '@/components/kit/useQuickReturn';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import {
  useNavigation,
  useRoute,
  type NavigationProp,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { CloudOff, Filter, Globe, KeyRound } from 'lucide-react-native';
import { DockedSearch } from '@/features/search/DockedSearch';
import {
  Banner,
  Button,
  Chip,
  CompactTitleBar,
  EmptyState,
  LargeTitle,
  LARGE_TITLE_SCROLL,
  SearchBarButton,
  TAB_BAR_CLEARANCE,
  useBottomClearance,
  useKitPlatform,
  usePopoverAnchor,
  useSheetHandoff,
  useShellInsets,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useLayout } from '@/responsive/useLayout';
import type { ContentType } from '@/api/schemas';
import { useDiscoverBrowse, type BrowseResultItem } from '@/api/hooks/useDiscoverBrowse';
import { useDiscoverSources } from '@/api/hooks/useDiscoverSources';
import type { DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';
import { useMe } from '@/api/hooks/useMe';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { useOpenSearch } from '@/navigation/shellActions';
import { openSettingsPage } from '@/navigation/openSettingsPage';
import { openSeriesInLibrary } from '@/navigation/openSeriesInLibrary';
import type { AppTabsParamList, DiscoverStackParamList } from '@/navigation/types';
import {
  attentionCount,
  comicVineReady,
  DISCOVER_TYPES,
  providerErrorSummary,
  providerName,
  providerOptions,
  readySourcesFor,
  rowFailure,
  rowProvider,
  sourceRows,
  TYPE_TAB,
} from '@/features/discover/model';
import { HitCard } from '@/features/discover/HitCard';
import { Riffle } from '@/features/discover/Riffle';
import {
  SHELF_CARD_WIDTH,
  SHELF_CARD_WIDTH_TABLET,
  ShelfRail,
} from '@/features/discover/ShelfRail';
import { SourcesPill } from '@/features/discover/tablet/SourcesPill';
import { TabletChipBar } from '@/features/discover/tablet/TabletChipBar';
import { DiscoverSearchResults } from '@/features/discover/tablet/DiscoverSearchResults';
import { useMeasuredWidth } from '@/responsive/useMeasuredWidth';
import { SourcesSheet } from '@/features/discover/SourcesSheet';
import { ProviderSheet } from '@/features/discover/ProviderSheet';
import { useDiscoverAdd } from '@/features/discover/useDiscoverAdd';
import { useDiscoverFilter } from '@/features/discover/filterStore';
import { SourcePicker } from '@/features/discover/suwayomi/SourcePicker';
import {
  isForbidden,
  PickSourcePrompt,
  SourcePill,
  SuwayomiErrorBanner,
  suwayomiErrorMessage,
} from '@/features/discover/suwayomi/parts';
import { liveSource, servesSuwayomi, sourceLabel } from '@/features/discover/suwayomi/model';
import { DiscoverDetailSheet } from './DiscoverDetailSheet';

/** Tablet page column: max width and side gutter (design: 1180, 32). */
const COLUMN_MAX = 1180;
const COLUMN_GUTTER = 32;

/** A browse / category item as a detail-sheet result. */
export function toResult(item: BrowseResultItem): DiscoverResultItem {
  return { ...item, sources: item.sources ?? null, malId: item.malId ?? null };
}

/**
 * Discover tab (MagicPath "Mobile - Discover"): shelves per content type from
 * the metadata providers. Header: large title + Globe button (metadata
 * sources sheet, warn badge = sources needing attention); Android adds the
 * M3 search bar that opens provider search. Type chips with a provider
 * filter stick under the compact bar once scrolled. Shelves quick-add with
 * "+" or open the detail sheet; See all pushes `DiscoverShelf`.
 * States: loading riffle, failed rows, sources-down banner, ComicVine
 * missing, offline.
 */
export default function DiscoverHome() {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const layout = useLayout();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const nav = useNavigation<NativeStackNavigationProp<DiscoverStackParamList>>();
  const openSearch = useOpenSearch();
  const isAdmin = useMe().data?.role === 'admin';
  const tablet = layout.isTablet;
  // Tablet: the page column owns the side gutters (see `Column`).
  const gutter = tablet ? 0 : 20;
  const { trailing: shellTrailing } = useShellInsets();
  const { width: pageWidth, onLayout: onColumnLayout } = useMeasuredWidth();
  const columnWidth = Math.min(pageWidth, COLUMN_MAX) - COLUMN_GUTTER * 2;
  const route = useRoute<RouteProp<DiscoverStackParamList, 'DiscoverHome'>>();
  const bottomClearance = useBottomClearance(TAB_BAR_CLEARANCE);
  // Tablets: no tab bar, but the audiobook mini player floats over the page.
  const tabletClearance = useBottomClearance(80);

  const [type, setType] = useState<ContentType>('manga');
  // The provider (and Suwayomi source) per type, saved on the device.
  const hydrateFilter = useDiscoverFilter((s) => s.hydrate);
  useEffect(() => {
    void hydrateFilter();
  }, [hydrateFilter]);
  const savedProvider = useDiscoverFilter((s) => s.providers[type] ?? 'all');
  const saveProvider = useDiscoverFilter((s) => s.setProvider);
  const savedSource = useDiscoverFilter((s) =>
    servesSuwayomi(type) ? (s.suwayomiSources[type] ?? null) : null,
  );
  const saveSource = useDiscoverFilter((s) => s.setSuwayomiSource);
  const [sheet, setSheet] = useState<null | 'sources' | 'provider' | 'suwayomi-source'>(null);
  const handoff = useSheetHandoff();
  const sourceAnchor = usePopoverAnchor();
  const openAnchor = sourceAnchor.openFor;
  const [wantSource, setWantSource] = useState(false);
  const [detail, setDetail] = useState<DiscoverResultItem | null>(null);
  // Android tablet: the docked bar's submitted term shows results in the page.
  const [submitted, setSubmitted] = useState('');
  const [searchScope, setSearchScope] = useState<ContentType | 'all'>('manga');
  const [searchKey, setSearchKey] = useState(0);
  const [startQuery, setStartQuery] = useState('');
  const searching = tablet && android && submitted !== '';

  // A term handed over from another page ("Find in Discover"): search it now.
  const routeQ = route.params?.q;
  useEffect(() => {
    if (!routeQ || !tablet || !android) return;
    setStartQuery(routeQ);
    setSubmitted(routeQ);
    setSearchScope(type);
    setSearchKey((k) => k + 1);
    nav.setParams?.({ q: undefined });
    // `type` is the page's current type when the term arrives.
  }, [routeQ]);
  const leaveSearch = () => {
    setSubmitted('');
    setStartQuery('');
    setSearchKey((k) => k + 1);
  };
  const searchSeries = (seriesId: number) => {
    const tn = nav.getParent<NavigationProp<AppTabsParamList>>();
    if (tn) openSeriesInLibrary(tn, seriesId);
  };

  // The provider sheet and the Suwayomi source picker are different surfaces on a
  // phone (sheet) and a tablet (popover), each with its own open flag. A class
  // change (fold or unfold) closes both, so the next fold does not bring back a
  // menu opened on the other screen.
  const closeSourceAnchor = sourceAnchor.close;
  useEffect(() => {
    setSheet((s) => (s === 'provider' || s === 'suwayomi-source' ? null : s));
    closeSourceAnchor();
  }, [tablet, closeSourceAnchor]);

  const sources = useDiscoverSources();
  // Suwayomi (admins on a configured server get the block) is offered online only.
  const swBlock = sources.data?.suwayomi;
  const suwayomiOn = !!swBlock && online && servesSuwayomi(type);
  // A saved Suwayomi filter falls back to all sources offline (even before
  // the sources ever loaded: a cold offline launch) and once it is not offered.
  const provider =
    savedProvider === 'suwayomi' && (!online || (sources.data && !suwayomiOn))
      ? 'all'
      : savedProvider;
  const setProvider = (id: string) => saveProvider(type, id);
  const suwayomi = provider === 'suwayomi';
  // No source until the sources say it is still installed: browse waits.
  const sourceId = suwayomi && swBlock ? liveSource(swBlock.sources, savedSource) : null;
  const browse = useDiscoverBrowse(type, provider, sourceId);
  const { add, stateOf } = useDiscoverAdd();
  const errors = useMemo(() => browse.data?.providerErrors ?? [], [browse.data]);
  const srcRows = useMemo(() => sourceRows(sources.data?.sources, errors), [sources.data, errors]);
  const attention = attentionCount(srcRows);
  const ready = srcRows.filter((r) => r.state === 'ready').length;
  const comicsLocked = type === 'comic' && !comicVineReady(sources.data?.sources);
  const asking = readySourcesFor(srcRows, type).map((r) => r.name);

  const rows = browse.data?.rows ?? [];
  const visible = rows.filter((r) => r.items.length > 0 || rowFailure(r, errors));
  // Providers whose failure is already shown on a row card are not repeated
  // in the banner.
  const shownOnRows = new Set(
    visible.filter((r) => r.items.length === 0).map((r) => rowProvider(r)),
  );
  const bannerErrors = errors.filter((e) => !shownOnRows.has(e.provider));

  // ---- scroll: compact bar + sticky chips --------------------------------
  const [scrolled, setScrolled] = useState(false);
  const [stuck, setStuck] = useState(false);
  const chipsY = useRef<number | null>(null);
  // Landscape phone: no compact title bar; the chip row is a quick-return bar.
  const landscape = usePhoneLandscape();
  const barH = insets.top + (landscape ? 0 : android ? 64 : 44);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const s = y > LARGE_TITLE_SCROLL;
    setScrolled((p) => (p === s ? p : s));
    const st = chipsY.current !== null && y > chipsY.current - barH;
    setStuck((p) => (p === st ? p : st));
  };
  const quick = useQuickReturn(landscape, barH + 56, onScroll);

  const tabNav = () => nav.getParent<NavigationProp<AppTabsParamList>>();
  const pickType = (next: ContentType) => setType(next);
  const openSourcePicker = () => {
    if (tablet) sourceAnchor.openFor();
    else setSheet('suwayomi-source');
  };
  // Picking Suwayomi goes straight on to its source (the tablet popover
  // anchors to the source pill, which renders once Suwayomi is the provider).
  const pickProvider = (id: string) => {
    setProvider(id);
    if (id !== 'suwayomi') return;
    if (tablet) setWantSource(true);
    else handoff(() => setSheet('suwayomi-source'));
  };
  useEffect(() => {
    if (!wantSource || !suwayomi) return undefined;
    const h = setTimeout(() => {
      openAnchor();
      setWantSource(false);
    }, 60);
    return () => clearTimeout(h);
  }, [wantSource, suwayomi, openAnchor]);
  const openSuwayomiSettings = () => {
    const tn = tabNav();
    if (tn) openSettingsPage(tn, 'QBittorrent');
  };
  const sourceName = sourceLabel(swBlock?.sources, sourceId);
  const openDetail = useCallback((item: BrowseResultItem) => setDetail(toResult(item)), []);
  // The source filter carries into search when it's for this content type.
  const searchDiscover = (forType: ContentType) =>
    openSearch({
      scope: 'discover',
      type: forType,
      ...(provider !== 'all' && forType === type ? { provider } : {}),
    });

  const chipsBar = (prefix: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 12 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 6, paddingLeft: gutter, paddingRight: 4 }}
      >
        {DISCOVER_TYPES.map((ct) => (
          <Chip
            key={ct}
            testID={`${prefix}type-${ct}`}
            active={type === ct}
            dot={t[ct]}
            onPress={() => pickType(ct)}
          >
            {TYPE_TAB[ct]}
          </Chip>
        ))}
      </ScrollView>
      <Pressable
        testID={`${prefix}provider`}
        accessibilityRole="button"
        accessibilityLabel={`Source: ${provider === 'all' ? 'All sources' : providerName(provider)}`}
        onPress={gate(() => setSheet('provider'))}
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: provider !== 'all' ? t.primary : t.border,
          backgroundColor: provider !== 'all' ? t.primary : t.elevated,
        }}
      >
        <Filter size={17} color={provider !== 'all' ? t.primaryFg : t.text} />
        {provider !== 'all' ? (
          <View
            style={{
              position: 'absolute',
              top: -2,
              right: -2,
              width: 12,
              height: 12,
              borderRadius: 6,
              backgroundColor: t.text,
              borderWidth: 2,
              borderColor: t.bg,
            }}
          />
        ) : null}
      </Pressable>
    </View>
  );

  const sourcesButton = (
    <Pressable
      testID="discover-sources"
      accessibilityRole="button"
      accessibilityLabel={`${ready} sources ready, ${attention} need attention`}
      onPress={() => setSheet('sources')}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: pressed ? t.hover : t.elevated,
      })}
    >
      <Globe size={20} color={t.text} />
      {attention > 0 ? (
        <View
          testID="discover-sources-badge"
          style={{
            position: 'absolute',
            top: -4,
            right: -4,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 4,
            borderRadius: 9,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.warn,
            borderWidth: 2,
            borderColor: t.bg,
          }}
        >
          <Text style={{ fontFamily: fonts.mono.medium, fontSize: 10, color: t.warnOn }}>
            {attention}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );

  let body;
  if (!online && !browse.data) {
    body = (
      <View style={{ paddingHorizontal: gutter, paddingTop: 24 }}>
        <EmptyState
          variant="muted"
          icon={CloudOff}
          title="You're offline"
          body="Reconnect to browse Discover."
        />
      </View>
    );
  } else if (comicsLocked) {
    body = (
      <View
        testID="discover-comicvine-locked"
        style={{
          marginHorizontal: gutter,
          marginTop: tablet ? 40 : 24,
          ...(tablet ? { maxWidth: 520, width: '100%', alignSelf: 'center' as const } : null),
          padding: 20,
          borderRadius: 22,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
          alignItems: 'center',
        }}
      >
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 16,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.comic,
          }}
        >
          <KeyRound size={24} color={t.statusFg} />
        </View>
        <Text
          style={{
            marginTop: 16,
            fontFamily: fonts.sans.semibold,
            fontSize: 18,
            color: t.text,
            textAlign: 'center',
          }}
        >
          Comic discovery needs ComicVine
        </Text>
        <Text
          style={{
            marginTop: 6,
            fontFamily: fonts.sans.regular,
            fontSize: 14,
            lineHeight: 21,
            color: t.textMuted,
            textAlign: 'center',
          }}
        >
          {isAdmin
            ? 'Add a free ComicVine API key and new and popular comics show up here. You can still search for comics by name.'
            : 'Ask an admin to add a ComicVine key. You can still search for comics by name.'}
        </Text>
        <View style={{ marginTop: 20, flexDirection: 'row', gap: 8, alignSelf: 'stretch' }}>
          <View style={{ flex: 1 }}>
            <Button
              testID="discover-comicvine-search"
              variant="secondary"
              size="sm"
              label="Search instead"
              onPress={gate(() => searchDiscover('comic'))}
            />
          </View>
          {isAdmin ? (
            <View style={{ flex: 1 }}>
              <Button
                testID="discover-comicvine-key"
                size="sm"
                label="Add API key"
                onPress={() => {
                  const tn = tabNav();
                  if (tn) openSettingsPage(tn, 'MetadataSources', { provider: 'comicvine' });
                }}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  } else if (suwayomi && swBlock?.error) {
    body = (
      <View style={{ marginHorizontal: gutter, marginTop: 16 }}>
        <SuwayomiErrorBanner
          message={swBlock.error}
          onRetry={() => void sources.refetch()}
          onSettings={openSuwayomiSettings}
        />
      </View>
    );
  } else if (suwayomi && !swBlock && sources.isError) {
    // The sources request failed before Suwayomi's block ever arrived: say so,
    // offer Retry and a way back to all sources (never an endless loader).
    body = (
      <View style={{ paddingHorizontal: gutter, paddingTop: 24, gap: 12 }}>
        <EmptyState
          variant="err"
          icon={CloudOff}
          title="Couldn't load your sources"
          body="Suwayomi needs the server's source list. Check your connection and try again."
          actionLabel="Try again"
          actionTestID="discover-sources-retry"
          onAction={() => void sources.refetch()}
          testID="discover-sources-error"
        />
        <View style={{ alignSelf: 'center' }}>
          <Button
            testID="discover-sources-all"
            variant="secondary"
            size="sm"
            label="Back to all sources"
            onPress={() => setProvider('all')}
          />
        </View>
      </View>
    );
  } else if (suwayomi && !swBlock) {
    body = (
      <Riffle testID="discover-loading" label="Loading Suwayomi" sub="Asking for your sources" />
    );
  } else if (suwayomi && sourceId === null) {
    body = (
      <View style={{ marginHorizontal: gutter, marginTop: 16 }}>
        <PickSourcePrompt onPick={gate(openSourcePicker)} />
      </View>
    );
  } else if (suwayomi && browse.isError && !browse.data) {
    body = (
      <View style={{ marginHorizontal: gutter, marginTop: 16 }}>
        {isForbidden(browse.error) ? (
          <EmptyState
            variant="err"
            icon={CloudOff}
            title="Only admins can use Suwayomi"
            actionLabel="Back to all sources"
            actionTestID="discover-suwayomi-forbidden"
            onAction={() => {
              setProvider('all');
              void sources.refetch();
            }}
            testID="discover-suwayomi-forbidden-state"
          />
        ) : (
          <SuwayomiErrorBanner
            message={suwayomiErrorMessage(browse.error)}
            onRetry={() => void browse.refetch()}
            onSettings={openSuwayomiSettings}
          />
        )}
      </View>
    );
  } else if (browse.isLoading) {
    body = (
      <Riffle
        testID="discover-loading"
        label={`Loading ${TYPE_TAB[type].toLowerCase()}`}
        sub={asking.length > 0 ? `Asking ${asking.join(', ')}` : 'Asking your sources'}
      />
    );
  } else if (browse.isError && !browse.data) {
    body = (
      <View style={{ paddingHorizontal: gutter, paddingTop: 24 }}>
        <EmptyState
          variant="err"
          icon={CloudOff}
          title="Couldn't load Discover"
          body="We couldn't reach the server. Check your connection and try again."
          actionLabel="Try again"
          actionTestID="discover-retry"
          onAction={() => void browse.refetch()}
        />
      </View>
    );
  } else {
    body = (
      <>
        {bannerErrors.length > 0 ? (
          <View
            testID="discover-provider-errors"
            style={{ marginHorizontal: gutter, marginTop: 16 }}
          >
            <Banner tone="warn" title={providerErrorSummary(bannerErrors)}>
              Some titles may be missing.
            </Banner>
          </View>
        ) : null}
        {visible.length === 0 ? (
          <Text
            testID="discover-empty"
            style={{
              paddingHorizontal: gutter,
              paddingVertical: 56,
              textAlign: 'center',
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              color: t.textMuted,
            }}
          >
            {suwayomi ? `No results in ${sourceName}` : 'Nothing here right now.'}
          </Text>
        ) : (
          visible.map((row) => (
            <ShelfRail
              key={`${type}-${row.id}`}
              id={row.id}
              title={row.label}
              source={row.meta}
              failure={rowFailure(row, errors)}
              gutter={gutter}
              tablet={tablet}
              onRetry={() => void browse.refetch()}
              onSeeAll={gate(() =>
                nav.navigate('DiscoverShelf', {
                  type,
                  rowId: row.id,
                  title: row.label,
                  source: row.meta,
                  ...(sourceId !== null ? { sourceId } : {}),
                }),
              )}
            >
              {row.items.map((item) => (
                <HitCard
                  key={`${item.source}:${item.sourceId}`}
                  h={item}
                  width={tablet ? SHELF_CARD_WIDTH_TABLET : SHELF_CARD_WIDTH}
                  state={stateOf(item)}
                  disabled={!online}
                  onOpen={gate(() => openDetail(item))}
                  // Suwayomi titles are added through the match step only.
                  onQuick={item.suwayomi ? undefined : gate(() => void add(item))}
                />
              ))}
            </ShelfRail>
          ))
        )}
        {visible.length > 0 ? (
          <Text
            style={{
              marginTop: tablet ? 40 : 32,
              paddingHorizontal: gutter,
              textAlign: 'center',
              fontFamily: fonts.sans.regular,
              fontSize: tablet ? 13 : 12.5,
              color: t.textMuted,
            }}
          >
            Tap + to add with your defaults, or open a title to change folder, monitoring and group
            first.
          </Text>
        ) : null}
      </>
    );
  }

  // Keyed: the phone return also renders the compact bar and the sticky chips
  // before the sheets, so without a key a fold would remount the open sheets.
  const sheets = (
    <Fragment key="discover-sheets">
      <SourcesSheet
        open={sheet === 'sources'}
        onClose={() => setSheet(null)}
        rows={srcRows}
        isAdmin={isAdmin}
        onFix={(fix) => {
          setSheet(null);
          const tn = tabNav();
          if (tn) openSettingsPage(tn, 'MetadataSources', fix);
        }}
      />
      <ProviderSheet
        open={sheet === 'provider' && !tablet}
        onClose={() => setSheet(null)}
        type={type}
        options={providerOptions(srcRows, type, suwayomiOn)}
        value={provider}
        onChange={pickProvider}
      />
      <SourcePicker
        open={tablet ? sourceAnchor.open : sheet === 'suwayomi-source'}
        onClose={() => (tablet ? sourceAnchor.close() : setSheet(null))}
        sources={swBlock?.sources ?? []}
        value={sourceId}
        onPick={(id) => {
          if (servesSuwayomi(type)) saveSource(type, id);
        }}
        tablet={tablet}
        anchor={sourceAnchor.anchor}
      />
      <DiscoverDetailSheet result={detail} type={type} onClose={() => setDetail(null)} />
    </Fragment>
  );

  const providerLine =
    provider !== 'all' ? (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          marginHorizontal: gutter,
          marginTop: 8,
        }}
      >
        <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}>
          Showing{' '}
          <Text style={{ fontFamily: fonts.sans.medium, color: t.text }}>
            {providerName(provider)}
          </Text>{' '}
          only
        </Text>
        <Pressable
          testID="discover-provider-clear"
          accessibilityRole="button"
          onPress={() => setProvider('all')}
          style={{ marginLeft: 'auto', minHeight: 32, justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.primary }}>
            All sources
          </Text>
        </Pressable>
      </View>
    ) : null;
  const suwayomiLine =
    suwayomi && !swBlock?.error ? (
      <View style={{ marginHorizontal: gutter, marginTop: 8 }}>
        <SourcePill ref={sourceAnchor.ref} label={sourceName} onPress={gate(openSourcePicker)} />
      </View>
    ) : null;

  if (tablet) {
    const column = (children: ReactNode, style?: ViewStyle) => (
      <View
        style={[
          {
            width: '100%',
            maxWidth: COLUMN_MAX,
            alignSelf: 'center',
            paddingHorizontal: COLUMN_GUTTER,
          },
          style,
        ]}
      >
        {children}
      </View>
    );
    const header = (
      <View onLayout={onColumnLayout}>
        {column(
          <>
            {android ? (
              <View
                testID="discover-docked-search-row"
                style={{ zIndex: 30, marginBottom: 20, paddingTop: 8, paddingRight: shellTrailing }}
              >
                <DockedSearch
                  key={searchKey}
                  scope="discover"
                  placeholder={`Search ${TYPE_TAB[type].toLowerCase()} by title or author`}
                  defaultQuery={startQuery}
                  searching={searching}
                  onBack={leaveSearch}
                  onSubmit={(q) => {
                    if (!q) return;
                    setSearchScope(type);
                    setSubmitted(q);
                  }}
                />
              </View>
            ) : null}
            {searching ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 16 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    accessibilityRole="header"
                    style={{
                      fontFamily: android ? fonts.display.medium : fonts.display.semibold,
                      fontSize: 38,
                      lineHeight: 44,
                      letterSpacing: -0.76,
                      color: t.text,
                    }}
                  >
                    Discover
                  </Text>
                  <Text
                    style={{
                      marginTop: 4,
                      fontFamily: fonts.sans.regular,
                      fontSize: 15,
                      color: t.textMuted,
                    }}
                  >
                    Find something new to read or listen to, and add it in a tap.
                  </Text>
                </View>
                <View style={{ paddingTop: 8, paddingRight: android ? 0 : 0 }}>
                  <SourcesPill
                    ready={ready}
                    attention={attention}
                    onPress={() => setSheet('sources')}
                  />
                </View>
              </View>
            )}
          </>,
        )}
      </View>
    );
    const chipBar = (
      <View style={{ backgroundColor: t.bg, paddingVertical: 12 }}>
        {column(
          <TabletChipBar
            type={type}
            onType={pickType}
            provider={provider}
            options={providerOptions(srcRows, type, suwayomiOn)}
            onProvider={pickProvider}
            providerLabel={provider === 'all' ? 'All sources' : providerName(provider)}
            gate={gate}
          />,
        )}
      </View>
    );
    const content = searching
      ? column(
          <DiscoverSearchResults
            q={submitted}
            provider={searchScope === type ? provider : undefined}
            scope={searchScope}
            onScope={setSearchScope}
            width={columnWidth}
            onOpenSeries={searchSeries}
          />,
        )
      : column(
          <>
            {providerLine}
            {suwayomiLine}
            {body}
          </>,
        );
    return (
      <View testID="screen-discover" style={{ flex: 1, backgroundColor: t.bg }}>
        <ScrollView
          testID="screen-discover-scroll"
          stickyHeaderIndices={searching ? undefined : [1]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={browse.isRefetching}
              onRefresh={() => {
                void browse.refetch();
                void sources.refetch();
              }}
              tintColor={t.primary}
              colors={[t.primary]}
              progressBackgroundColor={t.elevated}
            />
          }
          contentContainerStyle={{
            paddingTop: android ? Math.max(insets.top, 20) : 24,
            paddingBottom: tabletClearance,
          }}
        >
          {header}
          {searching ? null : chipBar}
          {content}
        </ScrollView>
        {sheets}
      </View>
    );
  }

  return (
    <View testID="screen-discover" style={{ flex: 1, backgroundColor: t.bg }}>
      <Animated.ScrollView
        testID="screen-discover-scroll"
        onScroll={quick.scrollHandler}
        scrollEventThrottle={32}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={browse.isRefetching}
            onRefresh={() => {
              void browse.refetch();
              void sources.refetch();
            }}
            tintColor={t.primary}
            colors={[t.primary]}
            progressBackgroundColor={t.elevated}
          />
        }
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: layout.isTablet
            ? Math.max(32 + insets.bottom, tabletClearance)
            : bottomClearance,
        }}
      >
        <View style={{ paddingHorizontal: gutter }}>
          {android ? (
            <View style={{ marginBottom: 20 }}>
              <SearchBarButton
                testID="discover-search-bar"
                placeholder={`Search ${TYPE_TAB[type].toLowerCase()}`}
                onOpen={gate(() => searchDiscover(type))}
              />
            </View>
          ) : null}
          <LargeTitle
            title="Discover"
            subtitle="Find something new and add it in a tap."
            trailing={sourcesButton}
          />
        </View>
        <View
          onLayout={(e) => {
            chipsY.current = e.nativeEvent.layout.y;
          }}
          style={{ marginTop: 16, paddingVertical: 4 }}
        >
          {chipsBar('discover-')}
        </View>
        {providerLine}
        {suwayomiLine}
        {body}
      </Animated.ScrollView>

      <CompactTitleBar title="Discover" visible={scrolled} />
      {stuck ? (
        <Animated.View
          testID="discover-sticky-bar"
          style={[
            {
              position: 'absolute',
              top: barH,
              left: 0,
              right: 0,
              zIndex: 19,
              paddingVertical: landscape ? 2 : 8,
              backgroundColor: android ? t.elevated : t.bg,
              borderBottomWidth: android ? 0 : 1,
              borderBottomColor: t.border,
            },
            quick.barStyle,
          ]}
        >
          {chipsBar('discover-sticky-')}
        </Animated.View>
      ) : null}

      {sheets}
    </View>
  );
}
