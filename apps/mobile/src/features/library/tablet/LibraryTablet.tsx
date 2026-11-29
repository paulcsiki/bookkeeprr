import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BackHandler,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { NavigationProp } from '@react-navigation/native';
import {
  ChevronRight,
  CloudOff,
  Compass,
  Folder,
  Library as LibraryIcon,
  MoreHorizontal,
  MoreVertical,
  Plus,
  Search,
  X,
} from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import {
  BackButton,
  BarIconButton,
  Banner,
  Button,
  ContextMenu,
  CTX_LONG_PRESS_MS,
  Skeleton,
  toast,
  toastUndo,
  useDeviceName,
  useKitPlatform,
  useBottomClearance,
  useShellInsets,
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
} from '@/api/hooks';
import { useBookSeriesMemberMap } from '@/api/hooks/useBookSeries';
import { collectionTypeOf } from '@/features/collections/model';
import { useShellFab } from '@/state/shellFabStore';
import { GridCard } from '../GridCard';
import { GroupStrip, GroupStripTile, type FanCover } from '../GroupTile';
import { useLibraryPlace, useScrollPlace } from '../libraryPlace';
import { INDEX_LETTERS } from '../LetterIndex';
import { BookCard } from '../BookTile';
import { OfflineRow, OfflineTile } from '../OfflineTile';
import {
  HEALTH_OPTIONS,
  MON_OPTIONS,
  READ_OPTIONS,
  FRESH_OPTIONS,
  apiSortFor,
  buildLibraryItems,
  groupCountsLine,
  itemKey,
  letterOf,
  seriesCountOf,
  statsParts,
  typeCounts,
  type LibraryItem,
} from '../libraryModel';
import { applyLibraryFilters } from '../applyFilters';
import { MoveToGroupSheet, type MoveSeries } from '../groups/MoveToGroupSheet';
import { CreateGroupSheet } from '../groups/CreateGroupSheet';
import { RenameGroupSheet } from '../groups/RenameGroupSheet';
import { DeleteGroupConfirmSheet } from '../groups/DeleteGroupConfirmSheet';
import { crumbChain, descendantGroupIds, seriesUnderGroup, type GroupNode } from '../groups/lib';
import { useOpenReader } from '../useOpenReader';
import { useOpenSearch } from '@/navigation/shellActions';
import { NetworkErrorScreen } from '@/features/system/NetworkErrorScreen';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { useOfflineLibrarySeries } from '@/features/system/offlineContent';
import { useOfflineDownloads } from '@/features/reader/lib/useOfflineDownloads';
import { DockedSearch } from '@/features/search/DockedSearch';
import { libraryContentCounts } from '@bookkeeprr/logic';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { RenameAllSheet } from '@/features/library/RenameAllSheet';
import { useLayout } from '@/responsive/useLayout';
import type { LibraryStackParamList, AppTabsParamList } from '@/navigation/types';
import type { SeriesSummary } from '@/api/schemas';
import {
  coverColumns,
  groupMenuGroups,
  moreMenuGroups,
  seriesMenuGroups,
  showsLanes,
  showsTabletRail,
  sortMenuGroups,
  GRID_GAP,
} from './model';
import { TabletToolbar } from './TabletToolbar';
import { TabletFilterSheet } from './TabletFilterSheet';
import { TabletLetterRail } from './TabletLetterRail';
import { TabletBookRow, TabletGroupRow, TabletListHeader, TabletSeriesRow } from './TabletRows';
import {
  buildTabletRows,
  firstKeyOfTabletRow,
  stripRowIndex,
  tabletRowIndexByKey,
  type TabletRow,
} from './tabletRows';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useKeepTopItem } from '../useKeepTopItem';

type Nav = NativeStackNavigationProp<LibraryStackParamList>;
type Sheet = 'filter' | 'move' | null;
interface Ctx {
  at: { x: number; y: number };
  title?: string | undefined;
  groups: MenuItem[][];
}

/** A modal opened from a context menu waits for the menu's exit animation (iOS). */
const CHAIN_MS = 360;
const MAX_WIDTH = 1180;
const GUTTER = 32;
/** Sticky toolbar height, for the letter-jump offset. */
const TOOLBAR_H = 64;

/** Menu position for a press on a button: under it, clamped by the menu. */
const below = (e: GestureResponderEvent) => ({
  x: e.nativeEvent.pageX - 220,
  y: e.nativeEvent.pageY + 24,
});
const at = (e: GestureResponderEvent) => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });

