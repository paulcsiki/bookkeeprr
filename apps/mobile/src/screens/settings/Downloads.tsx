// Settings > Downloads: "Downloads on this phone" (MagicPath "Mobile -
// Downloads on this phone"). Offline copies grouped by series with live
// progress, pause / resume / retry, removal (iOS swipe + Select, Android
// long-press selection) with Undo, storage usage, network notices and the
// download settings.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowDownUp,
  Check,
  CircleSlash,
  CloudOff,
  Library,
  MoreHorizontal,
  MoreVertical,
  Pause,
  Trash2,
  WifiOff,
} from 'lucide-react-native';
import {
  ActionList,
  BarIconButton,
  Banner,
  Button,
  ContextMenu,
  DropMenu,
  Eyebrow,
  Glass,
  PushBar,
  SelectionBar,
  Sheet,
  SheetHeader,
  TabletDialog,
  toast,
  useBottomClearance,
  useDeviceName,
  useDeviceNoun,
  useIsTabletDevice,
  usePopoverAnchor,
  useKitPlatform,
  useScrolled,
  useSheetHandoff,
  useTabBarInset,
} from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { SeriesDetail } from '@/api/schemas';
import { useOfflineDownloads, KEY as OFFLINE_KEY } from '@/features/reader/lib/useOfflineDownloads';
import { useOfflineSettings } from '@/features/reader/lib/offline-settings';
import { diskSpace } from '@/features/reader/lib/offline-download';
import { offlineReaderParams } from '@/features/system/offlineContent';
import { useIsOnline } from '@/features/system/online';
import { unitLabel, volumeState } from '@/features/series/model';
import {
  useReaderDownloads,
  discardDownload,
  downloadReadable,
  pauseAllDownloads,
  pauseDownload,
  resumeInterruptedDownloads,
  retryDownload,
  type DownloadActionResult,
} from '@/state/readerDownloadsStore';
import { settleDownloads } from '@/features/downloads/offlineSupport';
import { useConnectivity } from '@/state/connectivityStore';
import { useHideShellTabBar } from '@/state/shellTabBarStore';
import {
  buildDownloadGroups,
  fmtBytes,
  groupPickState,
  pickedBytes,
  pickedLabel,
  sortGroups,
  storageSummary,
  volumeReadableKey,
  withoutUnits,
  type DownloadGroup,
  type DownloadSort,
  type DownloadUnit,
} from '@/features/downloads/model';
import { usePendingRemoval } from '@/features/downloads/usePendingRemoval';
import { DownloadGroupCard, DownloadSettingsList, StorageCard } from '@/features/downloads/parts';
import { OtherAccountsDownloads } from '@/features/downloads/OtherAccountsDownloads';
import { FoldSplit } from '@/responsive/FoldSplit';
import { useLayout } from '@/responsive/useLayout';
import { useScrollKeep } from '@/responsive/useScrollKeep';
import { TabletPushHeader } from '@/components/kit/tablet/TabletPushHeader';
import { openReaderInLibrary } from '@/navigation/openSeriesInLibrary';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import type { AppTabsParamList } from '@/navigation/types';

type Confirm = null | 'all' | 'picked';

/** Width of the leading column on two-pane tablets. */
const TABLET_ASIDE = 320;

