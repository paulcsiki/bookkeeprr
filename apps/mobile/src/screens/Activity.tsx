// Activity.
// Phones push it from the Home header's Activity button; tablets and unfolded
// screens render TabletActivity (spec: 2026-11-23-tablet-reader-activity-design.md).

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BackHandler,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CloudOff,
  Compass,
  History as HistoryIcon,
  ListChecks,
  MoreHorizontal,
  MoreVertical,
  Pause,
  Plus,
  RefreshCw,
  Repeat2,
  Server,
  Trash2,
  Unplug,
  X,
} from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { AppTabsParamList, RootStackParamList } from '@/navigation/types';
import {
  ActionList,
  BarIconButton,
  Button,
  Chip,
  DropMenu,
  EmptyState,
  PushBar,
  SCREEN_GUTTER,
  Segmented,
  SelectionBar,
  Sheet,
  SheetHeader,
  Skeleton,
  SwipeRow,
  TAB_BAR_CLEARANCE,
  useBottomClearance,
  useKitPlatform,
  useTabBarInset,
  type MenuItem,
  type SegmentedOption,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { mixSolid } from '@/theme/color';
import {
  useClearHistory,
  useDeferredRemove,
  useDownloads,
  useJobs,
  useMe,
  usePauseAll,
  usePauseDownload,
  usePendingRemovals,
  useRetryDownload,
  useRetryRows,
  useRunImport,
} from '@/api/hooks';
import type { Download } from '@/api/schemas';
import { useLayout } from '@/responsive/useLayout';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { openSeriesInLibrary } from '@/navigation/openSeriesInLibrary';
import { TabletActivity } from '@/features/activity/TabletActivity';
import { useActivitySeriesFilter } from '@/features/activity/useSeriesFilter';
import { resetActivityPlace, useActivityPlaceField } from '@/features/activity/activityPlace';
import { useBannerDismissal } from '@/features/activity/useBannerDismissal';
import { toast } from '@/state/toastStore';
import { BlockedItem, HistoryItem, IconTile, QueueCard, TaskItem } from '@/features/activity/rows';
import { QueueSummaryCard } from '@/features/activity/QueueSummaryCard';
import { ConfirmSheet, DownloadDetailSheet, RemoveSheet } from '@/features/activity/sheets';
import { downloadTitle, formatSpeed } from '@/features/activity/activityMeta';
import {
  FAILURE_COPY,
  activeTasks,
  bucketize,
  canRemoveQueued,
  clientName,
  failureGroups,
  historyDays,
  isSuwayomi,
  queueState,
  queueSummary,
  type ActivityView,
} from '@/features/activity/model';

/** iOS cannot present a modal while another is still being dismissed (the new
 * one silently never appears), so a sheet opened from another sheet waits for
 * the first one's close animation plus the UIKit dismissal. */
const CHAIN_MS = 520;
const afterSheet = (fn: () => void) => setTimeout(fn, CHAIN_MS);

export default function Activity() {
  const layout = useLayout();
  // The place survives the phone / tablet swap below; leaving the screen drops it.
  useEffect(() => {
    resetActivityPlace();
    return resetActivityPlace;
  }, []);
  if (layout.isTablet) return <TabletActivity />;
  return <PhoneActivity />;
}

function PhoneActivity() {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const nav = useNavigation<NavigationProp<AppTabsParamList>>();
  const tabNav = nav.getParent?.() as NavigationProp<AppTabsParamList> | undefined;
  const pushed = typeof nav.canGoBack === 'function' && nav.canGoBack();
  const online = useIsOnline();
  const { gate } = useOnlineGate();

  // Series filter from the series page's link (cleared on blur).
  const filter = useActivitySeriesFilter();
  const { seriesId, clearFilter } = filter;

  const q = useDownloads(seriesId);
  const me = useMe();
  const admin = me.data?.role === 'admin';
  const jobsQ = useJobs(admin);
  const hidden = usePendingRemovals((s) => s.ids);

  const pause = usePauseDownload();
  const pauseAll = usePauseAll();
  const clearHistory = useClearHistory();
  const runImport = useRunImport();
  const retry = useRetryDownload();
  // One in-flight flag for the whole batch: a double tap can't send it twice.
  const { retryRows, pending: retryAllPending } = useRetryRows(seriesId);
  const deferredRemove = useDeferredRemove();

  // The place (view, open detail, dialogs) lives in a store: a fold swaps this
  // screen for TabletActivity and back without losing it.
  const [view, setView] = useActivityPlaceField('view');
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [selId, setSelId] = useActivityPlaceField('selId');
  const [detailOpen, setDetailOpen] = useActivityPlaceField('detailOpen');
  const [removeRows, setRemoveRows] = useActivityPlaceField('removeRows');
  const [deleteFiles, setDeleteFiles] = useActivityPlaceField('deleteFiles');
  const [confirm, setConfirm] = useActivityPlaceField('confirm');
  const [menuOpen, setMenuOpen] = useState(false);
  const [closedGroups, setClosedGroups] = useState<ReadonlySet<string>>(new Set());
  const [scrolled, setScrolled] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // One clock per poll keeps rows stable between refetches.
  const now = q.dataUpdatedAt || Date.now();
  const rows = useMemo(() => q.data?.downloads ?? [], [q.data]);
  const detail = useMemo(
    () => (detailOpen ? (rows.find((d) => d.id === selId) ?? null) : null),
    [detailOpen, rows, selId],
  );
  const setDetail = (d: Download | null) => {
    if (d) setSelId(d.id);
    setDetailOpen(d !== null);
  };
  const b = useMemo(() => bucketize(rows, now, hidden), [rows, now, hidden]);
  const jobs = useMemo(() => jobsQ.data ?? [], [jobsQ.data]);
  const summary = queueSummary(b.queue, now);
  // One torrent client is active at a time (qBittorrent or rTorrent).
  const torrent = q.data?.clients?.torrent;
  const torrentDown = torrent?.state === 'unreachable';
  const torrentError = torrent?.error ?? null;
  const torrentName = clientName(
    torrent?.client ?? b.queue.find((d) => d.client && !isSuwayomi(d))?.client,
  );
  const loading = q.isLoading && !q.data;
  const seriesTitle = filter.seriesTitle ?? rows[0]?.series?.title ?? 'This series';
  const selecting = android && selected.size > 0;
  const [bannerGone, dismissBanner] = useBannerDismissal(b.blocked.length);

  // Members cannot list jobs; never leave them on the Tasks view.
  useEffect(() => {
    if (!admin && view === 'tasks') setView('queue');
  }, [admin, view]);

  // A different series filter shows different rows: drop the selection so a
  // bulk action can't hit rows that are no longer on screen.
  useEffect(() => {
    setSelected((prev) => (prev.size === 0 ? prev : new Set()));
  }, [seriesId]);

  useEffect(() => {
    if (!selecting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelected(new Set());
      return true;
    });
    return () => sub.remove();
  }, [selecting]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([q.refetch(), admin ? jobsQ.refetch() : null]).finally(() =>
      setRefreshing(false),
    );
  }, [q, jobsQ, admin]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const s = e.nativeEvent.contentOffset.y > (android ? 4 : 40);
    setScrolled((p) => (p === s ? p : s));
  };

  // ---- actions ---------------------------------------------------------------
  const changeView = (v: ActivityView) => {
    setSelected(new Set());
    setView(v);
  };
  const toggleSelected = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const askRemove = (list: Download[]) => {
    setDeleteFiles(true);
    setRemoveRows(list);
  };
  // A download that is waiting for or running its import can't be removed
  // (that would delete the finished files mid-import), so selection mode
  // skips it, the same guard as swipe and the detail sheet.
  const IMPORT_GUARD =
    "Downloads that are ready to import or importing can't be removed until the import finishes";
  const toggleQueued = (d: Download) => {
    if (!canRemoveQueued(queueState(d, now)) && !selected.has(d.id)) {
      toast({ message: IMPORT_GUARD, tone: 'info' });
      return;
    }
    toggleSelected(d.id);
  };
  // Rows can move into "Ready to import" after they were selected: drop them
  // here too, and say why.
  const askRemoveSelected = (list: Download[]) => {
    const removable = list.filter(
      (d) => b.blocked.some((x) => x.id === d.id) || canRemoveQueued(queueState(d, now)),
    );
    if (removable.length < list.length) toast({ message: IMPORT_GUARD, tone: 'info' });
    if (removable.length > 0) askRemove(removable);
  };
  const removeLabel = (list: Download[]) =>
    list.length === 1 ? downloadTitle(list[0]!) : `${list.length} downloads`;
  const confirmRemove = gate(() => {
    if (!removeRows) return;
    deferredRemove(removeRows, { deleteFiles, label: removeLabel(removeRows) });
    setRemoveRows(null);
    setSelected(new Set());
  });
  const togglePause = gate((d: Download) =>
    pause.mutate({ download: d, pause: queueState(d, now) !== 'paused', title: downloadTitle(d) }),
  );
  const importNow = gate((d: Download) => runImport.mutate({ title: downloadTitle(d) }));
  const openSeries = (d: Download) => {
    setDetail(null);
    if (d.series && tabNav) openSeriesInLibrary(tabNav, d.series.id);
  };
  const openDiscover = () => (tabNav ?? nav).navigate('Discover', { screen: 'DiscoverHome' });
  const addSeries = gate(() =>
    tabNav
      ?.getParent<NavigationProp<RootStackParamList>>()
      ?.navigate('Search', { scope: 'discover' }),
  );
  // The download client settings page (the torrent client screen on this base).
  const clientSettings = () => (tabNav ?? nav).navigate('Settings', { screen: 'QBittorrent' });

  const menuItems: MenuItem[] = !admin
    ? []
    : view === 'queue' && b.queue.length > 0
      ? [
          {
            icon: Pause,
            label: 'Pause all',
            id: 'pause-all',
            // Filtered to one series: pause the visible rows one by one (the
            // server's pause-all would pause every torrent).
            onPress: gate(() =>
              seriesId
                ? b.queue
                    .filter((d) => {
                      const st = queueState(d, now);
                      return !isSuwayomi(d) && st !== 'paused' && st !== 'importing';
                    })
                    .forEach((d) =>
                      pause.mutate({ download: d, pause: true, title: downloadTitle(d) }),
                    )
                : pauseAll.mutate({ hasSuwayomi: b.queue.some(isSuwayomi) }),
            ),
          },
        ]
      : view === 'blocked' && b.blocked.length > 0
        ? [
            {
              icon: Trash2,
              label: 'Clear all blocked',
              id: 'clear-blocked',
              danger: true,
              onPress: () => setConfirm('blocked'),
            },
          ]
        : // Clear history has no per-series API, so it is hidden while filtered.
          view === 'history' && b.history.length > 0 && !seriesId
          ? [
              {
                icon: Trash2,
                label: 'Clear history',
                id: 'clear-history',
                danger: true,
                onPress: () => setConfirm('history'),
              },
            ]
          : [];
  const runMenu = (it: MenuItem) => () => {
    setMenuOpen(false);
    // The iOS More menu is a sheet; confirms it opens must wait for it to close.
    if (android) it.onPress();
    else afterSheet(it.onPress);
  };

  // ---- header ------------------------------------------------------------------
  const tabs: SegmentedOption<ActivityView>[] = [
    {
      value: 'queue',
      label: `Queue${b.queue.length ? ` ${b.queue.length}` : ''}`,
      testID: 'tab-downloading',
    },
    {
      value: 'blocked',
      label: `Blocked${b.blocked.length ? ` ${b.blocked.length}` : ''}`,
      testID: 'tab-blocked',
      tone: b.blocked.length > 0 ? 'err' : undefined,
    },
    { value: 'history', label: 'History', testID: 'tab-history' },
    ...(admin
      ? [
          {
            value: 'tasks' as const,
            label: `Tasks${activeTasks(jobs) ? ` ${activeTasks(jobs)}` : ''}`,
            testID: 'tab-tasks',
          },
        ]
      : []),
  ];

  const summaryLine = loading ? (
    <Skeleton width={240} height={12} style={{ marginTop: 8 }} />
  ) : b.queue.length === 0 && b.blocked.length === 0 ? (
    <Text
      testID="activity-summary"
      style={{ marginTop: 4, fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}
    >
      All quiet. Nothing downloading and nothing failed.
    </Text>
  ) : (
    <Text
      testID="activity-summary"
      style={{ marginTop: 4, fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
    >
      {`${summary.downloading} downloading · ${formatSpeed(summary.speed)} · ${summary.importing} importing`}
      {b.blocked.length > 0 ? (
        <Text style={{ color: t.err }}>{` · ${b.blocked.length} blocked`}</Text>
      ) : null}
    </Text>
  );

  const shell = useTabBarInset();
  const clearance = useBottomClearance(TAB_BAR_CLEARANCE);
  const bottom = shell ? (shell.overlay > 0 ? clearance : 32) : 32 + insets.bottom;

  // ---- body --------------------------------------------------------------------
  const empty = (icon: typeof CheckCircle2, title: string, body: string, cta?: ReactNode) => (
    <View style={{ alignItems: 'center', paddingHorizontal: 24, paddingTop: 48 }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.elevated,
        }}
      >
        {(() => {
          const I = icon;
          return <I size={24} color={t.textMuted} />;
        })()}
      </View>
      <Text style={{ marginTop: 16, fontFamily: fonts.sans.semibold, fontSize: 17, color: t.text }}>
        {title}
      </Text>
      <Text
        style={{
          marginTop: 6,
          textAlign: 'center',
          fontFamily: fonts.sans.regular,
          fontSize: 14,
          lineHeight: 21,
          color: t.textMuted,
        }}
      >
        {body}
      </Text>
      {cta}
    </View>
  );

  const queueBody =
    b.queue.length === 0 && seriesId ? (
      empty(
        CheckCircle2,
        'No downloads for this series',
        'Nothing has been grabbed for this series yet.',
      )
    ) : b.queue.length === 0 ? (
      empty(
        CheckCircle2,
        'No active downloads',
        'New volumes are grabbed automatically for monitored series. Add a series or grab something by hand from its page.',
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 20, alignSelf: 'stretch' }}>
          <Button
            label="Discover"
            icon={Compass}
            variant="secondary"
            testID="activity-idle-discover"
            onPress={openDiscover}
            style={{ flex: 1 }}
          />
          {admin ? (
            <Button
              label="Add series"
              icon={Plus}
              testID="activity-idle-add"
              onPress={addSeries}
              style={{ flex: 1 }}
            />
          ) : null}
        </View>,
      )
    ) : (
      <>
        <QueueSummaryCard
          rows={b.queue}
          now={now}
          tick={q.dataUpdatedAt}
          torrentClient={torrentName}
          torrentDown={torrentDown}
          showSuwayomi={b.queue.some(isSuwayomi)}
        />
        <View style={{ gap: 10 }}>
          {b.queue.map((d) => {
            const card = (
              <QueueCard
                d={d}
                now={now}
                admin={admin}
                selected={selecting ? selected.has(d.id) : undefined}
                onOpen={() => (selecting ? toggleQueued(d) : setDetail(d))}
                onLongPress={
                  android && admin && canRemoveQueued(queueState(d, now))
                    ? () => toggleSelected(d.id)
                    : undefined
                }
                onTogglePause={() => togglePause(d)}
                onImport={() => importNow(d)}
              />
            );
            return !android && admin ? (
              <View key={d.id} style={{ borderRadius: 16, overflow: 'hidden' }}>
                <SwipeRow
                  testID={`swipe-row-${d.id}`}
                  collapse={false}
                  disabled={!canRemoveQueued(queueState(d, now))}
                  label="Remove"
                  onRemove={() => askRemove([d])}
                >
                  {card}
                </SwipeRow>
              </View>
            ) : (
              <View key={d.id}>{card}</View>
            );
          })}
        </View>
      </>
    );

  const retryBusy = (d: Download) => retry.isPending && retry.variables?.qbtHash === d.qbtHash;
  const blockedBody =
    b.blocked.length === 0 ? (
      empty(
        CheckCircle2,
        'No failed downloads',
        'When a download stalls or a file fails the check, it shows up here with what went wrong and what to do.',
      )
    ) : (
      <>
        {!bannerGone ? (
          <View
            testID="failure-banner"
            accessibilityRole="alert"
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 12,
              padding: 14,
              marginBottom: 12,
              borderRadius: 16,
              backgroundColor: t.err,
            }}
          >
            <AlertTriangle size={18} color={t.statusFg} style={{ marginTop: 1 }} />
            <Text
              style={{
                flex: 1,
                fontFamily: fonts.sans.regular,
                fontSize: 13.5,
                lineHeight: 19,
                color: t.statusFg,
              }}
            >
              <Text style={{ fontFamily: fonts.sans.semibold }}>
                {`${b.blocked.length} ${b.blocked.length === 1 ? 'download needs' : 'downloads need'} attention.`}
              </Text>
              {admin ? ' Search again to find a release.' : ''}
            </Text>
            <Pressable
              testID="failure-banner-dismiss"
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              onPress={dismissBanner}
              hitSlop={8}
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: mixSolid(t.statusFg, t.err, 0.15),
              }}
            >
              <X size={16} color={t.statusFg} />
            </Pressable>
          </View>
        ) : null}
        {admin ? (
          <Button
            label={`Search again for all ${b.blocked.length}`}
            icon={Repeat2}
            testID="btn-retry-all-failed"
            loading={retryAllPending}
            disabled={!online}
            onPress={() => retryRows(b.blocked)}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <View style={{ gap: 12 }}>
          {failureGroups(b.blocked).map(({ kind, rows: list }) => {
            const c = FAILURE_COPY[kind];
            const closed = closedGroups.has(kind);
            return (
              <View
                key={kind}
                testID={`failure-group-${kind}`}
                style={{
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: t.border,
                  backgroundColor: t.surface,
                  overflow: 'hidden',
                }}
              >
                <Pressable
                  testID={`failure-group-toggle-${kind}`}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: !closed }}
                  onPress={() =>
                    setClosedGroups((prev) => {
                      const next = new Set(prev);
                      if (next.has(kind)) next.delete(kind);
                      else next.add(kind);
                      return next;
                    })
                  }
                  style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14 }}
                >
                  <IconTile
                    icon={AlertTriangle}
                    bg={c.tone === 'err' ? t.err : t.warn}
                    fg={c.tone === 'err' ? t.statusFg : t.warnOn}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text
                        testID="failure-group-label"
                        style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
                      >
                        {c.label}
                      </Text>
                      <Text
                        testID="failure-group-count"
                        style={{
                          paddingHorizontal: 6,
                          borderRadius: 999,
                          overflow: 'hidden',
                          backgroundColor: t.elevated2,
                          fontFamily: fonts.mono.regular,
                          fontSize: 11,
                          color: t.text,
                        }}
                      >
                        {list.length}
                      </Text>
                    </View>
                    <Text
                      style={{
                        marginTop: 2,
                        fontFamily: fonts.sans.regular,
                        fontSize: 13,
                        lineHeight: 17,
                        color: t.textMuted,
                      }}
                    >
                      {admin ? `${c.why} ${c.fix}` : c.why}
                    </Text>
                  </View>
                  <ChevronDown
                    size={16}
                    color={t.textMuted}
                    style={{ marginTop: 4, transform: [{ rotate: closed ? '-90deg' : '0deg' }] }}
                  />
                </Pressable>
                {!closed ? (
                  <>
                    {admin ? (
                      <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
                        <Pressable
                          testID={`failure-group-retry-${kind}`}
                          accessibilityRole="button"
                          disabled={retryAllPending}
                          onPress={() => retryRows(list, kind)}
                          style={{
                            alignSelf: 'flex-start',
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            height: 36,
                            paddingHorizontal: 12,
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor: t.border,
                            backgroundColor: t.elevated,
                            opacity: retryAllPending ? 0.6 : 1,
                          }}
                        >
                          <Repeat2 size={16} color={t.text} />
                          <Text
                            style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}
                          >
                            {`Search again for ${list.length === 1 ? 'this one' : `these ${list.length}`}`}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                    <View style={{ borderTopWidth: 1, borderTopColor: t.border }}>
                      {list.map((d, i) => (
                        <BlockedItem
                          key={d.id}
                          d={d}
                          now={now}
                          admin={admin}
                          first={i === 0}
                          busy={retryBusy(d)}
                          selected={selecting ? selected.has(d.id) : undefined}
                          onRetry={() => retry.mutate(d)}
                          onRemove={() => askRemove([d])}
                          onLongPress={android && admin ? () => toggleSelected(d.id) : undefined}
                          onPress={selecting ? () => toggleSelected(d.id) : undefined}
                        />
                      ))}
                    </View>
                  </>
                ) : null}
              </View>
            );
          })}
        </View>
      </>
    );

  const historyBody =
    b.history.length === 0
      ? empty(
          HistoryIcon,
          'No history yet',
          'Every import is listed here with the release it came from.',
        )
      : historyDays(b.history, now).map(({ day, rows: list }) => (
          <View key={day} style={{ marginBottom: 8 }}>
            <Text style={[text.eyebrow, { color: t.textMuted, paddingVertical: 8 }]}>{day}</Text>
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.surface,
                overflow: 'hidden',
              }}
            >
              {list.map((d, i) => (
                <HistoryItem key={d.id} d={d} first={i === 0} />
              ))}
            </View>
          </View>
        ));

  const tasksBody =
    jobsQ.isLoading && !jobsQ.data ? (
      skeletons()
    ) : jobsQ.isError && !jobsQ.data ? (
      <EmptyState
        variant="err"
        icon={AlertTriangle}
        title="Couldn't load tasks"
        body="The server didn't return the task list."
        actionLabel="Try again"
        onAction={() => void jobsQ.refetch()}
        layout="screen"
        testID="activity-tasks-error"
      />
    ) : jobs.length === 0 ? (
      empty(
        ListChecks,
        'No recent tasks',
        'Renames, scans, metadata refreshes and searches show up here while they run.',
      )
    ) : (
      <View style={{ gap: 10 }}>
        {jobs.map((j) => (
          <TaskItem key={j.id} job={j} now={now} />
        ))}
      </View>
    );

  function skeletons() {
    return (
      <View style={{ gap: 12 }} accessibilityState={{ busy: true }} testID="activity-loading">
        {[0, 1, 2, 3].map((i) => (
          <View
            key={i}
            style={{
              flexDirection: 'row',
              gap: 12,
              padding: 12,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.surface,
            }}
          >
            <Skeleton width={48} height={72} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width="66%" height={16} />
              <Skeleton width="33%" height={12} />
              <Skeleton width="100%" height={6} />
            </View>
          </View>
        ))}
      </View>
    );
  }

  let body: ReactNode;
  if (!online && !q.data) {
    body = (
      <EmptyState
        icon={CloudOff}
        title="You're offline"
        body="Reconnect to see the download queue."
        layout="screen"
        testID="activity-offline-empty"
      />
    );
  } else if (view === 'tasks') {
    body = tasksBody;
  } else if (loading) {
    body = skeletons();
  } else if (q.isError && !q.data) {
    body = (
      <EmptyState
        variant="err"
        icon={AlertTriangle}
        title="Couldn't load activity"
        body="The server didn't answer. Pull to refresh or try again."
        actionLabel="Try again"
        onAction={() => void q.refetch()}
        layout="screen"
        testID="activity-error"
      />
    );
  } else {
    body = view === 'queue' ? queueBody : view === 'blocked' ? blockedBody : historyBody;
  }

  const more =
    menuItems.length > 0 ? (
      <BarIconButton
        icon={android ? MoreVertical : MoreHorizontal}
        label="More actions"
        testID="activity-more"
        onPress={() => setMenuOpen(true)}
      />
    ) : undefined;

  const selectedRows = [...b.queue, ...b.blocked].filter((d) => selected.has(d.id));

  return (
    <View testID="screen-activity" style={{ flex: 1, backgroundColor: t.bg }}>
      {selecting ? (
        <SelectionBar
          count={selected.size}
          onClose={() => setSelected(new Set())}
          actions={
            <>
              {view === 'blocked' ? (
                <BarIconButton
                  icon={Repeat2}
                  label="Search again"
                  testID="selection-retry"
                  onPress={gate(() => {
                    for (const d of selectedRows) retry.mutate(d);
                    setSelected(new Set());
                  })}
                />
              ) : null}
              <BarIconButton
                icon={Trash2}
                label="Remove"
                testID="selection-remove"
                onPress={() => askRemoveSelected(selectedRows)}
              />
            </>
          }
        />
      ) : pushed ? (
        <PushBar
          backLabel="Home"
          onBack={() => nav.goBack()}
          title="Activity"
          scrolled={scrolled}
          actions={more}
        />
      ) : (
        <View style={{ height: insets.top }} />
      )}
      <ScrollView
        testID="activity-scroll"
        stickyHeaderIndices={[1]}
        onScroll={onScroll}
        scrollEventThrottle={32}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={t.primary}
            colors={[t.primary]}
            progressBackgroundColor={t.elevated}
          />
        }
        contentContainerStyle={{ paddingBottom: bottom }}
      >
        <View style={{ paddingHorizontal: SCREEN_GUTTER, paddingTop: 4 }}>
          {android && pushed ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text
                accessibilityRole="header"
                style={[text.largeTitle, { color: t.text, flex: 1 }]}
              >
                Activity
              </Text>
              {!pushed ? more : null}
            </View>
          )}
          {summaryLine}
        </View>
        <View
          style={{
            marginTop: 12,
            paddingHorizontal: SCREEN_GUTTER,
            paddingVertical: 10,
            backgroundColor: t.bg,
          }}
        >
          <Segmented
            value={view}
            onChange={changeView}
            options={tabs}
            label="Activity sections"
            dense
            testID="activity-views"
          />
        </View>
        <View style={{ paddingHorizontal: SCREEN_GUTTER, paddingTop: 8 }}>
          {seriesId ? (
            <View style={{ flexDirection: 'row', marginBottom: 12 }}>
              <Chip
                active
                onPress={clearFilter}
                testID="activity-series-chip"
                accessibilityLabel={`${seriesTitle}, clear series filter`}
              >
                {`${seriesTitle} ×`}
              </Chip>
            </View>
          ) : null}
          {!online ? (
            <View
              testID="activity-offline-banner"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 14,
                marginBottom: 12,
                borderRadius: 16,
                backgroundColor: t.warn,
              }}
            >
              <CloudOff size={18} color={t.warnOn} />
              <Text
                style={{
                  flex: 1,
                  fontFamily: fonts.sans.regular,
                  fontSize: 13.5,
                  lineHeight: 19,
                  color: t.warnOn,
                }}
              >
                <Text style={{ fontFamily: fonts.sans.semibold }}>{"You're offline."}</Text>
                {' Showing the last update. Actions are paused until you reconnect.'}
              </Text>
            </View>
          ) : null}
          {torrentDown && online && view !== 'tasks' ? (
            <View
              testID="activity-client-down"
              style={{
                padding: 14,
                marginBottom: 12,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.surface,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <IconTile icon={Unplug} bg={t.err} fg={t.statusFg} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
                    {`Can't reach ${torrentName}`}
                  </Text>
                  <Text
                    style={{
                      marginTop: 2,
                      fontFamily: fonts.mono.regular,
                      fontSize: 11.5,
                      color: t.textMuted,
                    }}
                  >
                    {`${torrentError ? `${torrentError} · ` : ''}progress below may be out of date`}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, paddingLeft: 48 }}>
                <Button
                  label="Retry"
                  icon={RefreshCw}
                  size="sm"
                  testID="activity-client-retry"
                  onPress={() => void q.refetch()}
                />
                {admin ? (
                  <Button
                    label="Client settings"
                    icon={Server}
                    size="sm"
                    variant="ghost"
                    testID="activity-client-settings"
                    onPress={clientSettings}
                  />
                ) : null}
              </View>
            </View>
          ) : null}
          {body}
        </View>
      </ScrollView>

      <DropMenu
        open={menuOpen && android}
        onClose={() => setMenuOpen(false)}
        groups={[menuItems.map((it) => ({ ...it, onPress: runMenu(it) }))]}
        top={insets.top + 56}
      />
      <Sheet
        open={menuOpen && !android}
        onClose={() => setMenuOpen(false)}
        label="Activity actions"
        testID="activity-menu-sheet"
      >
        <SheetHeader title="Activity" onClose={() => setMenuOpen(false)} />
        <View style={{ paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 12) + 4 }}>
          <ActionList
            items={menuItems.map((it) => ({ ...it, onPress: runMenu(it) }))}
            testID="activity-menu"
          />
        </View>
      </Sheet>

      <DownloadDetailSheet
        d={detail}
        now={now}
        admin={admin}
        onClose={() => setDetail(null)}
        onTogglePause={(d) => {
          setDetail(null);
          togglePause(d);
        }}
        onImport={(d) => {
          setDetail(null);
          importNow(d);
        }}
        onOpenSeries={openSeries}
        onRemove={(d) => {
          setDetail(null);
          afterSheet(() => askRemove([d]));
        }}
      />
      <RemoveSheet
        title={removeRows ? removeLabel(removeRows) : null}
        deleteFiles={deleteFiles}
        onDeleteFiles={setDeleteFiles}
        onConfirm={confirmRemove}
        onClose={() => setRemoveRows(null)}
      />
      <ConfirmSheet
        open={confirm === 'history'}
        title="Clear history?"
        sub="Removes the list of past imports and failed downloads. Your files and library are not touched."
        confirmLabel="Clear history"
        testID="clear-history"
        onClose={() => setConfirm(null)}
        onConfirm={gate(() => {
          setConfirm(null);
          clearHistory.mutate();
        })}
      />
      <ConfirmSheet
        open={confirm === 'blocked'}
        title={`Clear ${b.blocked.length} failed ${b.blocked.length === 1 ? 'download' : 'downloads'}?`}
        sub="They leave this list without searching again. Anything left in the download client is removed."
        confirmLabel="Clear all blocked"
        testID="clear-blocked"
        onClose={() => setConfirm(null)}
        onConfirm={gate(() => {
          setConfirm(null);
          deferredRemove(b.blocked, {
            deleteFiles: true,
            label: `${b.blocked.length} failed ${b.blocked.length === 1 ? 'download' : 'downloads'}`,
          });
        })}
      />
    </View>
  );
}
