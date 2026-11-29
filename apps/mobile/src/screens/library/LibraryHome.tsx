import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BackHandler,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { NavigationProp } from '@react-navigation/native';
import {
  ArrowUpDown,
  ChevronRight,
  CloudOff,
  Compass,
  Bell,
  BellOff,
  Folder,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  Library as LibraryIcon,
  List,
  MoreHorizontal,
  MoreVertical,
  Plus,
  Search,
  Wand2,
  X,
} from 'lucide-react-native';
import { RenameAllSheet } from '@/features/library/RenameAllSheet';
import { collectionTypeOf } from '@/features/collections/model';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import {
  ActionList,
  BackButton,
  BarIconButton,
  Banner,
  Button,
  CompactTitleBar,
  DropMenu,
  Fab,
  LargeTitle,
  SearchBarButton,
  SearchField,
  SelectionBar,
  Sheet,
  SheetHeader,
  Skeleton,
  TAB_BAR_CLEARANCE,
  useBottomClearance,
  LARGE_TITLE_SCROLL,
  toast,
  useDeviceNoun,
  useKitPlatform,
  type MenuItem,
} from '@/components/kit';
import {
  useLibrary,
  useLibrarySummary,
  useDownloads,
  useLibraryGroups,
  useMe,
  useSetSeriesMonitoring,
  monitorDidNotStick,
  useFetchSeriesDetail,
} from '@/api/hooks';
import { useBookSeriesMemberMap } from '@/api/hooks/useBookSeries';
import { useFetchSeriesChapters } from '@/api/hooks/useSeriesDetail';
import { isOnlineNow } from '@/state/connectivityStore';
import { GridCard } from '@/features/library/GridCard';
import { ListRow } from '@/features/library/ListRow';
import {
  GroupCard,
  GroupListRow,
  GroupStrip,
  GroupStripTile,
  type FanCover,
} from '@/features/library/GroupTile';
import {
  FastScroll,
  createFractionStore,
  INDEX_LETTERS,
  LetterRail,
  indexTrackFits,
  indexTrackHeight,
} from '@/features/library/LetterIndex';
import { rowIndexOf, rowsOf, type VirtualRow } from '@/features/library/virtualRows';
import {
  phoneRowFirstKey,
  phoneRowIndexOfKey,
  useKeepTopItem,
} from '@/features/library/useKeepTopItem';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useQuickReturn } from '@/components/kit/useQuickReturn';
import { useWindowSideInsets } from '@/components/SideInsets';
import { isPhoneLandscape } from '@/responsive/usePhoneLandscape';
import { BookCard, BookListRow } from '@/features/library/BookTile';
import { OfflineRow, OfflineTile } from '@/features/library/OfflineTile';
import { TypeChipsBar } from '@/features/library/TypeChipsBar';
import { LibraryFilterSheet } from '@/features/library/LibraryFilterSheet';
import {
  SeriesActionsSheet,
  seriesActionItems,
  useReadTarget,
  pickReadTarget,
  needsChapters,
  type SeriesActionHandlers,
} from '@/features/library/SeriesActionsSheet';
import {
  HEALTH_OPTIONS,
  MON_OPTIONS,
  READ_OPTIONS,
  apiSortFor,
  buildLibraryItems,
  groupCountsLine,
  itemKey,
  letterOf,
  phoneColumnsFor,
  seriesCountOf,
  showsLetterIndex,
  sortLabel,
  statsParts,
  typeCounts,
  FRESH_OPTIONS,
  type LibraryItem,
} from '@/features/library/libraryModel';
import { MoveToGroupSheet, type MoveSeries } from '@/features/library/groups/MoveToGroupSheet';
import { CreateGroupSheet } from '@/features/library/groups/CreateGroupSheet';
import { GroupActionsSheet } from '@/features/library/groups/GroupActionsSheet';
import { RenameGroupSheet } from '@/features/library/groups/RenameGroupSheet';
import { DeleteGroupConfirmSheet } from '@/features/library/groups/DeleteGroupConfirmSheet';
import {
  crumbChain,
  descendantGroupIds,
  displayPath,
  seriesUnderGroup,
  type GroupNode,
} from '@/features/library/groups/lib';
import { useOpenSearch } from '@/navigation/shellActions';
import { NetworkErrorScreen } from '@/features/system/NetworkErrorScreen';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { useOfflineLibrarySeries } from '@/features/system/offlineContent';
import { useOfflineDownloads } from '@/features/reader/lib/useOfflineDownloads';
import { applyLibraryFilters } from '@/features/library/applyFilters';
import { libraryContentCounts } from '@bookkeeprr/logic';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useLayout } from '@/responsive/useLayout';
import LibraryTablet from '@/features/library/tablet/LibraryTablet';
import {
  LibraryPlaceProvider,
  useLibraryPlace,
  useScrollPlace,
} from '@/features/library/libraryPlace';
import type { LibraryStackParamList, AppTabsParamList } from '@/navigation/types';
import type { SeriesSummary } from '@/api/schemas';

type Nav = NativeStackNavigationProp<LibraryStackParamList>;
type SheetKind =
  'filter' | 'more' | 'series' | 'group' | 'move' | 'selectionMore' | 'rename-all' | null;

/** iOS cannot present a modal while another is still being dismissed (the new
 * one silently never appears), so a sheet opened from another sheet waits for
 * the first one's close animation (220ms) plus the UIKit dismissal. */
const CHAIN_MS = 520;
/** Height of the quick-return chip bar on a phone turned to landscape. */
const LANDSCAPE_CHIP_BAR = 44;

type RowCtx = {
  renderCell: (it: LibraryItem) => ReactNode;
  renderRow: (it: LibraryItem) => ReactNode;
  numCols: number;
  gutter: number;
  rule: string;
};

/**
 * One virtualized row. Memoized on the row and `deps` (everything the row's
 * look depends on), so a scroll-driven render of the screen leaves it alone.
 */
const LibraryRowView = memo(function LibraryRowView({
  row,
  ctx,
}: {
  row: VirtualRow;
  /** Changes whenever what the row shows changes (only its identity matters here). */
  deps: object;
  ctx: { current: RowCtx };
}) {
  const c = ctx.current;
  return row.kind === 'grid' ? (
    <View style={{ paddingHorizontal: c.gutter }}>
      <Grid
        cols={c.numCols}
        cells={row.items.map((it) => ({ key: itemKey(it), node: c.renderCell(it) }))}
      />
    </View>
  ) : (
    <View
      style={{
        paddingHorizontal: c.gutter,
        borderTopWidth: row.first ? 1 : 0,
        borderTopColor: c.rule,
      }}
    >
      {c.renderRow(row.item)}
    </View>
  );
});

