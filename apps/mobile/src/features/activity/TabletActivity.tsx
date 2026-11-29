// Tablet Activity.
// Rendered by screens/Activity.tsx on tablets and unfolded screens, in both
// orientations: below `twoPane` everything is one column. Data, rows and rules
// are the phone ones (useActivityController, rows.tsx, model.ts).

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Compass,
  ListChecks,
  MoreHorizontal,
  MoreVertical,
  Plus,
  RefreshCw,
  Server,
  Unplug,
} from 'lucide-react-native';
import {
  BackButton,
  Button,
  Chip,
  ContextMenu,
  EmptyState,
  Skeleton,
  TabletDialog,
  Toggle,
  useDeviceName,
  useKitPlatform,
  useShellInsets,
  type SegmentedOption,
  useBottomClearance,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Glass } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { QueueCard } from './rows';
import { IconTile } from './rows';
import { DownloadDetailSheet } from './sheets';
import { formatSpeed } from './activityMeta';
import { useActivityController, type ActivityController } from './useActivityController';
import { useActivityPlaceField } from './activityPlace';
import { ActivityTabs } from './tablet/ActivityTabs';
import { QueueSummaryRow } from './tablet/QueueSummaryRow';
import { FoldPanes } from './tablet/FoldPanes';
import { QueueDetailPanel } from './tablet/QueueDetailPanel';
import { BlockedView, EmptyBlock, HistoryView, TasksView } from './tablet/TabletViews';
import { isSuwayomi, type ActivityView } from './model';
import type { Download } from '@/api/schemas';

/** iOS cannot present a modal while another is still being dismissed. */
const CHAIN_MS = 520;
const MAX_WIDTH = 1180;