function State({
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
    <View testID={testID} style={{ alignItems: 'center', paddingTop: 56, paddingHorizontal: 16 }}>
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderStyle: dashed ? 'dashed' : 'solid',
          borderColor: t.border,
          backgroundColor: dashed ? TRANSPARENT : t.elevated,
        }}
      >
        <Icon size={26} color={t.textMuted} />
      </View>
      <Text
        style={{
          marginTop: 18,
          textAlign: 'center',
          fontFamily: fonts.display.semibold,
          fontSize: 24,
          color: t.text,
        }}
      >
        {title}
      </Text>
      {body ? (
        <Text
          style={{
            marginTop: 8,
            maxWidth: 460,
            textAlign: 'center',
            fontFamily: fonts.sans.regular,
            fontSize: 15,
            lineHeight: 22,
            color: t.textMuted,
          }}
        >
          {body}
        </Text>
      ) : null}
      {children ? <View style={{ marginTop: 24, alignItems: 'center' }}>{children}</View> : null}
    </View>
  );
}

/** Fixed-width cells, `cols` per row (px widths from the measured pane). */
function FluidGrid({
  cols,
  width,
  cells,
  onCellLayout,
  testID,
}: {
  cols: number;
  width: number;
  cells: Array<{ key: string; node: ReactNode }>;
  onCellLayout?: ((key: string, y: number) => void) | undefined;
  testID?: string | undefined;
}) {
  const cell = Math.floor((width - GRID_GAP * (cols - 1)) / cols);
  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: GRID_GAP, rowGap: 24 }}
    >
      {cells.map((c) => (
        <View
          key={c.key}
          style={{ width: cell }}
          onLayout={onCellLayout ? (e) => onCellLayout(c.key, e.nativeEvent.layout.y) : undefined}
        >
          {c.node}
        </View>
      ))}
    </View>
  );
}

/**
 * One virtualized row of the tablet Library. Memoized on the row and `deps`
 * (everything its look depends on), so scroll-driven renders of the screen
 * leave it alone; the latest render helpers come through `ctx`.
 */
const TabletRowView = memo(function TabletRowView({
  row,
  ctx,
}: {
  row: TabletRow;
  /** Changes whenever what a row shows changes (only its identity matters here). */
  deps: object;
  ctx: { current: { render: (r: TabletRow) => ReactNode } };
}) {
  return <>{ctx.current.render(row)}</>;
});

/**
 * The tablet Library (approved "Tablet - Library"): header with live stats
 * shortcuts, an inline toolbar (type chips, filters, sort, view, cover size,
 * new group), a Groups strip, a fluid cover grid or a laned list, an A-Z rail,
 * press-point context menus, dialogs for the group names and sheets for move
 * and filters. Same data, hooks and gating as the phone Library.
 */