/** Grid of fixed-width cells (3 per row on phones, 4 / 6 on tablets). */
function Grid({
  cols,
  cells,
  onCellLayout,
}: {
  cols: number;
  cells: Array<{ key: string; node: ReactNode }>;
  /** Cell y within the grid (letter index jumps). */
  onCellLayout?: ((key: string, y: number) => void) | undefined;
}) {
  const gap = cols >= 4 ? 4 : cols === 2 ? 8 : 6;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -gap }}>
      {cells.map((c) => (
        <View
          key={c.key}
          onLayout={onCellLayout ? (e) => onCellLayout(c.key, e.nativeEvent.layout.y) : undefined}
          style={{ width: `${100 / cols}%`, paddingHorizontal: gap, marginBottom: 20 }}
        >
          {c.node}
        </View>
      ))}
    </View>
  );
}

function CenteredState({
  icon: Icon,
  dashed,
  title,
  body,
  children,
  testID,
}: {
  icon: typeof Search;
  dashed?: boolean;
  title: string;
  body?: string;
  children?: ReactNode;
  testID?: string;
}) {
  const t = useTokens();
  return (
    <View testID={testID} style={{ alignItems: 'center', paddingTop: 40, paddingHorizontal: 16 }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderStyle: dashed ? 'dashed' : 'solid',
          borderColor: t.border,
          backgroundColor: dashed ? TRANSPARENT : t.elevated,
        }}
      >
        <Icon size={24} color={t.textMuted} />
      </View>
      <Text
        style={{
          marginTop: 16,
          textAlign: 'center',
          fontFamily: fonts.sans.semibold,
          fontSize: 18,
          color: t.text,
        }}
      >
        {title}
      </Text>
      {body ? (
        <Text
          style={{
            marginTop: 6,
            textAlign: 'center',
            fontFamily: fonts.sans.regular,
            fontSize: 14,
            lineHeight: 20,
            color: t.textMuted,
          }}
        >
          {body}
        </Text>
      ) : null}
      {children ? <View style={{ marginTop: 20, alignSelf: 'stretch' }}>{children}</View> : null}
    </View>
  );
}

/**
 * The Library tab. Tablets and unfolded foldables get the tablet Library (its
 * own toolbar, groups strip, fluid grid and press-point menus); the phone
 * class keeps this screen. The class follows the window size, never the
 * orientation, so rotating does not swap screens.
 */
export default function Library() {
  const { isTablet } = useLayout();
  // The place (open group, filter sheet, scroll) lives above the swap so a fold
  // or unfold keeps the user where they were.
  return (
    <LibraryPlaceProvider>{isTablet ? <LibraryTablet /> : <LibraryPhone />}</LibraryPlaceProvider>
  );
}