export function TabletActivity() {
  const c = useActivityController();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const bottomClearance = useBottomClearance(96 + insets.bottom);
  const android = useKitPlatform() === 'android';
  const { twoPane } = useLayout();
  const device = useDeviceName();
  const { trailing } = useShellInsets();
  const { b, admin, online, loading, view } = c;

  // Selection and the portrait detail sheet live in the shared place store so a
  // fold (which swaps this screen for the phone one) keeps them.
  const [selId, setSelId] = useActivityPlaceField('selId');
  const [detailOpen, setDetailOpen] = useActivityPlaceField('detailOpen');
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const sel = useMemo(() => b.queue.find((d) => d.id === selId) ?? b.queue[0] ?? null, [b, selId]);

  // A split detail on a wide window; a portrait tap opens it in a sheet.
  const detail = useMemo(
    () =>
      detailOpen && !twoPane
        ? ((c.q.data?.downloads ?? []).find((d) => d.id === selId) ?? null)
        : null,
    [detailOpen, twoPane, c.q.data, selId],
  );
  const setDetail = (d: Download | null) => {
    if (d) setSelId(d.id);
    setDetailOpen(d !== null);
  };
  useEffect(() => {
    if (twoPane) setDetailOpen(false);
  }, [twoPane, setDetailOpen]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([c.q.refetch(), admin ? c.jobsQ.refetch() : null]).finally(() =>
      setRefreshing(false),
    );
  }, [c.q, c.jobsQ, admin]);

  const afterSheet = (fn: () => void) => setTimeout(fn, CHAIN_MS);
  const menu = c.moreItems(view);
  const runMenu = (it: (typeof menu)[number]) => ({
    ...it,
    onPress: () => (android ? it.onPress() : void afterSheet(it.onPress)),
  });
  const openMenu = (e?: GestureResponderEvent) =>
    setMenuAt({ x: (e?.nativeEvent?.pageX ?? 0) - 200, y: (e?.nativeEvent?.pageY ?? 56) + 20 });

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
            label: `Tasks${c.activeTasks ? ` ${c.activeTasks}` : ''}`,
            testID: 'tab-tasks',
          },
        ]
      : []),
  ];

  const summary = loading ? (
    <Skeleton width={240} height={12} style={{ marginTop: 6 }} />
  ) : b.queue.length === 0 && b.blocked.length === 0 ? (
    <Text
      testID="activity-summary"
      style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}
    >
      All quiet. Nothing downloading and nothing failed.
    </Text>
  ) : (
    <Text
      testID="activity-summary"
      style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
    >
      {`${c.summary.downloading} downloading · ${formatSpeed(c.summary.speed)} · ${c.summary.importing} importing`}
      {b.blocked.length > 0 ? (
        <Text style={{ color: t.err }}>{` · ${b.blocked.length} blocked`}</Text>
      ) : null}
    </Text>
  );

  const moreButton =
    menu.length > 0 ? (
      <Pressable
        testID="activity-more"
        accessibilityRole="button"
        accessibilityLabel="More actions"
        onPress={openMenu}
        style={({ pressed }) => ({
          width: android ? 48 : 44,
          height: android ? 48 : 44,
          borderRadius: 24,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed && android ? t.hover : undefined,
        })}
      >
        {android ? (
          <MoreVertical size={24} color={t.text} />
        ) : (
          <Glass
            radius={22}
            shadow={false}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <MoreHorizontal size={20} color={t.text} />
          </Glass>
        )}
      </Pressable>
    ) : null;

  const header = (
    <View
      testID="activity-header"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 20,
        paddingTop: android ? insets.top + 8 : 16,
        paddingBottom: 8,
        paddingRight: 20 + (android ? trailing : 0),
      }}
    >
      <BackButton onBack={() => c.nav.goBack()} label="Back to Home" />
      <View style={{ flex: 1, minWidth: 0, paddingLeft: 8 }}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={
            android
              ? { fontFamily: fonts.sans.regular, fontSize: 22, color: t.text }
              : {
                  fontFamily: fonts.display.semibold,
                  fontSize: 30,
                  letterSpacing: -0.6,
                  color: t.text,
                }
          }
        >
          Activity
        </Text>
        {summary}
      </View>
      {moreButton}
    </View>
  );

  // ---- banners ---------------------------------------------------------------
  const offlineBanner = !online ? (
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
          fontSize: 14,
          lineHeight: 19,
          color: t.warnOn,
        }}
      >
        <Text style={{ fontFamily: fonts.sans.semibold }}>{`${device} is offline.`}</Text>
        {' Showing the last update. Actions are paused until you reconnect.'}
      </Text>
    </View>
  ) : null;

  const clientDown =
    c.torrentDown && online && view !== 'tasks' ? (
      <View
        testID="activity-client-down"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
          padding: 14,
          marginBottom: 12,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
        }}
      >
        <IconTile icon={Unplug} bg={t.err} fg={t.statusFg} />
        <View style={{ flex: 1, minWidth: 220 }}>
          <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
            {`Can't reach ${c.torrentName}`}
          </Text>
          <Text
            style={{
              marginTop: 2,
              fontFamily: fonts.mono.regular,
              fontSize: 11.5,
              color: t.textMuted,
            }}
          >
            {`${c.torrentError ? `${c.torrentError} · ` : ''}progress below may be out of date`}
          </Text>
        </View>
        <Button
          label="Retry"
          icon={RefreshCw}
          size="sm"
          testID="activity-client-retry"
          onPress={() => void c.q.refetch()}
        />
        {admin ? (
          <Button
            label="Client settings"
            icon={Server}
            size="sm"
            variant="ghost"
            testID="activity-client-settings"
            onPress={c.clientSettings}
          />
        ) : null}
      </View>
    ) : null;

  const filterChip = c.seriesId ? (
    <View style={{ flexDirection: 'row', marginBottom: 12 }}>
      <Chip
        active
        onPress={c.filter.clearFilter}
        testID="activity-series-chip"
        accessibilityLabel={`${c.seriesTitle}, clear series filter`}
      >
        {`${c.seriesTitle} ×`}
      </Chip>
    </View>
  ) : null;

  // ---- bodies ----------------------------------------------------------------
  const skeleton = (
    <View
      accessibilityState={{ busy: true }}
      testID="activity-loading"
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}
    >
      {[0, 1, 2, 3].map((i) => (
        <View
          key={i}
          style={{
            flexBasis: twoPane ? '48%' : '100%',
            flexGrow: 1,
            flexDirection: 'row',
            gap: 12,
            padding: 12,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.surface,
          }}
        >
          <Skeleton width={43} height={64} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="66%" height={16} />
            <Skeleton width="33%" height={12} />
            <Skeleton width="100%" height={6} />
          </View>
        </View>
      ))}
    </View>
  );

  const queueList = (
    <View style={{ gap: 10 }}>
      {b.queue.map((d) => (
        <QueueCard
          key={d.id}
          d={d}
          now={c.now}
          admin={admin}
          selected={twoPane && sel?.id === d.id ? true : undefined}
          onOpen={() => (twoPane ? setSelId(d.id) : setDetail(d))}
          onTogglePause={() => c.togglePause(d)}
          onImport={() => c.importNow(d)}
        />
      ))}
    </View>
  );

  const queueBody = (c: ActivityController) =>
    b.queue.length === 0 && c.seriesId ? (
      <EmptyBlock
        icon={CheckCircle2}
        title="No downloads for this series"
        body="Nothing has been grabbed for this series yet."
      />
    ) : b.queue.length === 0 ? (
      <EmptyBlock
        icon={CheckCircle2}
        title="No active downloads"
        body="New volumes are grabbed automatically for monitored series. Add a series or grab something by hand from its page."
      >
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 20 }}>
          <Button
            label="Discover"
            icon={Compass}
            variant="secondary"
            testID="activity-idle-discover"
            onPress={c.openDiscover}
          />
          {admin ? (
            <Button
              label="Add series"
              icon={Plus}
              testID="activity-idle-add"
              onPress={c.addSeries}
            />
          ) : null}
        </View>
      </EmptyBlock>
    ) : (
      <View>
        <QueueSummaryRow
          rows={b.queue}
          now={c.now}
          tick={c.q.dataUpdatedAt}
          torrentClient={c.torrentName}
          torrentDown={c.torrentDown}
          showSuwayomi={b.queue.some(isSuwayomi)}
        />
        {twoPane && sel ? (
          <FoldPanes
            testID="activity-split"
            gap={20}
            left={queueList}
            right={
              <QueueDetailPanel
                key={sel.id}
                d={sel}
                now={c.now}
                admin={admin}
                onTogglePause={c.togglePause}
                onImport={c.importNow}
                onOpenSeries={c.openSeries}
                onRemove={(d) => c.askRemove([d])}
              />
            }
          />
        ) : (
          <View testID="activity-split" style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <View testID="activity-split-left" style={{ flex: 1, minWidth: 0 }}>
              {queueList}
            </View>
          </View>
        )}
      </View>
    );

  let body;
  if (!online && !c.q.data) {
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
    body =
      c.jobsQ.isLoading && !c.jobsQ.data ? (
        skeleton
      ) : c.jobsQ.isError && !c.jobsQ.data ? (
        <EmptyState
          variant="err"
          icon={AlertTriangle}
          title="Couldn't load tasks"
          body="The server didn't return the task list."
          actionLabel="Try again"
          onAction={() => void c.jobsQ.refetch()}
          layout="screen"
          testID="activity-tasks-error"
        />
      ) : c.jobs.length === 0 ? (
        <EmptyBlock
          icon={ListChecks}
          title="No recent tasks"
          body="Renames, scans, metadata refreshes and searches show up here while they run."
        />
      ) : (
        <TasksView c={c} twoPane={twoPane} />
      );
  } else if (loading) {
    body = skeleton;
  } else if (c.q.isError && !c.q.data) {
    body = (
      <EmptyState
        variant="err"
        icon={AlertTriangle}
        title="Couldn't load activity"
        body="The server didn't answer. Pull to refresh or try again."
        actionLabel="Try again"
        onAction={() => void c.q.refetch()}
        layout="screen"
        testID="activity-error"
      />
    );
  } else if (view === 'queue') {
    body = queueBody(c);
  } else if (view === 'blocked') {
    body = <BlockedView c={c} twoPane={twoPane} />;
  } else {
    body = <HistoryView c={c} twoPane={twoPane} />;
  }

  const removing = c.removeRows;
  return (
    <View testID="screen-activity" style={{ flex: 1, backgroundColor: t.bg }}>
      {header}
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <ActivityTabs value={view} onChange={c.setView} options={tabs} />
      </View>
      <ScrollView
        testID="activity-scroll"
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
        contentContainerStyle={{ paddingBottom: bottomClearance }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: MAX_WIDTH,
            alignSelf: 'center',
            paddingHorizontal: 20,
          }}
        >
          {filterChip}
          {offlineBanner}
          {clientDown}
          {body}
        </View>
      </ScrollView>

      <ContextMenu at={menuAt} onClose={() => setMenuAt(null)} groups={[menu.map(runMenu)]} />
      <DownloadDetailSheet
        d={detail}
        now={c.now}
        admin={admin}
        onClose={() => setDetail(null)}
        onTogglePause={(d) => {
          setDetail(null);
          c.togglePause(d);
        }}
        onImport={(d) => {
          setDetail(null);
          c.importNow(d);
        }}
        onOpenSeries={(d) => {
          setDetail(null);
          c.openSeries(d);
        }}
        onRemove={(d) => {
          setDetail(null);
          afterSheet(() => c.askRemove([d]));
        }}
      />
      <TabletDialog
        open={removing !== null}
        onClose={() => c.setRemoveRows(null)}
        danger
        title={removing ? `Remove ${c.removeLabel(removing)}?` : 'Remove?'}
        body={
          c.deleteFiles
            ? 'The torrent and its partial files are removed from the download client.'
            : 'The torrent stays in the download client; bookkeeprr just stops tracking it.'
        }
        confirm="Remove"
        onConfirm={c.confirmRemove}
        testID="remove"
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}>
          <Text style={{ flex: 1, fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}>
            Also delete downloaded files
          </Text>
          <Toggle
            on={c.deleteFiles}
            onChange={c.setDeleteFiles}
            accessibilityLabel="Also delete downloaded files"
            testID="remove-delete-files"
          />
        </View>
      </TabletDialog>
      <TabletDialog
        open={c.confirm === 'history'}
        onClose={() => c.setConfirm(null)}
        danger
        title="Clear history?"
        body="Removes the list of past imports and failed downloads. Your files and library are not touched."
        confirm="Clear history"
        onConfirm={c.confirmClearHistory}
        testID="clear-history"
      />
      <TabletDialog
        open={c.confirm === 'blocked'}
        onClose={() => c.setConfirm(null)}
        danger
        title={`Clear ${b.blocked.length} failed ${b.blocked.length === 1 ? 'download' : 'downloads'}?`}
        body="They leave this list without searching again. Anything left in the download client is removed."
        confirm="Clear all blocked"
        onConfirm={c.confirmClearBlocked}
        testID="clear-blocked"
      />
    </View>
  );
}