export default function LibraryTablet() {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const navigation = useNavigation<Nav>();
  const route = useRoute<RouteProp<LibraryStackParamList, 'LibraryHome'>>();
  const openSearch = useOpenSearch();
  const layout = useLayout();
  // Unfolded foldable tiles are 248 wide (the foldable design), tablets 244.
  const stripTileWidth = layout.splitAtFold ? 248 : 244;
  const shell = useShellInsets();
  const bottomClearance = useBottomClearance(96);
  const device = useDeviceName();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const filter = useLibraryFilter();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';

  const q = useLibrary({ sort: apiSortFor(filter.sort) });
  const groupsQ = useLibraryGroups();
  const { memberMap, bookSeriesList } = useBookSeriesMemberMap();
  const summary = useLibrarySummary();
  const downloads = useDownloads();
  const offlineSeries = useOfflineLibrarySeries();
  const onDevice = useOfflineDownloads();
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
  const deviceBySeries = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const it of onDevice.items) {
      if (it.seriesId != null && !it.broken) m.set(it.seriesId, it.readableKeys);
    }
    return m;
  }, [onDevice.items]);

  // ---- data ----------------------------------------------------------------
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
  const flat = filter.isNarrowed();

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
  const groupItems = useMemo(() => items.filter((i) => i.kind === 'group'), [items]);
  const cardItems = useMemo(() => items.filter((i) => i.kind !== 'group'), [items]);
  const itemLetter = (it: LibraryItem) =>
    letterOf(
      it.kind === 'book' ? it.book.name : it.kind === 'series' ? it.series.title : it.group.name,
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

  // ---- overlays ------------------------------------------------------------
  const [sheet, setSheet] = useState<Sheet>(place.filterOpen.current ? 'filter' : null);
  useEffect(() => {
    place.filterOpen.current = sheet === 'filter';
  }, [place, sheet]);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [moveTargets, setMoveTargets] = useState<MoveSeries[]>([]);
  const [createTarget, setCreateTarget] = useState<{ parentId: number | null } | null>(null);
  const [renameAllOpen, setRenameAllOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<GroupNode | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GroupNode | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);
  /** Opens a modal after the context menu has finished leaving. */
  const later = (fn: () => void) => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, CHAIN_MS);
  };

  // Android hardware back pops one group level. Only while Library is the
  // visible screen: the tab and the stack keep it mounted under other tabs and
  // pushed series pages, where this listener would swallow Back.
  const focused = useIsFocused();
  useEffect(() => {
    if (!inGroup || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPath(parentId);
      return true;
    });
    return () => sub.remove();
  }, [inGroup, focused, parentId]);

  // ---- navigation + actions --------------------------------------------------
  const openSeries = (s: { id: number }) =>
    navigation.navigate('SeriesOverview', { seriesId: String(s.id) });
  const openSettings = (screen: 'LibraryScan') =>
    navigation.getParent<NavigationProp<AppTabsParamList>>()?.navigate('Settings', { screen });
  const openReader = useOpenReader((params) => navigation.navigate('Reader', params), openSeries);
  const addSeries = gate(() => openSearch({ scope: 'discover' }));
  const onFilter = online
    ? () => setSheet('filter')
    : () => toast({ message: 'Unavailable offline', tone: 'info' });
  const clearAll = () => filter.clearFilters();

  const toggleMonitor = (s: SeriesSummary) => {
    const on = !s.monitored;
    monitoring.mutate(
      { series: [s], monitored: on },
      {
        onSuccess: (stored) =>
          on && monitorDidNotStick(stored)
            ? toast({ message: `Monitoring is still off for "${s.title}"`, tone: 'err' })
            : toastUndo(on ? `Monitoring "${s.title}"` : `Stopped monitoring "${s.title}"`, () =>
                // Undo starts from the new state, so re-monitoring isn't skipped
                // as "already monitored".
                monitoring.mutate({ series: [{ ...s, monitored: on }], monitored: !on }),
              ),
        onError: () => toast({ message: "Couldn't update monitoring", tone: 'err' }),
      },
    );
  };
  const removeFromDevice = (s: SeriesSummary) => {
    const keys = deviceBySeries.get(s.id);
    if (!keys) return;
    onDevice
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

  const seriesMenuOf = (s: SeriesSummary): MenuItem[][] =>
    seriesMenuGroups(
      s,
      { admin: isAdmin, onDevice: deviceBySeries.has(s.id), device },
      {
        onRead: () => openReader(s),
        onOpen: () => openSeries(s),
        onMove: gate(
          later(() => {
            setMoveTargets([moveOf(s)]);
            setSheet('move');
          }),
        ),
        onToggleMonitor: gate(() => toggleMonitor(s)),
        onDownload: () => navigation.navigate('SeriesVolumes', { seriesId: String(s.id) }),
        onRemoveFromDevice: () => removeFromDevice(s),
        onConvert: (() => {
          const ct = collectionTypeOf(s.contentType);
          return isAdmin && ct && !memberMap.has(s.id)
            ? gate(() =>
                navigation.navigate('CollectionMatch', {
                  mode: 'convert',
                  contentType: ct,
                  seriesIds: [s.id],
                }),
              )
            : undefined;
        })(),
      },
    );
  const openSeriesMenu = (s: SeriesSummary, point: { x: number; y: number }) =>
    setCtx({ at: point, title: s.title, groups: seriesMenuOf(s) });
  const groupMenuOf = (g: GroupNode): MenuItem[][] =>
    groupMenuGroups({
      onRename: gate(later(() => setRenameTarget(g))),
      onNewSubgroup: gate(later(() => setCreateTarget({ parentId: g.id }))),
      onDelete: gate(later(() => setDeleteTarget(g))),
    });
  const openGroupMenu = (g: GroupNode, point: { x: number; y: number }) => {
    if (!isAdmin) return;
    setCtx({ at: point, title: g.name, groups: groupMenuOf(g) });
  };
  const openMoreMenu = (point: { x: number; y: number }) =>
    setCtx({
      at: point,
      groups: moreMenuGroups({
        onNewGroup: gate(later(() => setCreateTarget({ parentId: cwd }))),
        onImport: gate(() => openSettings('LibraryScan')),
        onRenameAll: gate(later(() => setRenameAllOpen(true))),
      }),
    });
  const onGroupDeleted = (deletedParentId: number | null) => {
    if (path !== null && deleteTarget && descendantGroupIds(groups, deleteTarget.id).has(path)) {
      setPath(deletedParentId);
    }
  };

  // ---- measured width + letter jumps -----------------------------------------
  const [paneW, setPaneW] = useState(layout.width);
  const [scrolled, setScrolled] = useState(false);
  const listRef = useRef<FlashListRef<TabletRow>>(null);
  // `useScrollPlace` speaks `scrollTo({ y })`; the virtualized list takes an offset.
  const scrollRef = useMemo(
    () => ({
      current: {
        scrollTo: (o: { y: number; animated?: boolean }) =>
          listRef.current?.scrollToOffset({ offset: o.y, animated: o.animated ?? false }),
      },
    }),
    [],
  );
  const scrollPlace = useScrollPlace(place, scrollRef);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const s = e.nativeEvent.contentOffset.y > 120;
    setScrolled((p) => (p === s ? p : s));
    scrollPlace.onScrollEvent(e);
  };

  // ---- derived view state ----------------------------------------------------
  const loading = online && q.isLoading && !q.data;
  const empty = online && !loading && rows.length === 0 && groups.length === 0 && !flat;
  const view = filter.view;
  const offlineRows = offlineSeries.filter(
    (r) => filter.contentTypes.length === 0 || filter.contentTypes.includes(r.contentType),
  );
  const counts = online
    ? typeCounts(rows)
    : typeCounts(offlineSeries.map((r) => ({ contentType: r.contentType }) as SeriesSummary));
  const total = online ? rows.length : offlineSeries.length;
  const railOn =
    online && !loading && view === 'grid' && showsTabletRail(filter.sort, cardItems.length);
  const railLetters = filter.sort === 'title:desc' ? [...INDEX_LETTERS].reverse() : INDEX_LETTERS;
  const presentLetters = new Set(cardItems.map(itemLetter));
  const innerW = Math.min(paneW, MAX_WIDTH) - GUTTER * 2 - (railOn ? 32 : 0);
  const cols = coverColumns(innerW, filter.coverSize);
  const lanes = showsLanes(Math.min(paneW, MAX_WIDTH));
  const compact = filter.coverSize === 's';
  const showType = filter.contentTypes.length !== 1;
  // Whole minutes: relative "updated" labels refresh without re-rendering every row each time.
  const nowMinute = Math.floor(Date.now() / 60_000);
  const now = nowMinute * 60_000;

  const jumpToLetter = (l: string) => {
    const it = cardItems.find((x) => itemLetter(x) === l);
    const index = it ? rowIndexByKey.get(itemKey(it)) : undefined;
    // Rows have no measured offsets: scroll to the row, below the sticky toolbar.
    if (index !== undefined) {
      void listRef.current?.scrollToIndex({ index, animated: false, viewOffset: -TOOLBAR_H });
    }
  };
  const stats = statsParts(rows, groups.length, summary.data?.total);
  const toGroups = () => {
    clearAll();
    setPath(null);
    filter.setView('grid');
    setTimeout(() => {
      const strip = stripRowIndex(rowsRef.current);
      if (strip >= 0) {
        void listRef.current?.scrollToIndex({
          index: strip,
          animated: true,
          viewOffset: -TOOLBAR_H,
        });
      }
    }, 60);
  };

  // ---- virtualized rows ------------------------------------------------------
  const showToolbar = !empty && online;
  const nodeState = !online || loading || empty || items.length === 0;
  const tabletRows = useMemo(
    () =>
      buildTabletRows({
        toolbar: showToolbar,
        facets: facetCount > 0 && online,
        node: nodeState,
        strip: groupItems.length > 0,
        view,
        cols,
        lanes,
        cardItems,
        items,
      }),
    [showToolbar, facetCount, online, nodeState, groupItems, view, cols, lanes, cardItems, items],
  );
  const rowsRef = useRef(tabletRows);
  rowsRef.current = tabletRows;
  const rowIndexByKey = useMemo(() => tabletRowIndexByKey(tabletRows), [tabletRows]);
  const firstSeriesRow = useMemo(
    () => tabletRows.findIndex((r) => r.kind === 'grid' || r.kind === 'list'),
    [tabletRows],
  );
  // A turn, a split-view resize, a fold or a grid/list switch re-chunks the rows:
  // keep the first visible series at the top (by key, so the old layout never matters).
  const onRowsViewable = useKeepTopItem<TabletRow>({
    listRef,
    layoutKey: `${view}:${cols}:${lanes ? 1 : 0}`,
    dataKey: [
      filter.sort,
      path ?? '',
      filter.contentTypes.join(','),
      filter.read,
      filter.mon,
      filter.health,
      filter.fresh,
    ].join('|'),
    // The first series row means "at the top": the chips and groups strip are above it.
    rowFirstKey: (row) => {
      const k = firstKeyOfTabletRow(row);
      return k !== undefined && k !== null && rowIndexByKey.get(k) === firstSeriesRow ? null : k;
    },
    rowIndexOfKey: (key) => {
      const i = rowIndexByKey.get(key);
      if (i === undefined) return null;
      return i > firstSeriesRow ? i : -1;
    },
    offset: showToolbar ? TOOLBAR_H : 0,
    topKeyRef: place.topKey,
    ready: !nodeState,
    onUnplaceable: scrollPlace.restoreFraction,
  });
  // The latest render helpers, read through a ref: rows are memoized on `rowsDeps`
  // (everything their look depends on), so a scroll-driven render leaves them alone.
  const rowCtx = useRef<{ render: (r: TabletRow) => ReactNode }>({ render: () => null });
  const rowsDeps = useMemo(
    () => ({
      liveProgress,
      deviceBySeries,
      device,
      compact,
      showType,
      flat,
      isAdmin,
      online,
      groups,
      memberMap,
      view,
      cols,
      lanes,
      innerW,
      railOn,
      nowMinute,
      path,
      facetCount,
      filterRead: filter.read,
      filterMon: filter.mon,
      filterHealth: filter.health,
      filterFresh: filter.fresh,
      shownSeries,
      rows,
      contentTypes: filter.contentTypes,
      tabletRows,
    }),
    [
      liveProgress,
      deviceBySeries,
      device,
      compact,
      showType,
      flat,
      isAdmin,
      online,
      groups,
      memberMap,
      view,
      cols,
      lanes,
      innerW,
      railOn,
      nowMinute,
      path,
      facetCount,
      filter.read,
      filter.mon,
      filter.health,
      filter.fresh,
      shownSeries,
      rows,
      filter.contentTypes,
      tabletRows,
    ],
  );

  // Android: "Add series" lives on the rail's FAB at the library root.
  const addRef = useRef(addSeries);
  addRef.current = addSeries;
  const fab = useMemo(
    () => ({ icon: Plus, label: 'Add series', onPress: () => addRef.current() }),
    [],
  );
  useShellFab(focused && android && !inGroup && !loading && online && !empty ? fab : null);

  // ---- full-screen error -----------------------------------------------------
  if (online && q.isError && !q.data) {
    return <NetworkErrorScreen cachedCount={0} onRetry={() => q.refetch()} />;
  }

  const title = inGroup && currentGroup ? currentGroup.name : 'Library';
  const crumbs = currentGroup ? crumbChain(groups, currentGroup.id) : [];
  const MoreIcon = android ? MoreVertical : MoreHorizontal;
  const flatPath = (s: SeriesSummary) => (flat && s.groupId !== null ? s.groupPath : undefined);
  const openBook = (id: number) =>
    navigation.navigate('BookSeriesDetail', { bookSeriesId: String(id) });

  const activeFacets = (
    [
      ['read', READ_OPTIONS, 'Reading', filter.read, () => filter.setRead('all')],
      ['mon', MON_OPTIONS, 'Monitoring', filter.mon, () => filter.setMon('all')],
      ['fresh', FRESH_OPTIONS, 'Arrivals', filter.fresh, () => filter.setFresh('all')],
      ['health', HEALTH_OPTIONS, 'On disk', filter.health, () => filter.setHealth('all')],
    ] as const
  ).filter(([, , , v]) => v !== 'all');

  // ---- header ----------------------------------------------------------------
  const statLink = (testID: string, label: string, a11y: string, onPress: () => void) => (
    <Text testID={testID} accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress}>
      {label}
    </Text>
  );
  const statsLine = loading ? (
    <View style={{ marginTop: 8 }}>
      <Skeleton variant="line" width={240} />
    </View>
  ) : (
    <Text
      testID="library-stats"
      style={{
        marginTop: 4,
        fontFamily: fonts.mono.regular,
        fontSize: 12.5,
        color: t.textMuted,
      }}
    >
      {!online ? (
        `${offlineSeries.length} saved on ${device}`
      ) : inGroup ? (
        groupCountsLine({
          groups: groupItems.length,
          bookSeries: items.filter((i) => i.kind === 'book').length,
          series: items.filter((i) => i.kind === 'series').length,
        })
      ) : !stats ? (
        'Nothing here yet'
      ) : (
        <>
          {statLink(
            'library-stats-series',
            stats.series,
            `${stats.series}: show everything`,
            clearAll,
          )}
          {' · '}
          {statLink(
            'library-stats-monitored',
            stats.monitored,
            `${stats.monitored}: filter to monitored`,
            () => filter.setMon('monitored'),
          )}
          {' · '}
          {statLink(
            'library-stats-groups',
            stats.groups,
            `${stats.groups}: jump to groups`,
            toGroups,
          )}
          {stats.size ? ` · ${stats.size} on disk` : ''}
        </>
      )}
    </Text>
  );

  const headerActions = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 }}>
      {inGroup && isAdmin && currentGroup ? (
        <BarIconButton
          icon={MoreIcon}
          label="Group actions"
          testID="btn-group-actions"
          onPress={() => openGroupMenu(currentGroup, { x: layout.width - 280, y: 120 })}
        />
      ) : null}
      {!inGroup && online ? (
        <>
          {isAdmin ? (
            <Pressable
              testID="library-more"
              accessibilityRole="button"
              accessibilityLabel="More library actions"
              onPress={(e) => openMoreMenu(below(e))}
              style={({ pressed }) => ({
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed ? t.hover : android ? TRANSPARENT : t.glass,
                borderWidth: android ? 0 : 1,
                borderColor: t.glassBorder,
              })}
            >
              <MoreIcon size={20} color={t.text} />
            </Pressable>
          ) : null}
          {!android ? (
            <Pressable
              testID="library-add"
              accessibilityRole="button"
              accessibilityLabel="Add series"
              onPress={addSeries}
              style={({ pressed }) => ({
                height: 44,
                paddingHorizontal: 20,
                borderRadius: 22,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: t.primary,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              })}
            >
              <Plus size={18} color={t.primaryFg} />
              <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.primaryFg }}>
                Add series
              </Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  );

  // ---- body ------------------------------------------------------------------
  const seriesCell = (s: SeriesSummary): ReactNode => (
    <GridCard
      series={s}
      downloadProgress={liveProgress.get(s.id) ?? null}
      onPhone={deviceBySeries.has(s.id)}
      deviceName={device}
      groupPath={flatPath(s)}
      narrow={false}
      compact={compact}
      showType={showType}
      onRead={() => openReader(s)}
      onPress={() => openSeries(s)}
      onLongPress={(e) => openSeriesMenu(s, at(e))}
      menuItems={seriesMenuOf(s).flat()}
      delayLongPress={CTX_LONG_PRESS_MS}
    />
  );
  const offlineOpen = (id: number | null | undefined) =>
    id != null ? navigation.navigate('SeriesOverview', { seriesId: String(id) }) : undefined;

  let body: ReactNode;
  if (!online) {
    body =
      offlineSeries.length === 0 ? (
        <State
          icon={CloudOff}
          title="No downloaded series"
          body="Download volumes while you're online to read them offline."
        />
      ) : offlineRows.length === 0 ? (
        <State icon={Search} title="Nothing saved for this filter">
          <Button variant="secondary" label="Show all" onPress={() => filter.setContentTypes([])} />
        </State>
      ) : view === 'grid' ? (
        <FluidGrid
          cols={cols}
          width={innerW}
          cells={offlineRows.map((r) => ({
            key: r.readableKey,
            node: <OfflineTile row={r} onPress={() => offlineOpen(r.seriesId)} />,
          }))}
        />
      ) : (
        <View style={{ borderTopWidth: 1, borderTopColor: t.border }}>
          {offlineRows.map((r) => (
            <OfflineRow key={r.readableKey} row={r} onPress={() => offlineOpen(r.seriesId)} />
          ))}
        </View>
      );
  } else if (loading) {
    body = (
      <View testID="library-loading" accessibilityState={{ busy: true }}>
        <FluidGrid
          cols={cols}
          width={innerW}
          cells={Array.from({ length: cols * 2 }, (_, i) => ({
            key: `sk${i}`,
            node: (
              <View style={{ gap: 8 }}>
                <Skeleton
                  variant="cover"
                  width="100%"
                  style={{ aspectRatio: 2 / 3, borderRadius: 12 }}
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
      <State
        testID="library-empty"
        icon={LibraryIcon}
        title="Your library is empty"
        body="Add your first series and bookkeeprr starts watching every indexer you've connected for new volumes, issues and books."
      >
        <View style={{ flexDirection: 'row', gap: 10 }}>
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
      </State>
    );
  } else if (items.length === 0) {
    body =
      inGroup && currentGroup ? (
        <State
          testID="library-group-empty"
          icon={Folder}
          dashed
          title="This group is empty"
          {...(isAdmin
            ? { body: 'Press and hold any series in your library and choose Move to group.' }
            : {})}
        >
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button variant="secondary" label="Back" onPress={() => setPath(parentId)} />
            {isAdmin ? (
              <Button
                variant="danger"
                label="Delete group"
                onPress={gate(() => setDeleteTarget(currentGroup))}
              />
            ) : null}
          </View>
        </State>
      ) : (
        <State
          testID="library-no-matches"
          icon={Search}
          title="No series match these filters"
          body="Loosen a filter to see more of your library."
        >
          <Button
            testID="library-clear-filters"
            variant="secondary"
            label="Clear filters"
            onPress={clearAll}
          />
        </State>
      );
  } else {
    // The series rows are the virtualized list's rows (see `renderTabletRow`).
    body = null;
  }

  const bodyWrap = {
    width: '100%' as const,
    maxWidth: MAX_WIDTH,
    alignSelf: 'center' as const,
    paddingHorizontal: GUTTER,
    paddingRight: GUTTER + (railOn ? 32 : 0),
  };
  const facetsRow = (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 6,
        marginBottom: 12,
      }}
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
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}>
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
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.primary }}>
          Clear all
        </Text>
      </Pressable>
      <Text
        style={{
          marginLeft: 'auto',
          fontFamily: fonts.mono.regular,
          fontSize: 12,
          color: t.textMuted,
        }}
      >{`${shownSeries} of ${rows.length} shown`}</Text>
    </View>
  );
  const stripRow = (
    <View>
      <GroupStrip count={groupItems.length} gutter={GUTTER}>
        {groupItems.map((it) =>
          it.kind === 'group' ? (
            <GroupStripTile
              key={itemKey(it)}
              group={it.group}
              fan={fanOf(it.group)}
              subline={groupSubline(it.group)}
              width={stripTileWidth}
              delayLongPress={CTX_LONG_PRESS_MS}
              onPress={() => setPath(it.group.id)}
              onMenu={isAdmin ? (e) => openGroupMenu(it.group, at(e)) : undefined}
            />
          ) : null,
        )}
      </GroupStrip>
    </View>
  );
  const gridCell = (it: LibraryItem): ReactNode =>
    it.kind === 'book' ? (
      <BookCard
        book={it.book}
        members={it.members}
        liveProgress={liveProgress}
        narrow={false}
        compact={compact}
        showType={showType}
        onPress={() => openBook(it.book.id)}
      />
    ) : it.kind === 'series' ? (
      seriesCell(it.series)
    ) : null;
  const listRow = (it: LibraryItem): ReactNode =>
    it.kind === 'group' ? (
      <TabletGroupRow
        key={itemKey(it)}
        testID={`group-row-${it.group.id}`}
        name={it.group.name}
        subline={groupSubline(it.group)}
        lanes={lanes}
        onPress={() => setPath(it.group.id)}
        onLongPress={isAdmin ? (e) => openGroupMenu(it.group, at(e)) : undefined}
        menuItems={isAdmin ? groupMenuOf(it.group).flat() : undefined}
      />
    ) : it.kind === 'book' ? (
      <TabletBookRow
        key={itemKey(it)}
        book={it.book}
        members={it.members}
        lanes={lanes}
        now={now}
        liveProgress={liveProgress}
        groupPath={flat && it.members[0]?.groupId != null ? it.members[0].groupPath : null}
        onPress={() => openBook(it.book.id)}
      />
    ) : (
      <TabletSeriesRow
        key={itemKey(it)}
        series={it.series}
        lanes={lanes}
        now={now}
        deviceName={device}
        downloadProgress={liveProgress.get(it.series.id) ?? null}
        onDevice={deviceBySeries.has(it.series.id)}
        groupPath={it.series.groupId !== null ? it.series.groupPath : null}
        onPress={() => openSeries(it.series)}
        onLongPress={(e) => openSeriesMenu(it.series, at(e))}
        menuItems={seriesMenuOf(it.series).flat()}
      />
    );
  const renderTabletRow = (r: TabletRow): ReactNode => {
    switch (r.kind) {
      case 'toolbar':
        return null;
      case 'facets':
        return <View style={{ ...bodyWrap, paddingTop: r.lead ? 8 : 0 }}>{facetsRow}</View>;
      case 'strip':
        return (
          <View style={{ ...bodyWrap, paddingTop: r.lead ? 8 : 0, marginBottom: 20 }}>
            {stripRow}
          </View>
        );
      case 'node':
        return <View style={{ ...bodyWrap, paddingTop: r.lead ? 8 : 0 }}>{body}</View>;
      case 'listHeader':
        return (
          <View style={{ ...bodyWrap, paddingTop: r.lead ? 8 : 0 }}>
            <TabletListHeader />
          </View>
        );
      case 'grid':
        return (
          <View style={{ ...bodyWrap, paddingTop: r.lead ? 8 : 0, marginBottom: 24 }}>
            <FluidGrid
              testID="library-grid"
              cols={cols}
              width={innerW}
              cells={r.items.map((it) => ({ key: itemKey(it), node: gridCell(it) }))}
            />
          </View>
        );
      case 'list':
        return <View style={{ ...bodyWrap, paddingTop: r.lead ? 8 : 0 }}>{listRow(r.item)}</View>;
    }
  };
  rowCtx.current = { render: renderTabletRow };

  const headerRight = android ? shell.trailing : 0;

  return (
    <View testID={`screen-library-${view}`} style={{ flex: 1, backgroundColor: t.bg }}>
      <FlashList
        ref={listRef}
        testID="library-scroll"
        data={tabletRows}
        extraData={rowsDeps}
        keyExtractor={(r: TabletRow) => r.key}
        getItemType={(r: TabletRow) => r.kind}
        stickyHeaderIndices={showToolbar ? [0] : undefined}
        onViewableItemsChanged={onRowsViewable}
        renderItem={({ item: r }: { item: TabletRow }) =>
          r.kind === 'toolbar' ? (
            <TabletToolbar
              gutter={Math.max(GUTTER, (paneW - MAX_WIDTH) / 2 + GUTTER)}
              counts={counts}
              total={total}
              inGroupCount={inGroup ? shownSeries : null}
              contentTypes={filter.contentTypes}
              onContentTypes={filter.setContentTypes}
              facetCount={facetCount}
              sort={filter.sort}
              view={filter.view}
              coverSize={filter.coverSize}
              scrolled={scrolled}
              onFilter={onFilter}
              onSort={(e) =>
                setCtx({
                  at: below(e),
                  title: 'Sort by',
                  groups: sortMenuGroups(filter.sort, filter.setSort),
                })
              }
              onView={filter.setView}
              onCoverSize={filter.setCoverSize}
              onNewGroup={
                isAdmin && !flat ? gate(() => setCreateTarget({ parentId: cwd })) : undefined
              }
            />
          ) : r.kind === 'grid' || r.kind === 'list' ? (
            <TabletRowView row={r} deps={rowsDeps} ctx={rowCtx} />
          ) : (
            // Chrome rows (facets, groups strip, list header, offline/empty states)
            // are few and read a lot of screen state: never memoized.
            <>{renderTabletRow(r)}</>
          )
        }
        onScroll={onScroll}
        scrollEventThrottle={16}
        onContentSizeChange={scrollPlace.onContentSizeChange}
        onLayout={(e: LayoutChangeEvent) => {
          setPaneW(e.nativeEvent.layout.width);
          scrollPlace.onViewLayout(e);
        }}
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
        contentContainerStyle={{ paddingBottom: bottomClearance }}
        ListHeaderComponent={
          <>
            <View
              style={{
                width: '100%',
                maxWidth: MAX_WIDTH,
                alignSelf: 'center',
                paddingHorizontal: GUTTER,
                paddingTop: android ? 16 : 24,
              }}
            >
              {android && !inGroup && online ? (
                <View style={{ marginBottom: 20, paddingRight: headerRight }}>
                  <DockedSearch onFindInDiscover={() => openSearch({ scope: 'discover' })} />
                </View>
              ) : null}
              <View
                testID="library-header"
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 12,
                  paddingRight: headerRight,
                }}
              >
                {inGroup ? (
                  <View style={{ marginTop: 4 }}>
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
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  {inGroup ? (
                    <ScrollView
                      testID="group-crumbs"
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      accessibilityLabel="Breadcrumb"
                      contentContainerStyle={{ alignItems: 'center', gap: 4 }}
                    >
                      <Pressable testID="group-crumb-root" onPress={() => setPath(null)}>
                        <Text
                          style={{
                            fontFamily: fonts.sans.regular,
                            fontSize: 13,
                            color: t.textMuted,
                          }}
                        >
                          Library
                        </Text>
                      </Pressable>
                      {crumbs.slice(0, -1).map((c) => (
                        <View
                          key={c.id}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <ChevronRight size={12} color={t.textMuted} />
                          <Pressable testID={`group-crumb-${c.id}`} onPress={() => setPath(c.id)}>
                            <Text
                              style={{
                                fontFamily: fonts.sans.regular,
                                fontSize: 13,
                                color: t.textMuted,
                              }}
                            >
                              {c.name}
                            </Text>
                          </Pressable>
                        </View>
                      ))}
                    </ScrollView>
                  ) : null}
                  <Text
                    accessibilityRole="header"
                    numberOfLines={1}
                    style={{
                      fontFamily: android ? fonts.display.medium : fonts.display.semibold,
                      fontSize: 38,
                      lineHeight: 44,
                      letterSpacing: -0.76,
                      color: t.text,
                    }}
                  >
                    {title}
                  </Text>
                  {statsLine}
                </View>
                {headerActions}
              </View>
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
          </>
        }
        ListFooterComponent={
          <View style={{ ...bodyWrap, paddingTop: 0 }}>
            {online && !loading && items.length > 0 ? (
              <Text
                style={{
                  marginTop: 32,
                  textAlign: 'center',
                  fontFamily: fonts.sans.regular,
                  fontSize: 12.5,
                  color: t.textMuted,
                }}
              >
                Press and hold a title for more actions
              </Text>
            ) : null}
          </View>
        }
      />

      {railOn ? (
        <TabletLetterRail
          letters={railLetters}
          present={presentLetters}
          onJump={jumpToLetter}
          top={TOOLBAR_H + 96}
          bottom={48}
        />
      ) : null}

      <ContextMenu
        at={ctx?.at ?? null}
        title={ctx?.title}
        groups={ctx?.groups ?? []}
        onClose={() => setCtx(null)}
      />
      <TabletFilterSheet
        open={sheet === 'filter'}
        onClose={() => setSheet(null)}
        pool={pool}
        shown={shownSeries}
      />
      {moveTargets.length > 0 ? (
        <MoveToGroupSheet
          series={moveTargets}
          visible={sheet === 'move'}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {renameAllOpen ? <RenameAllSheet open onClose={() => setRenameAllOpen(false)} /> : null}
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
    </View>
  );
}