function LibraryPhone() {
  const t = useTokens();
  // "this phone" on a phone, "this iPad" / "this tablet" in a narrow tablet window.
  const device = useDeviceNoun();
  const insets = useSafeAreaInsets();
  const kit = useKitPlatform();
  const android = kit === 'android';
  const navigation = useNavigation<Nav>();
  const route = useRoute<RouteProp<LibraryStackParamList, 'LibraryHome'>>();
  const openSearch = useOpenSearch();
  const bottomClearance = useBottomClearance(TAB_BAR_CLEARANCE);
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const filter = useLibraryFilter();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const gutter = 20;
  const { width: winW, height: winH } = useWindowDimensions();
  const sideInsets = useWindowSideInsets();
  const landscape = isPhoneLandscape(winW, winH);
  const numCols = phoneColumnsFor(
    filter.coverSize,
    winW,
    winH,
    winW - sideInsets.left - sideInsets.right - gutter * 2,
  );
  // Small covers (4 columns): smaller status chips, the ring alone says "new".
  const compact = filter.coverSize === 's';
  // The type pill says nothing while one content type is selected.
  const showType = filter.contentTypes.length !== 1;

  // Android M3 search view (iOS uses the global search screen instead).
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const q = useLibrary({ sort: apiSortFor(filter.sort), q: query.trim() || undefined });
  const groupsQ = useLibraryGroups();
  const { memberMap, bookSeriesList } = useBookSeriesMemberMap();
  const summary = useLibrarySummary();
  const downloads = useDownloads();
  const offlineSeries = useOfflineLibrarySeries();
  const phone = useOfflineDownloads();
  const monitoring = useSetSeriesMonitoring();

  const liveProgress = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of downloads.data?.downloads ?? []) {
      if (d.series && (d.status === 'downloading' || d.status === 'queued') && d.progress != null) {
        m.set(d.series.id, d.progress);
      }
    }
    return m;
  }, [downloads.data]);
  const phoneBySeries = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const it of phone.items) {
      if (it.seriesId != null && !it.broken) m.set(it.seriesId, it.readableKeys);
    }
    return m;
  }, [phone.items]);

  // ---- data -------------------------------------------------------------
  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  const groups = useMemo(() => groupsQ.data?.groups ?? [], [groupsQ.data]);
  const pool = useMemo(
    () =>
      applyLibraryFilters(rows, {
        contentTypes: filter.contentTypes,
        read: 'all',
        mon: 'all',
        health: 'all',
      }),
    [rows, filter.contentTypes],
  );
  const matched = useMemo(
    () =>
      applyLibraryFilters(pool, {
        contentTypes: [],
        read: filter.read,
        mon: filter.mon,
        health: filter.health,
        fresh: filter.fresh,
      }),
    [pool, filter.read, filter.mon, filter.health, filter.fresh],
  );
  const facetCount = filter.facetCount();
  const flat = filter.isNarrowed() || query.trim().length > 0;

  const place = useLibraryPlace();
  const [path, setPath] = useState<number | null>(route.params?.groupId ?? place.path.current);
  useEffect(() => {
    place.path.current = path;
  }, [place, path]);
  // Global search picks a group by navigating here with `groupId`: open it.
  const routeGroupId = route.params?.groupId;
  useEffect(() => {
    if (routeGroupId === undefined) return;
    setPath(routeGroupId);
    setSearchOpen(false);
    setQuery('');
    navigation.setParams({ groupId: undefined });
  }, [routeGroupId, navigation]);
  const currentGroup = path !== null ? (groups.find((g) => g.id === path) ?? null) : null;
  const inGroup = !flat && currentGroup !== null;
  const cwd = inGroup ? currentGroup.id : null;
  const parentId = currentGroup?.parentId ?? null;

  const items = useMemo(
    () =>
      buildLibraryItems({
        rows: matched,
        groups,
        cwd,
        flat,
        sort: filter.sort,
        memberMap,
        bookSeriesList,
      }),
    [matched, groups, cwd, flat, filter.sort, memberMap, bookSeriesList],
  );
  const shownSeries = useMemo(() => seriesCountOf(items), [items]);
  // Phone: groups live in a horizontal strip above the grid / list, not as
  // cover-sized cells.
  const stripGroups = useMemo(() => items.filter((i) => i.kind === 'group'), [items]);
  const bodyItems = useMemo(() => items.filter((i) => i.kind !== 'group'), [items]);
  const bodyKeys = useMemo(() => bodyItems.map(itemKey), [bodyItems]);
  const itemLetter = (it: LibraryItem) =>
    letterOf(
      it.kind === 'book' ? it.book.name : it.kind === 'series' ? it.series.title : it.group.name,
    );
  // Derived once per data change, not per render (1500 series: these walk every row).
  const onlineCounts = useMemo(() => typeCounts(rows), [rows]);
  const presentLetters = useMemo(() => new Set(bodyItems.map(itemLetter)), [bodyItems]);
  const stats = useMemo(
    () => statsParts(rows, groups.length, summary.data?.total),
    [rows, groups.length, summary.data?.total],
  );
  const itemKindCounts = useMemo(
    () => ({
      groups: stripGroups.length,
      bookSeries: bodyItems.filter((i) => i.kind === 'book').length,
      series: bodyItems.filter((i) => i.kind === 'series').length,
    }),
    [stripGroups, bodyItems],
  );
  const groupSubline = (g: GroupNode) => {
    const c = libraryContentCounts(
      seriesUnderGroup(rows, groups, g.id).map((s) => s.id),
      (id) => memberMap.get(id),
    );
    return groupCountsLine({ groups: g.subgroupCount, ...c });
  };
  const fanOf = (g: GroupNode): FanCover[] =>
    seriesUnderGroup(rows, groups, g.id)
      .slice(0, 3)
      .map((s) => ({ id: s.id, title: s.title, coverUrl: s.coverUrl, contentType: s.contentType }));

  // ---- sheets -----------------------------------------------------------
  const [sheet, setSheet] = useState<SheetKind>(place.filterOpen.current ? 'filter' : null);
  useEffect(() => {
    place.filterOpen.current = sheet === 'filter';
  }, [place, sheet]);
  const [seriesTarget, setSeriesTarget] = useState<SeriesSummary | null>(null);
  const [groupTarget, setGroupTarget] = useState<GroupNode | null>(null);
  const [moveTargets, setMoveTargets] = useState<MoveSeries[]>([]);
  const [createTarget, setCreateTarget] = useState<{ parentId: number | null } | null>(null);
  const [renameTarget, setRenameTarget] = useState<GroupNode | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GroupNode | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);
  const chain = (next: () => void) => {
    setSheet(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(next, CHAIN_MS);
  };

  // ---- Android contextual selection --------------------------------------
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const selecting = android && selected.size > 0;
  const toggleSelected = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectedRows = useMemo(() => rows.filter((r) => selected.has(r.id)), [rows, selected]);
  const singleSelected = selectedRows.length === 1 ? selectedRows[0]! : null;
  const selectionRead = useReadTarget(sheet === 'selectionMore' ? singleSelected : null);

  // Android hardware back: leave selection, then search, then pop the group.
  // Only while Library is the visible screen (it stays mounted under other
  // tabs and pushed series pages, where this listener would swallow Back).
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || (!selecting && !searchOpen && !inGroup)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selecting) setSelected(new Set());
      else if (searchOpen) {
        setSearchOpen(false);
        setQuery('');
      } else setPath(parentId);
      return true;
    });
    return () => sub.remove();
  }, [focused, selecting, searchOpen, inGroup, parentId]);

  // ---- Read button: resolve the volume to open, then the reader / player ----
  const fetchDetail = useFetchSeriesDetail();
  const fetchChapters = useFetchSeriesChapters();
  const openReader = (s: SeriesSummary) => {
    // Series with chapter files may open their next chapter. Offline the
    // chapters fetch would pause forever: open by volume then.
    Promise.all([
      fetchDetail(s.id),
      needsChapters(s) && isOnlineNow() ? fetchChapters(s.id) : undefined,
    ])
      .then(([detail, chapters]) => {
        const target = pickReadTarget(s.contentType, detail.volumesList, chapters);
        if (!target) {
          toast({ message: 'Nothing to open yet', tone: 'info' });
          openSeries(s);
          return;
        }
        navigation.navigate('Reader', {
          ...target,
          coverUrl: s.coverUrl,
          title: s.title,
          contentType: s.contentType,
        });
      })
      .catch(() =>
        toast({
          message:
            s.contentType === 'audio' ? "Couldn't open the player" : "Couldn't open the reader",
          tone: 'err',
        }),
      );
  };

  // ---- A-Z index: cell positions + scroll metrics ---------------------------
  const listRef = useRef<FlashListRef<VirtualRow>>(null);
  // `useScrollPlace` and the jumps below speak `scrollTo({ y })`; the virtualized
  // list takes an offset.
  const scrollRef = useMemo(
    () => ({
      current: {
        scrollTo: (o: { y: number; animated?: boolean }) =>
          listRef.current?.scrollToOffset({ offset: o.y, animated: o.animated ?? false }),
      },
    }),
    [],
  );
  const outerY = useRef(0);
  const bodyY = useRef(0);
  const stripY = useRef<number | null>(null);
  const contentH = useRef(1);
  const viewH = useRef(1);
  // Read only by the fast-scroll thumb, which subscribes: scrolling must not re-render the screen.
  const scrollFrac = useRef(createFractionStore()).current;
  const scrollPlace = useScrollPlace(place, scrollRef);
  const scrollToContentY = (y: number, animated = false) =>
    scrollRef.current.scrollTo({ y: Math.max(0, y), animated });

  // ---- scroll: compact bar + sticky chips --------------------------------
  const [scrolled, setScrolled] = useState(false);
  const [stuck, setStuck] = useState(false);
  const chipsY = useRef<number | null>(null);
  // Landscape phone: no compact title bar (only the status inset stays) and the
  // chip row is a quick-return bar that hides on scroll down.
  const barH = insets.top + (landscape ? 0 : android ? 64 : 44);
  const chipBarH = landscape ? LANDSCAPE_CHIP_BAR : 56;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const s = y > LARGE_TITLE_SCROLL;
    setScrolled((p) => (p === s ? p : s));
    const st = chipsY.current !== null && y > chipsY.current - barH;
    setStuck((p) => (p === st ? p : st));
    // The virtualized list reports its sizes with each scroll event.
    const { contentSize, layoutMeasurement } = e.nativeEvent;
    if (contentSize) {
      contentH.current = contentSize.height;
      scrollPlace.onContentSizeChange(contentSize.width, contentSize.height);
    }
    if (layoutMeasurement) viewH.current = layoutMeasurement.height;
    const max = contentH.current - viewH.current;
    if (max > 0) scrollFrac.set(Math.min(1, Math.max(0, y / max)));
    scrollPlace.onScrollEvent(e);
  };
  const quick = useQuickReturn(landscape, barH + chipBarH, onScroll);

  // A turn or a grid/list switch re-chunks the rows, so the same pixel offset
  // would land on other series: keep the first visible series at the top.
  const onRowsViewable = useKeepTopItem({
    listRef,
    layoutKey: `${filter.view}:${numCols}`,
    dataKey: [
      filter.sort,
      query.trim(),
      path ?? '',
      filter.contentTypes.join(','),
      filter.read,
      filter.mon,
      filter.health,
      filter.fresh,
    ].join('|'),
    rowFirstKey: phoneRowFirstKey(bodyKeys[0]),
    rowIndexOfKey: phoneRowIndexOfKey(bodyKeys, numCols, filter.view === 'grid'),
    offset: barH + chipBarH,
    topKeyRef: place.topKey,
    ready: bodyKeys.length > 0,
    onUnplaceable: scrollPlace.restoreFraction,
  });

  // ---- navigation helpers ---------------------------------------------------
  const openSeries = (s: { id: number }) =>
    navigation.navigate('SeriesOverview', { seriesId: String(s.id) });
  const openSettings = (screen: 'LibraryScan') =>
    navigation.getParent<NavigationProp<AppTabsParamList>>()?.navigate('Settings', { screen });
  // Both Add actions open the global Search screen in Discover scope.
  const addSeries = gate(() => openSearch({ scope: 'discover' }));
  const onFilter = online
    ? () => setSheet('filter')
    : () => toast({ message: 'Unavailable offline', tone: 'info' });
  const clearAll = () => {
    filter.clearFilters();
    setQuery('');
  };

  const toggleMonitor = (list: SeriesSummary[]) => {
    const on = list.some((s) => !s.monitored);
    // Monitor only patches the unmonitored ones; the rest keep their mode.
    const turnedOn = list.filter((s) => !s.monitored).length;
    const kept = list.length - turnedOn;
    monitoring.mutate(
      { series: list, monitored: on },
      {
        onSuccess: (stored) =>
          on && monitorDidNotStick(stored)
            ? toast({
                message:
                  list.length === 1
                    ? `Monitoring is still off for "${list[0]!.title}"`
                    : 'Monitoring is still off for some of these series',
                tone: 'err',
              })
            : toast({
                message:
                  list.length === 1
                    ? on
                      ? stored[0] === 'all' &&
                        list[0]!.contentType !== 'ebook' &&
                        list[0]!.contentType !== 'audio'
                        ? `Monitoring all volumes of "${list[0]!.title}"`
                        : `Monitoring "${list[0]!.title}"`
                      : `Stopped monitoring "${list[0]!.title}"`
                    : on
                      ? kept > 0
                        ? `Monitoring ${turnedOn} more series (${kept} already monitored)`
                        : `Monitoring ${list.length} series`
                      : `Stopped monitoring ${list.length} series`,
                tone: 'ok',
              }),
        onError: () => toast({ message: "Couldn't update monitoring", tone: 'err' }),
      },
    );
  };
  const removeFromPhone = (s: SeriesSummary) => {
    const keys = phoneBySeries.get(s.id);
    if (!keys) return;
    phone
      .removeMany(keys)
      .then(() => toast({ message: `Removed from ${device}`, tone: 'ok' }))
      .catch(() => toast({ message: "Couldn't remove the download", tone: 'err' }));
  };
  const moveOf = (s: SeriesSummary): MoveSeries => ({
    id: s.id,
    title: s.title,
    coverUrl: s.coverUrl,
    groupId: s.groupId,
  });
  // Convert to collection: admins, every title a standalone ebook (or every
  // one an audiobook) in no collection yet.
  const convertable = (list: readonly SeriesSummary[]) => {
    const ct = list[0] ? collectionTypeOf(list[0].contentType) : null;
    return (
      isAdmin &&
      ct !== null &&
      list.every((x) => x.contentType === list[0]!.contentType && !memberMap.has(x.id))
    );
  };
  const openConvert = (list: readonly SeriesSummary[]) => {
    const ct = list[0] ? collectionTypeOf(list[0].contentType) : null;
    if (!ct) return;
    navigation.navigate('CollectionMatch', {
      mode: 'convert',
      contentType: ct,
      seriesIds: list.map((x) => x.id),
    });
  };
  const handlersFor = (s: SeriesSummary, close: () => void): SeriesActionHandlers => ({
    onRead: (params) => {
      close();
      navigation.navigate('Reader', {
        ...params,
        coverUrl: s.coverUrl,
        title: s.title,
        contentType: s.contentType,
      });
    },
    onOpen: () => {
      close();
      openSeries(s);
    },
    onMove: gate(() =>
      chain(() => {
        setMoveTargets([moveOf(s)]);
        setSheet('move');
      }),
    ),
    onToggleMonitor: gate(() => {
      close();
      toggleMonitor([s]);
    }),
    onDownload: () => {
      close();
      navigation.navigate('SeriesVolumes', { seriesId: String(s.id) });
    },
    onRemoveFromPhone: () => {
      close();
      removeFromPhone(s);
    },
    onConvert: convertable([s])
      ? gate(() => {
          close();
          openConvert([s]);
        })
      : undefined,
  });

  const onSeriesPress = (s: SeriesSummary) => (selecting ? toggleSelected(s.id) : openSeries(s));
  const onSeriesLongPress = (s: SeriesSummary) => {
    // Android selection mode exists for the bulk actions (Move, Monitor),
    // which are admin-only; members get the single-series actions sheet
    // rather than an empty selection bar.
    if (android && isAdmin) toggleSelected(s.id);
    else {
      setSeriesTarget(s);
      setSheet('series');
    }
  };
  const onGroupLongPress = (g: GroupNode) => {
    if (!isAdmin) return;
    setGroupTarget(g);
    setSheet('group');
  };
  const onGroupDeleted = (deletedParentId: number | null) => {
    if (path !== null && deleteTarget && descendantGroupIds(groups, deleteTarget.id).has(path)) {
      setPath(deletedParentId);
    }
  };

  // ---- header pieces --------------------------------------------------------
  const MoreIcon = android ? MoreVertical : MoreHorizontal;
  const libraryMenu: MenuItem[] = [
    ...(!android
      ? [{ icon: Plus, label: 'Add series', id: 'add', onPress: () => chain(addSeries) }]
      : []),
    ...(isAdmin
      ? [
          {
            icon: FolderPlus,
            label: 'New group',
            id: 'new-group',
            onPress: gate(() => chain(() => setCreateTarget({ parentId: null }))),
          },
          {
            icon: FolderInput,
            label: 'Import a folder',
            id: 'import',
            hint: android ? undefined : 'Settings',
            onPress: gate(() => {
              setSheet(null);
              openSettings('LibraryScan');
            }),
          },
          {
            icon: Wand2,
            label: 'Rename all',
            id: 'rename-all',
            onPress: gate(() => chain(() => setSheet('rename-all'))),
          },
        ]
      : []),
  ];
  const headerTrailing = inGroup ? (
    isAdmin ? (
      <BarIconButton
        icon={MoreIcon}
        label="Group actions"
        testID="btn-group-actions"
        onPress={() => {
          setGroupTarget(currentGroup);
          setSheet('group');
        }}
      />
    ) : null
  ) : (
    <>
      {isAdmin ? (
        <BarIconButton
          icon={MoreIcon}
          label="More library actions"
          testID="library-more"
          onPress={() => setSheet('more')}
        />
      ) : null}
      {!android ? (
        <Pressable
          testID="library-add"
          accessibilityRole="button"
          accessibilityLabel="Add series"
          onPress={addSeries}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.primary,
            transform: [{ scale: pressed ? 0.95 : 1 }],
          })}
        >
          <Plus size={22} color={t.primaryFg} />
        </Pressable>
      ) : null}
    </>
  );

  const crumbs = currentGroup ? crumbChain(groups, currentGroup.id) : [];
  const groupHeader = inGroup ? (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
      <View style={{ marginLeft: -4, marginTop: 2 }}>
        <BackButton
          testID="group-back-chip"
          label={
            parentId !== null
              ? `Back to ${groups.find((g) => g.id === parentId)?.name ?? 'Library'}`
              : 'Back to Library'
          }
          onBack={() => setPath(parentId)}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityLabel="Breadcrumb"
          contentContainerStyle={{ alignItems: 'center', gap: 4 }}
        >
          <Pressable testID="group-crumb-library" onPress={() => setPath(null)}>
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}>
              Library
            </Text>
          </Pressable>
          {crumbs.slice(0, -1).map((c) => (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <ChevronRight size={12} color={t.textMuted} />
              <Pressable onPress={() => setPath(c.id)}>
                <Text
                  style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}
                >
                  {c.name}
                </Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
        <LargeTitle
          title={currentGroup.name}
          subtitle={
            <Text
              style={{
                marginTop: 4,
                fontFamily: fonts.mono.regular,
                fontSize: 12,
                color: t.textMuted,
              }}
            >
              {groupCountsLine(itemKindCounts)}
            </Text>
          }
          trailing={headerTrailing}
        />
      </View>
    </View>
  ) : null;

  // ---- render helpers -----------------------------------------------------
  const flatPath = (s: SeriesSummary) => (flat && s.groupId !== null ? s.groupPath : undefined);
  const renderCell = (it: LibraryItem): ReactNode => {
    if (it.kind === 'group') {
      return (
        <GroupCard
          group={it.group}
          fan={fanOf(it.group)}
          subline={groupSubline(it.group)}
          hot={false}
          onPress={() => setPath(it.group.id)}
          onLongPress={isAdmin ? () => onGroupLongPress(it.group) : undefined}
        />
      );
    }
    if (it.kind === 'book') {
      return (
        <BookCard
          book={it.book}
          members={it.members}
          liveProgress={liveProgress}
          narrow
          compact={compact}
          showType={showType}
          onPress={() =>
            navigation.navigate('BookSeriesDetail', { bookSeriesId: String(it.book.id) })
          }
        />
      );
    }
    const s = it.series;
    return (
      <GridCard
        series={s}
        downloadProgress={liveProgress.get(s.id) ?? null}
        onPhone={phoneBySeries.has(s.id)}
        selected={selecting ? selected.has(s.id) : undefined}
        groupPath={flatPath(s)}
        narrow
        compact={compact}
        showType={showType}
        onRead={() => openReader(s)}
        onPress={() => onSeriesPress(s)}
        onLongPress={() => onSeriesLongPress(s)}
      />
    );
  };
  const renderRow = (it: LibraryItem): ReactNode => {
    if (it.kind === 'group') {
      return (
        <GroupListRow
          key={itemKey(it)}
          group={it.group}
          subline={groupSubline(it.group)}
          onPress={() => setPath(it.group.id)}
          onLongPress={isAdmin ? () => onGroupLongPress(it.group) : undefined}
        />
      );
    }
    if (it.kind === 'book') {
      return (
        <BookListRow
          key={itemKey(it)}
          book={it.book}
          members={it.members}
          liveProgress={liveProgress}
          onPress={() =>
            navigation.navigate('BookSeriesDetail', { bookSeriesId: String(it.book.id) })
          }
        />
      );
    }
    const s = it.series;
    return (
      <ListRow
        key={itemKey(it)}
        series={s}
        downloadProgress={liveProgress.get(s.id) ?? null}
        onPhone={phoneBySeries.has(s.id)}
        selected={selecting ? selected.has(s.id) : undefined}
        groupPath={flatPath(s)}
        onPress={() => onSeriesPress(s)}
        onLongPress={onSeriesLongPress && (() => onSeriesLongPress(s))}
      />
    );
  };

  // ---- full-screen branches ---------------------------------------------------
  const view = filter.view;
  const loading = online && q.isLoading && !q.data;
  const empty = online && !loading && rows.length === 0 && groups.length === 0 && !flat;
  // The series rows exist only in the final branch below (online, loaded, not empty, with items).
  const showRows = online && !loading && !empty && items.length > 0;
  const virtualRows = useMemo(
    () => (showRows ? rowsOf(bodyItems, view === 'grid' ? numCols : 1, view === 'grid') : []),
    [showRows, bodyItems, view, numCols],
  );
  // Rows are memoized: they re-render when their data or `rowsDeps` change, not on
  // every scroll-driven render of this screen. The latest render helpers are
  // read through a ref, so the row callbacks never go stale.
  const rowCtx = useRef({ renderCell, renderRow, numCols, gutter, rule: t.border });
  rowCtx.current = { renderCell, renderRow, numCols, gutter, rule: t.border };
  const rowsDeps = useMemo(
    () => ({
      selecting,
      selected,
      liveProgress,
      phoneBySeries,
      compact,
      showType,
      flat,
      isAdmin,
      groups,
      view,
      numCols,
      gutter,
      rule: t.border,
      online,
    }),
    [
      selecting,
      selected,
      liveProgress,
      phoneBySeries,
      compact,
      showType,
      flat,
      isAdmin,
      groups,
      view,
      numCols,
      gutter,
      t.border,
      online,
    ],
  );
  if (online && q.isError && !q.data) {
    return <NetworkErrorScreen cachedCount={0} onRetry={() => q.refetch()} />;
  }

  const offlineRows = offlineSeries.filter(
    (r) => filter.contentTypes.length === 0 || filter.contentTypes.includes(r.contentType),
  );
  const offlineCounts = typeCounts(
    offlineSeries.map((r) => ({ contentType: r.contentType }) as SeriesSummary),
  );
  const counts = online ? onlineCounts : offlineCounts;
  const total = online ? rows.length : offlineSeries.length;

  const chipsBar = (prefix: string) => (
    <TypeChipsBar
      prefix={prefix}
      gutter={gutter}
      counts={counts}
      total={total}
      inGroupCount={inGroup ? shownSeries : null}
      facetCount={facetCount}
      onFilter={onFilter}
    />
  );

  const activeFacets = (
    [
      ['read', READ_OPTIONS, 'Reading', filter.read, () => filter.setRead('all')],
      ['mon', MON_OPTIONS, 'Monitoring', filter.mon, () => filter.setMon('all')],
      ['fresh', FRESH_OPTIONS, 'Arrivals', filter.fresh, () => filter.setFresh('all')],
      ['health', HEALTH_OPTIONS, 'On disk', filter.health, () => filter.setHealth('all')],
    ] as const
  ).filter(([, , , v]) => v !== 'all');

  let body: ReactNode;
  if (!online) {
    body =
      offlineSeries.length === 0 ? (
        <CenteredState
          icon={CloudOff}
          title="No downloaded series"
          body="Download volumes while you're online to read them offline."
        />
      ) : offlineRows.length === 0 ? (
        <CenteredState icon={Search} title="Nothing saved for this filter">
          <Button variant="secondary" label="Show all" onPress={() => filter.setContentTypes([])} />
        </CenteredState>
      ) : view === 'grid' ? (
        <Grid
          cols={numCols}
          cells={offlineRows.map((r) => ({
            key: r.readableKey,
            node: (
              <OfflineTile
                row={r}
                onPress={() =>
                  r.seriesId != null
                    ? navigation.navigate('SeriesOverview', { seriesId: String(r.seriesId) })
                    : undefined
                }
              />
            ),
          }))}
        />
      ) : (
        <View style={{ borderTopWidth: 1, borderTopColor: t.border }}>
          {offlineRows.map((r) => (
            <OfflineRow
              key={r.readableKey}
              row={r}
              onPress={() =>
                r.seriesId != null
                  ? navigation.navigate('SeriesOverview', { seriesId: String(r.seriesId) })
                  : undefined
              }
            />
          ))}
        </View>
      );
  } else if (loading) {
    body = (
      <View testID="library-loading" accessibilityState={{ busy: true }}>
        <Grid
          cols={numCols}
          cells={Array.from({ length: numCols * 3 }, (_, i) => ({
            key: `sk${i}`,
            node: (
              <View style={{ gap: 8 }}>
                <Skeleton
                  variant="cover"
                  width="100%"
                  style={{ aspectRatio: 2 / 3, borderRadius: 8 }}
                />
                <Skeleton variant="line" width="80%" />
                <Skeleton variant="line" width="50%" />
              </View>
            ),
          }))}
        />
      </View>
    );
  } else if (empty) {
    body = (
      <CenteredState
        testID="library-empty"
        icon={LibraryIcon}
        title="Your library is empty"
        body="Add your first series and bookkeeprr starts watching every indexer you've connected for new volumes, issues and books."
      >
        <View style={{ gap: 10 }}>
          <Button
            testID="library-empty-add"
            size="lg"
            icon={Compass}
            label="Find something to add"
            onPress={addSeries}
          />
          {isAdmin ? (
            <Button
              testID="library-empty-import"
              size="lg"
              variant="secondary"
              label="Import a folder"
              onPress={gate(() => openSettings('LibraryScan'))}
            />
          ) : null}
        </View>
      </CenteredState>
    );
  } else if (items.length === 0) {
    body =
      inGroup && currentGroup ? (
        <CenteredState
          testID="library-group-empty"
          icon={Folder}
          dashed
          title="This group is empty"
          {...(isAdmin
            ? { body: 'Long-press any series in your library and choose Move to group.' }
            : {})}
        >
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button variant="secondary" label="Back" onPress={() => setPath(parentId)} />
            </View>
            {isAdmin ? (
              <View style={{ flex: 1 }}>
                <Button
                  variant="danger"
                  label="Delete group"
                  onPress={gate(() => setDeleteTarget(currentGroup))}
                />
              </View>
            ) : null}
          </View>
        </CenteredState>
      ) : (
        <CenteredState
          testID="library-no-matches"
          icon={Search}
          title={
            query.trim() ? `No titles match "${query.trim()}"` : 'No series match these filters'
          }
          body={
            query.trim()
              ? 'Try a different spelling, or search by series name.'
              : 'Loosen a filter to see more of your library.'
          }
        >
          <Button
            testID="library-clear-filters"
            variant="secondary"
            label="Clear search and filters"
            onPress={clearAll}
          />
        </CenteredState>
      );
  } else {
    const strip =
      stripGroups.length > 0 ? (
        <View
          onLayout={(e) => {
            stripY.current = e.nativeEvent.layout.y;
          }}
        >
          <GroupStrip count={stripGroups.length} gutter={gutter}>
            {stripGroups.map((it) =>
              it.kind === 'group' ? (
                <GroupStripTile
                  key={itemKey(it)}
                  group={it.group}
                  fan={fanOf(it.group)}
                  subline={groupSubline(it.group)}
                  onPress={() => setPath(it.group.id)}
                  onMenu={isAdmin ? () => onGroupLongPress(it.group) : undefined}
                />
              ) : null,
            )}
          </GroupStrip>
        </View>
      ) : null;
    // The series themselves are the list's rows (virtualized); only the groups
    // strip lives in the header.
    body = strip;
  }

  // A-Z index for title sorts (phone, 8+ items in view).
  const indexOn =
    online && !loading && !selecting && showsLetterIndex(filter.sort, bodyItems.length);
  const railLetters = filter.sort === 'title:desc' ? [...INDEX_LETTERS].reverse() : INDEX_LETTERS;
  const stickyH = chipBarH;
  // The A-Z track sits between the pinned bars and the bottom edge of the page.
  const [pageH, setPageH] = useState(0);
  const indexTop = landscape ? barH + chipBarH + 8 : barH + 140;
  const indexBottom = landscape ? 16 : bottomClearance + (android ? 72 : 24);
  const trackOk = (isAndroid: boolean) =>
    !landscape ||
    pageH === 0 ||
    indexTrackFits(indexTrackHeight(pageH, indexTop, indexBottom), isAndroid);
  const jumpToLetter = (l: string) => {
    const idx = bodyItems.findIndex((x) => itemLetter(x) === l);
    if (idx < 0) return;
    // Rows have no measured offsets: scroll to the row, leaving room under the pinned bars.
    void listRef.current?.scrollToIndex({
      index: rowIndexOf(idx, numCols, view === 'grid'),
      animated: false,
      viewOffset: -(barH + stickyH),
    });
  };
  const letterAtFrac = (fr: number) => {
    const it = bodyItems[Math.min(bodyItems.length - 1, Math.floor(fr * bodyItems.length))];
    return it ? itemLetter(it) : null;
  };
  // Header stats are shortcuts: series clears filters, monitored filters,
  // groups scrolls to the strip.
  const toGroups = () => {
    clearAll();
    setPath(null);
    setTimeout(() => {
      if (stripY.current !== null) {
        // Header offsets are measured inside the list header, below the content padding.
        scrollToContentY(
          insets.top + 8 + outerY.current + bodyY.current + stripY.current - barH - stickyH,
          true,
        );
      }
    }, 60);
  };

  const title = inGroup && currentGroup ? currentGroup.name : 'Library';
  const showChips = !empty;
  const fabVisible = android && !inGroup && !loading && !selecting && online;

  return (
    <View
      testID={`screen-library-${view}`}
      onLayout={(e) => setPageH(e.nativeEvent.layout.height)}
      style={{ flex: 1, backgroundColor: t.bg }}
    >
      <>
        <FlashList
          ref={listRef}
          testID="library-scroll"
          data={virtualRows}
          extraData={rowsDeps}
          keyExtractor={(r: VirtualRow) => r.key}
          getItemType={(r: VirtualRow) => r.kind}
          onViewableItemsChanged={onRowsViewable}
          renderItem={({ item: r }: { item: VirtualRow }) => (
            <LibraryRowView row={r} deps={rowsDeps} ctx={rowCtx} />
          )}
          onScroll={quick.onScrollJs}
          onContentSizeChange={(w: number, h: number) => {
            contentH.current = h;
            scrollPlace.onContentSizeChange(w, h);
          }}
          onLayout={(e: LayoutChangeEvent) => {
            viewH.current = e.nativeEvent.layout.height;
            scrollPlace.onViewLayout(e);
          }}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          refreshControl={
            online ? (
              <RefreshControl
                refreshing={q.isFetching && !q.isLoading}
                onRefresh={() => {
                  q.refetch();
                  groupsQ.refetch();
                }}
                tintColor={t.primary}
                colors={[t.primary]}
                progressBackgroundColor={t.elevated}
              />
            ) : undefined
          }
          contentContainerStyle={{
            paddingTop: insets.top + 8,
            paddingBottom: bottomClearance,
          }}
          ListHeaderComponent={
            <>
              <View style={{ paddingHorizontal: gutter }}>
                {android && !inGroup ? (
                  <View style={{ marginBottom: 20 }}>
                    {searchOpen ? (
                      <SearchField
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Search your library"
                        onBack={() => {
                          setSearchOpen(false);
                          setQuery('');
                        }}
                      />
                    ) : (
                      <SearchBarButton
                        testID="library-search-bar"
                        onOpen={() => setSearchOpen(true)}
                      />
                    )}
                  </View>
                ) : null}
                {inGroup ? (
                  groupHeader
                ) : (
                  <LargeTitle
                    title="Library"
                    subtitle={
                      loading ? (
                        <View style={{ marginTop: 8 }}>
                          <Skeleton variant="line" width={190} />
                        </View>
                      ) : (
                        <Text
                          testID="library-stats"
                          style={{
                            marginTop: 4,
                            fontFamily: fonts.mono.regular,
                            fontSize: 12,
                            color: t.textMuted,
                          }}
                        >
                          {!online ? (
                            `${offlineSeries.length} saved on ${device}`
                          ) : !stats ? (
                            'Nothing here yet'
                          ) : (
                            <>
                              <Text
                                testID="library-stats-series"
                                accessibilityRole="button"
                                accessibilityLabel={`${stats.series}: show everything`}
                                onPress={clearAll}
                              >
                                {stats.series}
                              </Text>
                              {' · '}
                              <Text
                                testID="library-stats-monitored"
                                accessibilityRole="button"
                                accessibilityLabel={`${stats.monitored}: filter to monitored`}
                                onPress={() => filter.setMon('monitored')}
                              >
                                {stats.monitored}
                              </Text>
                              {' · '}
                              <Text
                                testID="library-stats-groups"
                                accessibilityRole="button"
                                accessibilityLabel={`${stats.groups}: jump to groups`}
                                onPress={toGroups}
                              >
                                {stats.groups}
                              </Text>
                              {stats.size ? ` · ${stats.size}` : ''}
                            </>
                          )}
                        </Text>
                      )
                    }
                    trailing={online ? headerTrailing : null}
                  />
                )}
                {!online ? (
                  <View style={{ marginTop: 16 }}>
                    <Banner
                      tone="warn"
                      icon={CloudOff}
                      title="Offline."
                      testID="library-offline-banner"
                    >
                      {`Showing the ${offlineSeries.length} ${offlineSeries.length === 1 ? 'title' : 'titles'} saved on ${device}.`}
                    </Banner>
                  </View>
                ) : null}
              </View>

              {showChips ? (
                <View
                  onLayout={(e) => {
                    chipsY.current = e.nativeEvent.layout.y;
                  }}
                  style={{ marginTop: 16, paddingVertical: 10 }}
                >
                  {chipsBar('')}
                </View>
              ) : null}

              <View
                style={{ paddingHorizontal: gutter }}
                onLayout={(e) => {
                  outerY.current = e.nativeEvent.layout.y;
                }}
              >
                {online && !loading && !empty && rows.length > 0 ? (
                  <View
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}
                  >
                    <Pressable
                      testID="library-sort"
                      accessibilityRole="button"
                      accessibilityLabel={`Sorted by ${sortLabel(filter.sort)}`}
                      onPress={onFilter}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 }}
                    >
                      <ArrowUpDown size={14} color={t.textMuted} />
                      <Text
                        style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
                      >
                        {sortLabel(filter.sort)}
                      </Text>
                    </Pressable>
                    <Text
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        fontFamily: fonts.sans.regular,
                        fontSize: 13,
                        color: t.textMuted,
                      }}
                    >
                      {flat ? `· ${shownSeries} of ${rows.length} shown` : ''}
                    </Text>
                    <ViewToggle />
                  </View>
                ) : null}
                {facetCount > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ marginHorizontal: -gutter, marginBottom: 8 }}
                    contentContainerStyle={{ gap: 6, paddingHorizontal: gutter }}
                  >
                    {activeFacets.map(([k, opts, label, v, clear]) => (
                      <Pressable
                        key={k}
                        testID={`library-facet-${k}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove filter ${label}`}
                        onPress={clear}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          height: 32,
                          paddingLeft: 12,
                          paddingRight: 8,
                          borderRadius: android ? 8 : 16,
                          borderWidth: 1,
                          borderColor: t.primary,
                          backgroundColor: t.elevated,
                        }}
                      >
                        <Text
                          style={{ fontFamily: fonts.sans.medium, fontSize: 12.5, color: t.text }}
                        >
                          {`${label}: ${(opts as ReadonlyArray<{ value: string; label: string }>).find((o) => o.value === v)?.label ?? v}`}
                        </Text>
                        <X size={14} color={t.text} />
                      </Pressable>
                    ))}
                    <Pressable
                      testID="library-clear-facets"
                      accessibilityRole="button"
                      onPress={() => {
                        filter.setRead('all');
                        filter.setMon('all');
                        filter.setHealth('all');
                        filter.setFresh('all');
                      }}
                      style={{ height: 32, justifyContent: 'center', paddingHorizontal: 8 }}
                    >
                      <Text
                        style={{ fontFamily: fonts.sans.medium, fontSize: 12.5, color: t.primary }}
                      >
                        Clear all
                      </Text>
                    </Pressable>
                  </ScrollView>
                ) : null}
                <View
                  style={{ paddingTop: 4 }}
                  onLayout={(e) => {
                    bodyY.current = e.nativeEvent.layout.y;
                  }}
                >
                  {body}
                </View>
              </View>
            </>
          }
          ListFooterComponent={
            <View style={{ paddingHorizontal: gutter }}>
              {online && !loading && items.length > 0 ? (
                <Text
                  style={[
                    text.bodySm,
                    { marginTop: 24, textAlign: 'center', fontSize: 12, color: t.textMuted },
                  ]}
                >
                  {android
                    ? 'Long-press a title to select it'
                    : 'Long-press a title for more actions'}
                </Text>
              ) : null}
            </View>
          }
        />

        {indexOn && !android && trackOk(android) ? (
          <LetterRail
            letters={railLetters}
            present={presentLetters}
            onJump={jumpToLetter}
            top={indexTop}
            bottom={indexBottom}
          />
        ) : null}
        {indexOn && android && trackOk(android) ? (
          <FastScroll
            fraction={0}
            store={scrollFrac}
            letterAt={letterAtFrac}
            onScrub={(fr) => scrollToContentY(fr * (contentH.current - viewH.current))}
            top={indexTop}
            bottom={indexBottom}
          />
        ) : null}

        <CompactTitleBar title={title} visible={scrolled && !selecting} />
        {stuck && showChips && !selecting ? (
          <Animated.View
            testID="library-sticky-bar"
            style={[
              {
                position: 'absolute',
                top: barH,
                left: 0,
                right: 0,
                zIndex: 19,
                paddingVertical: landscape ? 2 : 10,
                backgroundColor: android ? t.elevated : t.bg,
                borderBottomWidth: android ? 0 : 1,
                borderBottomColor: t.border,
              },
              quick.barStyle,
            ]}
          >
            {chipsBar('library-sticky-')}
          </Animated.View>
        ) : null}

        {selecting ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30 }}>
            <SelectionBar
              count={selected.size}
              onClose={() => setSelected(new Set())}
              actions={
                <>
                  {/* Move and monitor PATCH the series: admin-only. */}
                  {isAdmin ? (
                    <>
                      <BarIconButton
                        icon={FolderInput}
                        label="Move to group"
                        testID="selection-move"
                        onPress={gate(() => {
                          setMoveTargets(selectedRows.map(moveOf));
                          setSheet('move');
                        })}
                      />
                      <BarIconButton
                        icon={selectedRows.some((s) => !s.monitored) ? Bell : BellOff}
                        label={
                          selectedRows.some((s) => !s.monitored)
                            ? 'Monitor new releases'
                            : 'Stop monitoring'
                        }
                        testID="selection-monitor"
                        onPress={gate(() => {
                          toggleMonitor(selectedRows);
                          setSelected(new Set());
                        })}
                      />
                      {convertable(selectedRows) ? (
                        <BarIconButton
                          icon={LibraryIcon}
                          label="Convert to collection"
                          testID="selection-convert"
                          onPress={gate(() => {
                            const list = selectedRows;
                            setSelected(new Set());
                            openConvert(list);
                          })}
                        />
                      ) : null}
                    </>
                  ) : null}
                  {singleSelected ? (
                    <BarIconButton
                      icon={MoreVertical}
                      label="More actions"
                      testID="selection-more"
                      onPress={() => setSheet('selectionMore')}
                    />
                  ) : null}
                </>
              }
            />
          </View>
        ) : null}

        {fabVisible ? (
          <View style={{ position: 'absolute', right: 16, bottom: 16, zIndex: 25 }}>
            <Fab icon={Plus} label="Add series" testID="library-add-fab" onPress={addSeries} />
          </View>
        ) : null}

        {/* ---- overlays ---- */}
        <LibraryFilterSheet
          open={sheet === 'filter'}
          onClose={() => setSheet(null)}
          pool={pool}
          shown={matched.length}
          coverSizes
        />
        {android ? (
          <DropMenu
            open={sheet === 'more'}
            onClose={() => setSheet(null)}
            groups={[
              libraryMenu.filter((i) => i.id === 'new-group'),
              libraryMenu.filter((i) => i.id === 'import' || i.id === 'rename-all'),
            ].filter((g) => g.length > 0)}
          />
        ) : (
          <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} label="Library actions">
            <SheetHeader title="Library" onClose={() => setSheet(null)} />
            <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
              <ActionList testID="library-action" items={libraryMenu} />
            </View>
          </Sheet>
        )}
        {sheet === 'rename-all' ? <RenameAllSheet open onClose={() => setSheet(null)} /> : null}
        <SeriesActionsSheet
          series={sheet === 'series' ? seriesTarget : null}
          visible={sheet === 'series'}
          onClose={() => setSheet(null)}
          groupLabel={
            seriesTarget?.groupId != null
              ? displayPath(groups, seriesTarget.groupId) || seriesTarget.groupPath || 'Group'
              : 'No group'
          }
          onPhone={seriesTarget ? phoneBySeries.has(seriesTarget.id) : false}
          admin={isAdmin}
          handlers={
            seriesTarget
              ? handlersFor(seriesTarget, () => setSheet(null))
              : {
                  onRead: () => undefined,
                  onOpen: () => undefined,
                  onMove: () => undefined,
                  onToggleMonitor: () => undefined,
                  onDownload: () => undefined,
                  onRemoveFromPhone: () => undefined,
                }
          }
        />
        {android && singleSelected ? (
          <DropMenu
            open={sheet === 'selectionMore'}
            onClose={() => setSheet(null)}
            groups={(() => {
              const h = handlersFor(singleSelected, () => setSelected(new Set()));
              const { primary, secondary } = seriesActionItems(
                singleSelected,
                selectionRead,
                phoneBySeries.has(singleSelected.id),
                h,
                isAdmin,
                device,
              );
              return [
                primary,
                secondary.filter((i) => i.id === 'download' || i.id === 'remove-phone'),
              ];
            })()}
          />
        ) : null}
        {moveTargets.length > 0 ? (
          <MoveToGroupSheet
            series={moveTargets}
            visible={sheet === 'move'}
            onClose={() => setSheet(null)}
            onMoved={() => setSelected(new Set())}
          />
        ) : null}
        <GroupActionsSheet
          group={sheet === 'group' ? groupTarget : null}
          visible={sheet === 'group'}
          onClose={() => setSheet(null)}
          onRename={gate(() => {
            const g = groupTarget;
            chain(() => setRenameTarget(g));
          })}
          onNewSubgroup={gate(() => {
            const g = groupTarget;
            chain(() => setCreateTarget({ parentId: g?.id ?? null }));
          })}
          onDelete={gate(() => {
            const g = groupTarget;
            chain(() => setDeleteTarget(g));
          })}
        />
        <CreateGroupSheet
          visible={createTarget !== null}
          parentId={createTarget?.parentId ?? null}
          groups={groups}
          onClose={() => setCreateTarget(null)}
        />
        <RenameGroupSheet
          group={renameTarget}
          visible={renameTarget !== null}
          onClose={() => setRenameTarget(null)}
        />
        <DeleteGroupConfirmSheet
          group={deleteTarget}
          groups={groups}
          visible={deleteTarget !== null}
          onClose={() => setDeleteTarget(null)}
          onDeleted={onGroupDeleted}
        />
      </>
    </View>
  );
}

/** Grid / list toggle on the result line (mock radiogroup of two icons). */
function ViewToggle() {
  const t = useTokens();
  const { view, setView } = useLibraryFilter();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="View"
      style={{
        flexDirection: 'row',
        padding: 2,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.sunken,
      }}
    >
      {(
        [
          ['grid', LayoutGrid, 'Grid'],
          ['list', List, 'List'],
        ] as const
      ).map(([v, Icon, label]) => {
        const on = view === v;
        return (
          <Pressable
            key={v}
            testID={`library-view-${v}`}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: on }}
            onPress={() => setView(v)}
            style={{
              width: 36,
              height: 32,
              borderRadius: 8,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? t.primary : TRANSPARENT,
            }}
          >
            <Icon size={16} color={on ? t.primaryFg : t.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
}
