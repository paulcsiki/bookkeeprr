// Data and actions behind the tablet Activity screen: the same hooks, buckets
// and rules the phone screen builds inline (screens/Activity.tsx), gathered
// once so the tablet layout stays presentation only.

import { useEffect, useMemo, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import { Pause, Trash2 } from 'lucide-react-native';
import type { AppTabsParamList, RootStackParamList } from '@/navigation/types';
import type { MenuItem } from '@/components/kit';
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
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { openSeriesInLibrary } from '@/navigation/openSeriesInLibrary';
import { downloadTitle } from './activityMeta';
import { useActivitySeriesFilter } from './useSeriesFilter';
import { useBannerDismissal } from './useBannerDismissal';
import { useActivityPlaceField, type ActivityConfirm } from './activityPlace';
import {
  activeTasks,
  bucketize,
  clientName,
  isSuwayomi,
  queueState,
  queueSummary,
  type ActivityView,
} from './model';

export type { ActivityConfirm };

export function useActivityController() {
  const nav = useNavigation<NavigationProp<AppTabsParamList>>();
  const tabNav = nav.getParent?.() as NavigationProp<AppTabsParamList> | undefined;
  const pushed = typeof nav.canGoBack === 'function' && nav.canGoBack();
  const online = useIsOnline();
  const { gate } = useOnlineGate();

  // Series filter from the series page's link (cleared on blur).
  const filter = useActivitySeriesFilter();
  const { seriesId } = filter;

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

  // The user's place lives in a store so a fold / unfold (which swaps the phone
  // and tablet screens) keeps it.
  const [view, setView] = useActivityPlaceField('view');
  const [removeRows, setRemoveRows] = useActivityPlaceField('removeRows');
  const [deleteFiles, setDeleteFiles] = useActivityPlaceField('deleteFiles');
  const [confirm, setConfirm] = useActivityPlaceField('confirm');
  const [closedGroups, setClosedGroups] = useState<ReadonlySet<string>>(new Set());

  // One clock per poll keeps rows stable between refetches.
  const now = q.dataUpdatedAt || Date.now();
  const rows = useMemo(() => q.data?.downloads ?? [], [q.data]);
  const b = useMemo(() => bucketize(rows, now, hidden), [rows, now, hidden]);
  const jobs = useMemo(() => jobsQ.data ?? [], [jobsQ.data]);
  const summary = queueSummary(b.queue, now);
  const torrent = q.data?.clients?.torrent;
  const torrentDown = torrent?.state === 'unreachable';
  const torrentName = clientName(
    torrent?.client ?? b.queue.find((d) => d.client && !isSuwayomi(d))?.client,
  );
  const loading = q.isLoading && !q.data;
  const seriesTitle = filter.seriesTitle ?? rows[0]?.series?.title ?? 'This series';
  const [bannerGone, dismissBanner] = useBannerDismissal(b.blocked.length);

  // Members cannot list jobs; never leave them on the Tasks view.
  useEffect(() => {
    if (!admin && view === 'tasks') setView('queue');
  }, [admin, view]);

  const removeLabel = (list: Download[]) =>
    list.length === 1 ? downloadTitle(list[0]!) : `${list.length} downloads`;
  const askRemove = (list: Download[]) => {
    setDeleteFiles(true);
    setRemoveRows(list);
  };
  const confirmRemove = gate(() => {
    if (!removeRows) return;
    deferredRemove(removeRows, { deleteFiles, label: removeLabel(removeRows) });
    setRemoveRows(null);
  });
  const togglePause = gate((d: Download) =>
    pause.mutate({ download: d, pause: queueState(d, now) !== 'paused', title: downloadTitle(d) }),
  );
  const importNow = gate((d: Download) => runImport.mutate({ title: downloadTitle(d) }));
  const openSeries = (d: Download) => {
    if (d.series && tabNav) openSeriesInLibrary(tabNav, d.series.id);
  };
  const openDiscover = () => (tabNav ?? nav).navigate('Discover', { screen: 'DiscoverHome' });
  const addSeries = gate(() =>
    tabNav
      ?.getParent<NavigationProp<RootStackParamList>>()
      ?.navigate('Search', { scope: 'discover' }),
  );
  const clientSettings = () => (tabNav ?? nav).navigate('Settings', { screen: 'QBittorrent' });
  const retryBusy = (d: Download) => retry.isPending && retry.variables?.qbtHash === d.qbtHash;

  const confirmClearBlocked = gate(() => {
    setConfirm(null);
    deferredRemove(b.blocked, {
      deleteFiles: true,
      label: `${b.blocked.length} failed ${b.blocked.length === 1 ? 'download' : 'downloads'}`,
    });
  });
  const confirmClearHistory = gate(() => {
    setConfirm(null);
    clearHistory.mutate();
  });

  /** The More menu for a view (admin only, same rules as the phone). */
  const moreItems = (v: ActivityView): MenuItem[] =>
    !admin
      ? []
      : v === 'queue' && b.queue.length > 0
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
        : v === 'blocked' && b.blocked.length > 0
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
            v === 'history' && b.history.length > 0 && !seriesId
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

  return {
    online,
    filter,
    q,
    jobsQ,
    admin,
    view,
    setView,
    now,
    b,
    jobs,
    summary,
    torrentDown,
    torrentError: torrent?.error ?? null,
    torrentName,
    loading,
    seriesId,
    seriesTitle,
    bannerGone,
    dismissBanner,
    activeTasks: activeTasks(jobs),
    removeRows,
    setRemoveRows,
    deleteFiles,
    setDeleteFiles,
    removeLabel,
    askRemove,
    confirmRemove,
    confirm,
    setConfirm,
    confirmClearBlocked,
    confirmClearHistory,
    closedGroups,
    setClosedGroups,
    togglePause,
    importNow,
    openSeries,
    openDiscover,
    addSeries,
    clientSettings,
    retry,
    retryRows,
    retryAllPending,
    retryBusy,
    moreItems,
    pushed,
    nav,
    gate,
  };
}

export type ActivityController = ReturnType<typeof useActivityController>;