export default function Downloads() {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const insets = useSafeAreaInsets();
  const shell = useTabBarInset();
  const bottomPad = useBottomClearance(32);
  const navigation = useNavigation();
  const qc = useQueryClient();
  const { state: auth, signOut } = useAuth();
  const creds = auth.status === 'authenticated' ? auth.creds : null;
  const online = useIsOnline();
  const onCellular = useConnectivity((s) => s.onCellular);
  const dl = useOfflineDownloads();
  const { settings, setWifiOnly, setAutoDownloadNext, setAutoRemoveFinished } =
    useOfflineSettings();
  const downloads = useReaderDownloads((s) => s.downloads);
  const { scrolled, onScroll } = useScrolled(android ? 4 : 40);

  const [sort, setSort] = useState<DownloadSort>('recent');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  // Bumped after removing other accounts' downloads, so free space re-reads.
  const [freeTick, setFreeTick] = useState(0);
  const layout = useLayout();
  const tablet = layout.isTablet;
  const deviceName = useDeviceName();
  const deviceNoun = useDeviceNoun();
  // Tablet layouts (and an unfolded foldable) use the full device name; a phone-class
  // window uses the noun, which still says iPad / tablet on a tablet device.
  const dev = tablet ? deviceName : deviceNoun;
  const tabletDevice = useIsTabletDevice();
  // Fold / unfold swaps the scroll view; the reading position carries over.
  const scrollKeep = useScrollKeep();
  // iOS Select on the phone layout (a folded cover screen): the floating remove
  // bar takes the bottom edge, so the tab bar steps aside.
  useHideShellTabBar(selecting && !android && !tablet);
  const cell = tablet && !android ? 'cellular data' : 'mobile data';
  const more = usePopoverAnchor();
  // The More menu is a sheet / drop menu on a phone and a popover on a tablet, each
  // with its own open flag: a class change (fold / unfold) closes both.
  const closeMore = more.close;
  useEffect(() => {
    setMenu(false);
    closeMore();
  }, [tablet, closeMore]);
  // The remove confirmation is a modal of its own: on iOS it may only present
  // once the menu's modal has gone, or UIKit silently drops it.
  const handoff = useSheetHandoff();

  const blocked = online && settings.wifiOnly && onCellular;

  // Refresh the disk scan when a download finishes, so it moves from the store
  // row to its on-disk copy.
  const doneKeys = Object.entries(downloads)
    .filter(([, e]) => e.state === 'done')
    .map(([k]) => k)
    .join('|');
  useEffect(() => {
    if (doneKeys) void qc.invalidateQueries({ queryKey: OFFLINE_KEY });
  }, [doneKeys, qc]);

  const commit = useCallback(
    async (units: DownloadUnit[]) => {
      const disk = units.filter((u) => u.source === 'disk').map((u) => u.key);
      for (const u of units) if (u.source === 'store') await discardDownload(u.key);
      if (disk.length) await dl.removeMany(disk);
      else void qc.invalidateQueries({ queryKey: OFFLINE_KEY });
    },
    [dl, qc],
  );
  const { pending, remove } = usePendingRemoval(commit);

  const allGroups = useMemo(
    () => withoutUnits(buildDownloadGroups(dl.items, downloads, blocked), pending),
    [dl.items, downloads, blocked, pending],
  );
  const groups = useMemo(() => sortGroups(allGroups, sort), [allGroups, sort]);
  const summary = useMemo(() => storageSummary(allGroups), [allGroups]);
  const allUnits = useMemo(() => allGroups.flatMap((g) => g.units), [allGroups]);

  useEffect(() => {
    let live = true;
    void diskSpace().then((d) => {
      if (live) setFreeBytes(d?.free ?? null);
    });
    return () => {
      live = false;
    };
  }, [summary.usedBytes, freeTick]);

  // Series details (online): finished marks + "Download rest of series".
  const seriesIds = useMemo(
    () => [...new Set(allGroups.map((g) => g.seriesId).filter((x): x is number => x != null))],
    [allGroups],
  );
  const seriesQs = useQueries({
    queries: seriesIds.map((id) => ({
      queryKey: ['series', id],
      enabled: creds !== null && online,
      staleTime: 60_000,
      queryFn: async () => {
        const raw = await createApiClient(creds!, { onAuthFail: () => signOut() }).get(
          `/api/series/${id}`,
        );
        return SeriesDetail.parse(raw);
      },
    })),
  });
  const seriesById = new Map(seriesIds.map((id, i) => [id, seriesQs[i]?.data]));

  const seriesFacts = (g: DownloadGroup) => {
    const s = g.seriesId != null ? seriesById.get(g.seriesId) : undefined;
    const finished = new Set<string>();
    const missing: SeriesDetail['volumesList'] = [];
    if (s) {
      const have = new Set(g.units.map((u) => u.readableKey));
      for (const v of s.volumesList) {
        const key = volumeReadableKey(g.type, v);
        if (!key) continue;
        if (v.read === 'finished') finished.add(key);
        if (!have.has(key) && volumeState(v) === 'owned') missing.push(v);
      }
    }
    return { finished, missing, series: s };
  };

  /* ---------- actions ---------- */

  const exitSelect = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const togglePick = (keys: string[]) => {
    setPicked((prev) => {
      const n = new Set(prev);
      const all = keys.every((k) => n.has(k));
      for (const k of keys) {
        if (all) n.delete(k);
        else n.add(k);
      }
      // Android: clearing the last pick leaves selection (M3 contextual bar).
      if (android && n.size === 0) setSelecting(false);
      return n;
    });
  };
  const onlineCreds = (): typeof creds => {
    if (!online || !creds) {
      toast({ message: 'Unavailable offline' });
      return null;
    }
    return creds;
  };
  const rootNav = () => navigation.getParent<NavigationProp<AppTabsParamList>>();

  const removeUnits = (units: DownloadUnit[], message: string) => {
    remove(units, message);
    exitSelect();
  };

  const onWifiOnly = (v: boolean) => {
    void setWifiOnly(v).then(() => {
      if (!v && creds) void resumeInterruptedDownloads(creds);
    });
  };

  const handlersFor = (g: DownloadGroup, facts: ReturnType<typeof seriesFacts>) => ({
    onToggleOpen: () =>
      setOpen((prev) => {
        const n = new Set(prev);
        if (n.has(g.id)) n.delete(g.id);
        else n.add(g.id);
        return n;
      }),
    onToggleGroup: () => togglePick(g.units.map((u) => u.key)),
    onToggleUnit: (u: DownloadUnit) => togglePick([u.key]),
    onSelect: (keys: string[]) => {
      setSelecting(true);
      setPicked(new Set(keys));
    },
    onRemoveGroup: () => removeUnits(g.units, `Removed ${g.title} from ${dev}`),
    onRemoveUnit: (u: DownloadUnit) =>
      removeUnits([u], `Removed ${g.title} ${u.label} from ${dev}`),
    onOpen: (u: DownloadUnit) => {
      const nav = rootNav();
      if (!nav) return;
      openReaderInLibrary(nav, {
        ...offlineReaderParams(u.readableKey),
        coverUrl: g.coverUrl,
        title: g.title,
        contentType: g.type,
      });
    },
    onPause: (u: DownloadUnit) => pauseDownload(u.key),
    onResume: (u: DownloadUnit) => {
      const c = onlineCreds();
      if (c) void retryDownload(u.key, c);
    },
    onRetry: (u: DownloadUnit) => {
      const c = onlineCreds();
      if (!c) return;
      toast({ message: 'Retrying' });
      void retryDownload(u.key, c);
    },
    onDownloadRest: () => {
      const c = onlineCreds();
      if (!c || facts.missing.length === 0) return;
      const pending: Promise<DownloadActionResult>[] = [];
      for (const v of facts.missing) {
        const key = volumeReadableKey(g.type, v);
        if (!key) continue;
        const label = unitLabel(g.type, String(v.number));
        pending.push(
          downloadReadable(key, {
            serverUrl: c.serverUrl,
            token: c.token,
            title: `${g.title} ${label}`,
            seriesName: g.title,
            contentType: g.type,
            coverUrl: v.coverUrl ?? facts.series?.coverUrl ?? g.coverUrl,
            volumeLabel: label,
            ...(g.seriesId != null ? { seriesId: g.seriesId } : {}),
          }),
        );
      }
      void settleDownloads(pending);
      toast({ message: `Downloading ${facts.missing.length} more` });
    },
  });

  const menuItems = {
    select: {
      icon: Check,
      label: 'Select titles',
      id: 'select',
      onPress: () => setSelecting(true),
    },
    pause: {
      icon: Pause,
      label: 'Pause all',
      id: 'pause-all',
      onPress: () => {
        pauseAllDownloads();
        toast({ message: 'Paused all downloads' });
      },
    },
    removeAll: {
      icon: Trash2,
      label: 'Remove all',
      id: 'remove-all',
      danger: true,
      onPress: () => handoff(() => setConfirm('all')),
    },
  };

  const label = pickedLabel(groups, picked);
  const pickedSize = pickedBytes(groups, picked);
  const hasContent = groups.length > 0;
  const loading = dl.isLoading && !hasContent;

  /* ---------- bar ---------- */

  const selectionBar = (
    <SelectionBar
      count={picked.size}
      label={label}
      onClose={exitSelect}
      actions={
        <>
          <Text
            style={{
              marginRight: 4,
              fontFamily: fonts.mono.regular,
              fontSize: 12,
              color: t.textMuted,
            }}
          >
            {fmtBytes(pickedSize)}
          </Text>
          <BarIconButton
            icon={Trash2}
            label={`Remove selected from ${dev}`}
            testID="downloads-selection-remove"
            onPress={() => (picked.size ? setConfirm('picked') : undefined)}
          />
        </>
      }
    />
  );
  const doneButton = (
    <Pressable
      testID="downloads-done"
      accessibilityRole="button"
      onPress={exitSelect}
      style={{ height: 44, paddingHorizontal: 12, justifyContent: 'center' }}
    >
      <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.primary }}>Done</Text>
    </Pressable>
  );

  const bar =
    android && selecting ? (
      selectionBar
    ) : tablet ? (
      <TabletPushHeader
        title="Downloads"
        eyebrow={`Offline · ${dev} only`}
        backLabel="Settings"
        onBack={() => navigation.goBack()}
        actions={
          hasContent ? (
            selecting ? (
              doneButton
            ) : (
              <View ref={more.ref} collapsable={false}>
                <BarIconButton
                  icon={android ? MoreVertical : MoreHorizontal}
                  label="More actions"
                  testID="downloads-more"
                  onPress={more.openFor}
                />
              </View>
            )
          ) : undefined
        }
      />
    ) : (
      <PushBar
        backLabel="Settings"
        onBack={() => navigation.goBack()}
        title="Downloads"
        scrolled={scrolled}
        actions={
          hasContent ? (
            selecting ? (
              doneButton
            ) : (
              <BarIconButton
                icon={android ? MoreVertical : MoreHorizontal}
                label="More actions"
                testID="downloads-more"
                onPress={() => setMenu(true)}
              />
            )
          ) : undefined
        }
      />
    );

  /* ---------- content pieces (shared by phone and tablet) ---------- */

  const notice = !online ? (
    <View style={{ marginTop: 16 }}>
      <Banner tone="warn" icon={CloudOff} title="You're offline." testID="downloads-offline">
        {`Everything marked "On ${tablet || tabletDevice ? 'this device' : dev}" still opens. Downloads resume when you reconnect.`}
      </Banner>
    </View>
  ) : blocked ? (
    <CellularNotice
      cell={cell}
      waiting={allUnits.filter((u) => u.state === 'waiting-wifi').length}
      onAllow={() => {
        onWifiOnly(false);
        toast({ message: `Downloading over ${cell}` });
      }}
    />
  ) : null;

  const loadingView = (
    <View testID="downloads-loading" style={{ alignItems: 'center', paddingVertical: 60 }}>
      <ActivityIndicator color={t.primary} />
    </View>
  );

  const emptyView = (
    <View
      testID="downloads-empty"
      style={{
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 64,
        ...(tablet ? { maxWidth: 460, alignSelf: 'center' as const } : null),
      }}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.elevated,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <CircleSlash size={28} color={t.textMuted} />
      </View>
      <Text style={[text.displayMd, { marginTop: 20, color: t.text, textAlign: 'center' }]}>
        {`Nothing on ${dev} yet`}
      </Text>
      <Text
        style={{
          marginTop: 8,
          fontFamily: fonts.sans.regular,
          fontSize: 14.5,
          lineHeight: 22,
          color: t.textMuted,
          textAlign: 'center',
        }}
      >
        {`Tap the download button on any title to keep it here for offline reading and listening. Removing a download only frees space on ${dev}; it stays in your library.`}
      </Text>
      <View style={{ alignSelf: 'stretch' }}>
        <OtherAccountsDownloads onRemoved={() => setFreeTick((n) => n + 1)} />
      </View>
      <Button
        testID="btn-browse-library"
        label="Browse library"
        icon={Library}
        size="lg"
        style={{ marginTop: 24, alignSelf: tablet ? 'center' : 'stretch' }}
        onPress={() => rootNav()?.navigate('Library', { screen: 'LibraryHome' })}
      />
    </View>
  );

  const storageNode = (
    <View>
      <StorageCard summary={summary} freeBytes={freeBytes} device={tablet ? dev : undefined} />
      <OtherAccountsDownloads onRemoved={() => setFreeTick((n) => n + 1)} />
    </View>
  );

  const sortRow = (
    <View
      style={{ marginTop: tablet ? 0 : 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}
    >
      <Pressable
        testID="downloads-sort"
        accessibilityRole="button"
        accessibilityLabel={`Sort: ${sort === 'recent' ? 'Recently downloaded' : 'Largest first'}`}
        onPress={() => setSort(sort === 'recent' ? 'largest' : 'recent')}
        style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <ArrowDownUp size={14} color={t.textMuted} />
        <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}>
          {sort === 'recent' ? 'Recently downloaded' : 'Largest first'}
        </Text>
      </Pressable>
      <View style={{ flex: 1 }} />
      {!selecting && !android ? (
        <Pressable
          testID="downloads-select"
          accessibilityRole="button"
          onPress={() => setSelecting(true)}
          style={{ minHeight: 40, paddingHorizontal: 8, justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
            Select
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  const groupsNode = (
    <View style={{ gap: 10 }}>
      {groups.map((g) => {
        const facts = seriesFacts(g);
        return (
          <DownloadGroupCard
            key={g.id}
            group={g}
            open={open.has(g.id)}
            selecting={selecting}
            pickState={groupPickState(g, picked)}
            picked={picked}
            finished={facts.finished}
            remaining={facts.missing.length}
            online={online}
            tablet={tablet}
            h={handlersFor(g, facts)}
          />
        );
      })}
    </View>
  );

  const hintCopy = `${
    android
      ? 'Long-press a title or a volume to select it. '
      : tablet
        ? 'Swipe left on a row to remove it, or use Select. '
        : 'Swipe left on a row to remove it. '
  }Removing a download only frees space here; it stays in your library. Downloads are kept for 30 days.`;

  const settingsNode = (
    <>
      <View style={{ marginTop: tablet ? 0 : 24, marginBottom: 8 }}>
        <Eyebrow>How downloads work</Eyebrow>
      </View>
      <DownloadSettingsList
        wifiOnly={settings.wifiOnly}
        autoNext={settings.autoDownloadNext}
        autoRemove={settings.autoRemoveFinished}
        onWifiOnly={onWifiOnly}
        onAutoNext={(v) => void setAutoDownloadNext(v)}
        onAutoRemove={(v) => void setAutoRemoveFinished(v)}
      />
      <Text
        testID="downloads-hint"
        style={{
          marginTop: 12,
          fontFamily: fonts.sans.regular,
          fontSize: 12.5,
          lineHeight: 18,
          color: t.textMuted,
          textAlign: tablet ? 'left' : 'center',
        }}
      >
        {hintCopy}
      </Text>
    </>
  );

  /* ---------- content ---------- */

  const selectBar =
    selecting && !android && hasContent ? (
      <View
        testID="downloads-select-bar"
        pointerEvents="box-none"
        style={
          tablet
            ? {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 24,
                alignItems: 'center',
                paddingHorizontal: 20,
                zIndex: 30,
              }
            : {
                position: 'absolute',
                left: 16,
                right: 16,
                bottom: (shell && shell.overlay > 0 ? shell.overlay : insets.bottom) + 8,
                zIndex: 30,
              }
        }
      >
        <Glass
          radius={tablet ? 999 : 16}
          tint={tablet ? t.glassSheet : t.surface}
          solid={t.surface}
          style={{
            width: '100%',
            maxWidth: tablet ? 560 : undefined,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 8,
            paddingLeft: tablet ? 20 : 16,
            ...(tablet
              ? null
              : {
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: t.border,
                  shadowColor: t.coverBase,
                  shadowOpacity: 0.5,
                  shadowRadius: 24,
                  shadowOffset: { width: 0, height: 8 },
                  elevation: 12,
                }),
          }}
        >
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14, color: t.textMuted }}
          >
            {picked.size ? (
              <>
                <Text style={{ fontFamily: fonts.sans.semibold, color: t.text }}>{label}</Text>
                {` · ${fmtBytes(pickedSize)}`}
              </>
            ) : (
              'Select titles to remove'
            )}
          </Text>
          <Pressable
            testID="downloads-select-remove"
            accessibilityRole="button"
            accessibilityState={{ disabled: picked.size === 0 }}
            disabled={picked.size === 0}
            onPress={() => setConfirm('picked')}
            style={{
              height: 40,
              paddingHorizontal: tablet ? 20 : 16,
              borderRadius: tablet ? 20 : 12,
              justifyContent: 'center',
              backgroundColor: t.err,
              opacity: picked.size === 0 ? 0.4 : 1,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.statusFg }}>
              Remove
            </Text>
          </Pressable>
        </Glass>
      </View>
    ) : null;

  const phoneBody = (
    <ScrollView
      testID="downloads-scroll"
      ref={scrollKeep.ref}
      onLayout={scrollKeep.onLayout}
      onContentSizeChange={scrollKeep.onContentSizeChange}
      onScroll={(e) => {
        scrollKeep.onScroll(e);
        onScroll(e);
      }}
      scrollEventThrottle={32}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: 4,
        paddingBottom: bottomPad + (selecting && !android ? 72 : 0),
      }}
    >
      {!android ? (
        <Text accessibilityRole="header" style={[text.largeTitle, { color: t.text }]}>
          Downloads
        </Text>
      ) : null}
      <View style={{ marginTop: 4 }}>
        <Eyebrow>{`Offline · ${dev} only`}</Eyebrow>
      </View>
      {notice}
      {loading ? (
        loadingView
      ) : !hasContent ? (
        emptyView
      ) : (
        <>
          {storageNode}
          {sortRow}
          {groupsNode}
          {settingsNode}
        </>
      )}
    </ScrollView>
  );

  // Tablet: storage and "How downloads work" in a leading column, the titles
  // in the trailing one (independent scroll panes); portrait is one column in
  // the design's order (storage, settings, titles).
  const asideContent = (
    <View style={{ gap: 16 }}>
      {storageNode}
      <View>{settingsNode}</View>
    </View>
  );
  const tabletBottom = 96;
  // Unfolded: storage + settings | titles as two halves cut at the fold line
  // (not 50% of the content, so the Android rail does not shift the cut).
  const halves =
    !loading && hasContent && layout.twoPane && layout.splitAtFold ? (
      <FoldSplit
        testID="downloads-split"
        divider={false}
        left={
          <ScrollView
            testID="downloads-aside"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              paddingTop: 8,
              paddingBottom: tabletBottom,
              paddingLeft: 20,
              paddingRight: 12,
            }}
          >
            {asideContent}
          </ScrollView>
        }
        right={
          <ScrollView
            testID="downloads-scroll"
            {...scrollKeep}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              paddingTop: 8,
              paddingBottom: tabletBottom,
              paddingLeft: 12,
              paddingRight: 20,
            }}
          >
            {sortRow}
            <View style={{ marginTop: 8 }}>{groupsNode}</View>
          </ScrollView>
        }
      />
    ) : null;
  const tabletBody = (
    <View
      style={
        halves
          ? { flex: 1, width: '100%' }
          : { flex: 1, width: '100%', maxWidth: 1180, alignSelf: 'center', paddingHorizontal: 20 }
      }
    >
      {notice ? (
        <View style={{ marginBottom: 16, marginHorizontal: halves ? 20 : 0 }}>{notice}</View>
      ) : null}
      {halves ? (
        halves
      ) : loading ? (
        loadingView
      ) : !hasContent ? (
        <ScrollView testID="downloads-scroll" showsVerticalScrollIndicator={false}>
          {emptyView}
        </ScrollView>
      ) : layout.twoPane ? (
        <View testID="downloads-split" style={{ flex: 1, flexDirection: 'row', gap: 24 }}>
          <ScrollView
            testID="downloads-aside"
            showsVerticalScrollIndicator={false}
            style={{ width: TABLET_ASIDE, flexGrow: 0 }}
            contentContainerStyle={{ paddingTop: 8, paddingBottom: tabletBottom }}
          >
            {asideContent}
          </ScrollView>
          <ScrollView
            testID="downloads-scroll"
            {...scrollKeep}
            showsVerticalScrollIndicator={false}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingTop: 8, paddingBottom: tabletBottom }}
          >
            {sortRow}
            <View style={{ marginTop: 8 }}>{groupsNode}</View>
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          testID="downloads-scroll"
          {...scrollKeep}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: tabletBottom, gap: 16 }}
        >
          {asideContent}
          <View>
            {sortRow}
            <View style={{ marginTop: 8 }}>{groupsNode}</View>
          </View>
        </ScrollView>
      )}
    </View>
  );

  const removeCopy = {
    title: confirm === 'all' ? 'Remove all downloads?' : `Remove ${label}?`,
    sub: `Frees ${fmtBytes(confirm === 'all' ? summary.usedBytes : pickedSize)} on ${dev}. Everything stays in your library and can be downloaded again.`,
  };
  const confirmRemove = () => {
    const units = confirm === 'all' ? allUnits : allUnits.filter((u) => picked.has(u.key));
    setConfirm(null);
    removeUnits(units, `Removed from ${dev}`);
  };
  const menuAt =
    more.open && more.anchor
      ? { x: more.anchor.x + more.anchor.width - 260, y: more.anchor.y + more.anchor.height + 6 }
      : null;

  return (
    <View testID="screen-downloads" style={{ flex: 1, backgroundColor: t.bg }}>
      {bar}
      {tablet ? tabletBody : phoneBody}
      {selectBar}

      {tablet ? (
        <>
          <ContextMenu
            at={menuAt}
            onClose={more.close}
            groups={[[menuItems.select, menuItems.pause], [menuItems.removeAll]]}
          />
          <TabletDialog
            open={confirm !== null}
            onClose={() => setConfirm(null)}
            danger
            title={removeCopy.title}
            body={removeCopy.sub}
            confirm="Remove"
            onConfirm={confirmRemove}
            testID="downloads-confirm"
          />
        </>
      ) : (
        <>
          <DropMenu
            open={menu && android}
            onClose={() => setMenu(false)}
            top={insets.top + 56}
            groups={[[menuItems.select, menuItems.pause], [menuItems.removeAll]]}
          />
          <Sheet
            open={menu && !android}
            onClose={() => setMenu(false)}
            label="Download actions"
            testID="downloads-menu"
          >
            <SheetHeader title="Downloads" onClose={() => setMenu(false)} />
            <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 10 }}>
              <ActionList
                testID="downloads-action"
                items={[menuItems.select, menuItems.pause].map((it) => ({
                  ...it,
                  onPress: () => {
                    setMenu(false);
                    it.onPress();
                  },
                }))}
              />
              <ActionList
                testID="downloads-action"
                items={[
                  {
                    ...menuItems.removeAll,
                    onPress: () => {
                      setMenu(false);
                      handoff(() => setConfirm('all'));
                    },
                  },
                ]}
              />
            </View>
          </Sheet>
          <Sheet
            open={confirm !== null}
            onClose={() => setConfirm(null)}
            label="Remove downloads"
            testID="downloads-confirm"
          >
            <SheetHeader
              title={removeCopy.title}
              sub={removeCopy.sub}
              onClose={() => setConfirm(null)}
            />
            <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
              <Button
                testID="downloads-confirm-remove"
                label={`Remove from ${dev}`}
                variant="danger"
                size="lg"
                onPress={confirmRemove}
              />
            </View>
          </Sheet>
        </>
      )}
    </View>
  );
}

function CellularNotice({
  waiting,
  cell,
  onAllow,
}: {
  waiting: number;
  cell: string;
  onAllow: () => void;
}) {
  const t = useTokens();
  return (
    <View
      testID="downloads-cellular"
      style={{
        marginTop: 16,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        padding: 14,
      }}
    >
      <View style={{ paddingTop: 2 }}>
        <WifiOff size={18} color={t.warn} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={{
            fontFamily: fonts.sans.regular,
            fontSize: 13.5,
            lineHeight: 19,
            color: t.textMuted,
          }}
        >
          <Text style={{ fontFamily: fonts.sans.semibold, color: t.text }}>{`On ${cell}. `}</Text>
          {waiting > 0
            ? `${waiting} ${waiting === 1 ? 'download is' : 'downloads are'} waiting for Wi-Fi.`
            : 'New downloads wait for Wi-Fi.'}
        </Text>
        <Pressable
          testID="downloads-cellular-allow"
          accessibilityRole="button"
          onPress={onAllow}
          style={{ marginTop: 8, minHeight: 32, justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13.5, color: t.primary }}>
            {`Download over ${cell} now`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
