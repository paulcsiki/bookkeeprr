import { useEffect, useMemo, useState } from 'react';
import { clearSeriesRename, useRenamePrompt } from '@/state/renamePromptStore';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, CloudOff, MoreHorizontal, MoreVertical } from 'lucide-react-native';
import {
  BarIconButton,
  ContextMenu,
  EmptyState,
  PushBar,
  SaveBar,
  Segmented,
  Skeleton,
  toast,
  useBottomClearance,
  useDeviceName,
  useKitPlatform,
  useTabBarInset,
  type MenuItem,
  type SegmentedOption,
} from '@/components/kit';
import { useSeries } from '@/api/hooks';
import {
  unitKey,
  useRefreshWhenNewlyOwned,
  useSeriesAcquisition,
} from '@/api/hooks/useSeriesAcquisition';
import { useContinueReading } from '@/api/hooks/useContinueReading';
import { useBookSeries, useBookSeriesMemberMap } from '@/api/hooks/useBookSeries';
import {
  useRefreshMetadata,
  useRefreshAfterHydration,
  useSeriesChapters,
  useSetVolumeRead,
} from '@/api/hooks/useSeriesDetail';
import type { SeriesChapter, SeriesDetail, Volume } from '@/api/schemas';
import { useAuth } from '@/auth/AuthContext';
import { MoveToGroupSheet } from '@/features/library/groups/MoveToGroupSheet';
import { offlineReaderParams, useOfflineLibrarySeries } from '@/features/system/offlineContent';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { OfflineSection } from '@/features/system/OfflineSection';
import { downloadReadable, type DownloadActionResult } from '@/state/readerDownloadsStore';
import { settleDownloads } from '@/features/downloads/offlineSupport';
import { useLayout } from '@/responsive/useLayout';
import { FoldSplit } from '@/responsive/FoldSplit';
import { useSectionsScroll } from './scrollPlace';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { AppTabsParamList, LibraryStackParamList } from '@/navigation/types';
import { openActivityForSeries } from '@/navigation/openSeriesInLibrary';
import { openSettingsPage } from '@/navigation/openSettingsPage';
import { apiErrorMessage } from '@/api/error-message';
import { useRunReplay } from '@/api/hooks/useMatcherActions';
import { Hero } from './Hero';
import { OverviewTab } from './OverviewTab';
import { VolumesTab } from './VolumesTab';
import { ChaptersTab } from './ChaptersTab';
import { SettingsTab, useSeriesSettingsForm } from './SettingsTab';
import { ReleasesSheet } from './ReleasesSheet';
import { RerouteSheet, type RerouteSource } from './RerouteSheet';
import {
  ChapterSheet,
  DeleteSheet,
  DownloadSheet,
  MagnetSheet,
  MODAL_HANDOFF_MS,
  MoreMenu,
  OrganizeSheet,
  VolumeSheet,
  moreGroups,
  type DownloadChoice,
} from './sheets';
import {
  applyAcquisition,
  buildReadCta,
  chapterDownloadChoices,
  focusLabel,
  focusQuery,
  granularityOf,
  holdings,
  isSingleItem,
  volumeFiles,
  chapterFiles,
  sortedVolumes,
  unitLabel,
  unitsFor,
  volumeState,
} from './model';
import { useIsAdmin } from './parts';
import { TabletTabs } from './tablet/TabletTabs';
import { chapterMenu, downloadMenu, volumeMenu } from './tablet/menus';
import type { PressPoint } from './VolumesTab';

export type SeriesTab = 'overview' | 'volumes' | 'chapters' | 'settings';
type SheetKind = 'more' | 'releases' | 'magnet' | 'organize' | 'delete' | 'download' | 'move';

type Nav = NativeStackNavigationProp<LibraryStackParamList>;

/** Scroll offset after which the hero has gone and the bar shows the title. */
const HERO_SCROLL = 150;

/**
 * The series detail screen (approved MagicPath "Mobile - Series detail").
 * Pushed screen with a real nav bar (kit `PushBar`), hero, Overview /
 * Volumes / Chapters / Settings tabs and the action sheets.
 */
export function SeriesDetailScreen({
  seriesId,
  initialTab = 'overview',
}: {
  seriesId: number;
  initialTab?: SeriesTab;
}) {
  const navigation = useNavigation<Nav>();
  const t = useTokens();
  const q = useSeries(seriesId);
  const online = useIsOnline();
  const offlineRow = useOfflineLibrarySeries().find((r) => r.seriesId === seriesId) ?? null;
  const back = () => navigation.goBack();

  if (online && q.isLoading) {
    return (
      <View testID="screen-series-loading" style={{ flex: 1, backgroundColor: t.bg }}>
        <PushBar backLabel="Library" onBack={back} title="" scrolled={false} />
        <View style={{ paddingHorizontal: 20, paddingTop: 8 }} accessibilityState={{ busy: true }}>
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <Skeleton width={118} height={177} />
            <View style={{ flex: 1, justifyContent: 'flex-end', gap: 8 }}>
              <Skeleton width={80} height={12} />
              <Skeleton height={24} />
              <Skeleton width="66%" height={16} />
            </View>
          </View>
          <Skeleton height={32} style={{ marginTop: 16 }} />
          <Skeleton height={68} style={{ marginTop: 16, borderRadius: 16 }} />
          <Skeleton height={96} style={{ marginTop: 24 }} />
        </View>
      </View>
    );
  }

  if (!q.data) {
    if (!online) {
      const volumes = offlineRow?.items ?? [];
      return (
        <View testID="screen-series-overview" style={{ flex: 1, backgroundColor: t.bg }}>
          <PushBar backLabel="Library" onBack={back} title={offlineRow?.title ?? ''} scrolled />
          <ScrollView>
            <OfflineSection
              title={offlineRow?.title ?? 'Offline'}
              sub={
                volumes.length > 0
                  ? 'Showing your downloaded volumes. Reconnect for full series details.'
                  : 'No downloaded volumes for this title. Download them while online to read offline.'
              }
            />
            {volumes.map((v) => (
              <Pressable
                key={v.readableKey}
                testID={`offline-vol-${v.readableKey}`}
                accessibilityRole="button"
                onPress={() =>
                  navigation.navigate('Reader', {
                    ...offlineReaderParams(v.readableKey),
                    coverUrl: offlineRow?.coverUrl ?? null,
                    title: offlineRow?.title,
                    contentType: offlineRow?.contentType,
                  })
                }
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  marginHorizontal: 20,
                  paddingVertical: 14,
                  borderBottomWidth: 1,
                  borderBottomColor: t.border,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}
                >
                  {v.title}
                </Text>
                <ChevronRight size={16} color={t.textMuted} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      );
    }
    return (
      <View testID="screen-series-error" style={{ flex: 1, backgroundColor: t.bg }}>
        <PushBar backLabel="Library" onBack={back} title="" scrolled={false} />
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState
            layout="screen"
            variant="err"
            icon={CloudOff}
            title="Couldn’t load this title"
            body="We couldn’t reach the server. Check your connection and try again."
            actionLabel="Try again"
            onAction={() => void q.refetch()}
          />
        </View>
      </View>
    );
  }

  return (
    <LoadedSeries
      s={q.data}
      initialTab={initialTab}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
    />
  );
}

function LoadedSeries({
  s,
  initialTab,
  refreshing,
  onRefresh,
}: {
  s: SeriesDetail;
  initialTab: SeriesTab;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const navigation = useNavigation<Nav>();
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // iOS: the floating glass tab bar (and mini player) cover the bottom edge.
  const scrollBottom = useBottomClearance(120 + insets.bottom);
  const heroBottom = useBottomClearance(48);
  const shellOverlay = useTabBarInset()?.overlay ?? 0;
  const layout = useLayout();
  const tablet = layout.isTablet;
  const device = useDeviceName();
  const android = useKitPlatform() === 'android';
  const admin = useIsAdmin();
  const { gate, online } = useOnlineGate();
  const { state } = useAuth();
  const creds = state.status === 'authenticated' ? state.creds : null;
  const serverUrl = creds?.serverUrl ?? '';

  const single = isSingleItem(s);
  const gran = granularityOf(s);
  const u = unitsFor(s.contentType);
  const chaptersQ = useSeriesChapters(s.id, !single);
  const chapters = chaptersQ.data ?? [];
  const hold = holdings(s, single, chaptersQ.data);
  // Live acquisition overlay: undefined on a 404 or older server, so the tiles
  // fall back to the static detail.
  const acquisitionQ = useSeriesAcquisition(s.id);
  const acquisition = acquisitionQ.data;
  const liveVolumes = useMemo(
    () =>
      applyAcquisition(
        s.volumesList,
        acquisition && {
          ...acquisition,
          units: acquisition.units.filter((u) => u.kind === 'volume'),
        },
        (v) => volumeState(v) === 'owned',
      ),
    [s.volumesList, acquisition],
  );
  const liveChapters = useMemo(
    () =>
      applyAcquisition(
        chapters,
        acquisition && {
          ...acquisition,
          units: acquisition.units.filter((u) => u.kind === 'chapter'),
        },
        (c) => c.present,
      ),
    [chapters, acquisition],
  );
  const ownedKeys = useMemo(
    () =>
      new Set([
        ...s.volumesList
          .filter((v) => volumeState(v) === 'owned')
          .map((v) => unitKey('volume', v.id)),
        ...chapters.filter((c) => c.present).map((c) => unitKey('chapter', c.id)),
      ]),
    [s.volumesList, chapters],
  );
  useRefreshWhenNewlyOwned(s.id, acquisition, ownedKeys);
  const openActivity = () => {
    // Activity lives in the Home stack; the filter clears itself on blur.
    const tabs = navigation.getParent<NavigationProp<AppTabsParamList>>();
    if (tabs) openActivityForSeries(tabs, { seriesId: String(s.id), seriesTitle: s.title });
  };
  const { data: continueData } = useContinueReading();
  const cta = buildReadCta(s, single, continueData?.items, chaptersQ.data);
  const hydrating = s.hydrating === true;
  useRefreshAfterHydration(s.id, hydrating);

  // Collection membership (book series), for the "Part of a collection" card.
  const { memberMap, bookSeriesList } = useBookSeriesMemberMap();
  const bsId = memberMap.get(s.id) ?? null;
  const bsSummary = bsId !== null ? (bookSeriesList.find((b) => b.id === bsId) ?? null) : null;
  const bsDetail = useBookSeries(bsId ?? undefined);
  const collection = useMemo(() => {
    if (!bsSummary) return null;
    const books = bsDetail.data?.books ?? [];
    const self = books.find((b) => b.seriesId === s.id);
    return {
      summary: bsSummary,
      position: self?.position ?? null,
      total: Math.max(bsSummary.totalBooks ?? 0, books.length, bsSummary.memberCount ?? 0),
    };
  }, [bsSummary, bsDetail.data, s.id]);

  const tabs: SegmentedOption<SeriesTab>[] = [
    { value: 'overview', label: 'Overview', testID: 'btn-overview' },
  ];
  if (!single && gran === 'volume') {
    tabs.push({
      value: 'volumes',
      label: `${u.tab} ${s.volumesList.length}`,
      testID: 'btn-volumes',
    });
  }
  if (!single && (gran === 'chapter' || chapters.length > 0)) {
    tabs.push({ value: 'chapters', label: `Chapters ${chapters.length}`, testID: 'btn-chapters' });
  }
  if (admin) tabs.push({ value: 'settings', label: 'Settings', testID: 'btn-settings-tab' });
  const [tab, setTab] = useState<SeriesTab>(initialTab);
  const activeTab = tabs.some((x) => x.value === tab) ? tab : 'overview';

  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [vol, setVol] = useState<Volume | null>(null);
  const [chap, setChap] = useState<SeriesChapter | null>(null);
  // Admin: the unit whose file(s) the re-route sheet moves.
  const [reroute, setReroute] = useState<RerouteSource | null>(null);
  // Tablet: one press-point context menu serves More, Download and volume taps.
  const [ctx, setCtx] = useState<{ at: PressPoint; title?: string; groups: MenuItem[][] } | null>(
    null,
  );
  const [focus, setFocus] = useState({ label: '', query: s.title });
  const [nonce, setNonce] = useState(0);
  const open = (k: SheetKind) => {
    setNonce((n) => n + 1);
    setSheet(k);
  };
  const close = () => setSheet(null);
  // The "Rename files" toast asked for this series' rename preview.
  const renameRequested = useRenamePrompt((r) => r.seriesId === s.id);
  useEffect(() => {
    if (!renameRequested) return;
    clearSeriesRename();
    if (admin) open('organize');
  }, [renameRequested, admin]);

  const [scrolled, setScrolled] = useState(false);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = e.nativeEvent.contentOffset.y > HERO_SCROLL;
    setScrolled((p) => (p === next ? p : next));
  };

  // A press-point menu is anchored to a point that a fold moves: close it.
  useEffect(() => {
    setCtx(null);
  }, [layout.class]);
  // The sections scroll survives a fold (one scroll on the phone, a pane unfolded).
  const sectionsScroll = useSectionsScroll(tablet && layout.twoPane);

  const form = useSeriesSettingsForm(s);
  const refresh = useRefreshMetadata(s.id);
  const runReplay = useRunReplay();
  const setVolumeRead = useSetVolumeRead(s.id, s.contentType);

  /* ---------- actions ---------- */

  // Cover / title / type let the reader's loading screen show the blurred cover.
  const read = (params: { volumeId?: string; fileId?: string; unit?: 'chapter' }) =>
    navigation.navigate('Reader', {
      ...params,
      coverUrl: s.coverUrl,
      title: s.title,
      contentType: s.contentType,
    });

  const find = gate((label: string, query: string) => {
    setFocus({ label, query });
    open('releases');
  });
  const findAll = () =>
    find(
      single
        ? s.title
        : gran === 'chapter'
          ? 'every missing chapter'
          : `every missing ${u.one.toLowerCase()}`,
      s.title,
    );
  const findVolume = (v: Volume) =>
    find(
      focusLabel(s.contentType, 'volume', String(v.number)),
      focusQuery(s.title, s.contentType, 'volume', String(v.number)),
    );
  const findChapter = (c: SeriesChapter) =>
    find(
      focusLabel(s.contentType, 'chapter', c.number),
      focusQuery(s.title, s.contentType, 'chapter', c.number),
    );

  const owned = sortedVolumes(s.volumesList).filter(
    (v) => volumeState(v) === 'owned' && v.libraryFileId != null,
  );
  const readableKey = (v: Volume): string =>
    s.contentType === 'audio' ? `audio:vol:${v.id}` : `page:file:${v.libraryFileId}`;
  const startChapterDownloads = (cs: SeriesChapter[]) => {
    if (!creds) return;
    const pending: Promise<DownloadActionResult>[] = [];
    for (const c of cs) {
      if (c.fileId == null) continue;
      pending.push(
        downloadReadable(`page:file:${c.fileId}`, {
          title: `${s.title} Ch. ${c.number}`,
          contentType: s.contentType,
          coverUrl: s.coverUrl,
          seriesName: s.title,
          seriesId: s.id,
          volumeLabel: `Ch. ${c.number}`,
          serverUrl: creds.serverUrl,
          token: creds.token,
        }),
      );
    }
    void settleDownloads(pending);
    toast({
      message: cs.length === 1 ? 'Downloading for offline' : `Downloading ${cs.length} chapters`,
      sub: `Find them under Downloads on ${device}.`,
    });
  };
  const startDownloads = (vs: Volume[], cs?: SeriesChapter[]) => {
    if (cs && cs.length > 0) return startChapterDownloads(cs);
    if (!creds || vs.length === 0) return;
    const pending: Promise<DownloadActionResult>[] = [];
    for (const v of vs) {
      pending.push(
        downloadReadable(readableKey(v), {
          title: single ? s.title : `${s.title} ${unitLabel(s.contentType, String(v.number))}`,
          contentType: s.contentType,
          coverUrl: v.coverUrl ?? s.coverUrl,
          seriesName: s.title,
          seriesId: s.id,
          ...(single ? {} : { volumeLabel: unitLabel(s.contentType, String(v.number)) }),
          serverUrl: creds.serverUrl,
          token: creds.token,
        }),
      );
    }
    void settleDownloads(pending, u);
    toast({
      message: vs.length === 1 ? 'Downloading for offline' : `Downloading ${vs.length} ${u.many}`,
      sub: `Find them under Downloads on ${device}.`,
    });
  };
  // A manga / comic with only chapter files downloads its chapters.
  const chapterChoices =
    !single && owned.length === 0 && (s.contentType === 'manga' || s.contentType === 'comic')
      ? chapterDownloadChoices(chapters).map((c) => ({ ...c, volumes: [] }))
      : [];
  const downloadChoices: DownloadChoice[] =
    chapterChoices.length > 0
      ? chapterChoices
      : single
        ? owned.slice(0, 1).map((v) => ({ label: s.title, hint: undefined, volumes: [v] }))
        : [
            ...(owned.filter((v) => v.read !== 'finished').length > 0
              ? [
                  {
                    label: 'Next 3 unread',
                    volumes: owned.filter((v) => v.read !== 'finished').slice(0, 3),
                  },
                ]
              : []),
            {
              label: 'Everything on disk',
              hint: `${owned.length} ${owned.length === 1 ? u.one.toLowerCase() : u.many}`,
              volumes: owned,
            },
          ].filter((c) => c.volumes.length > 0);

  const pointOf = (e: GestureResponderEvent): PressPoint => ({
    x: e.nativeEvent.pageX - 130,
    y: e.nativeEvent.pageY + 14,
  });
  const openDownloadMenu = (at: PressPoint) => {
    const m = downloadMenu(downloadChoices, device, (c) => startDownloads(c.volumes, c.chapters));
    setCtx({ at, ...m });
  };
  // Re-route (Move file): every volume-level file of the unit, oldest first;
  // older servers only name the first one.
  const volumeSource = (v: Volume): RerouteSource => ({
    kind: 'volume',
    number: String(v.number),
    volumeId: v.id,
    files: volumeFiles(v),
  });
  const chapterSource = (c: SeriesChapter): RerouteSource => ({
    kind: 'chapter',
    number: c.number,
    files: chapterFiles(c),
  });
  // Opened from a closing sheet or menu: wait for it to leave (iOS).
  const openReroute = (src: RerouteSource) => {
    if (src.files.length === 0) return;
    setTimeout(() => setReroute(src), MODAL_HANDOFF_MS);
  };
  const readChapter = (c: SeriesChapter) =>
    c.fileId != null && read({ fileId: String(c.fileId), unit: 'chapter' });
  const chapterActions = (c: SeriesChapter, e?: GestureResponderEvent) => {
    if (tablet && e) {
      setCtx({
        at: pointOf(e),
        ...chapterMenu(c, s, {
          onRead: readChapter,
          ...(chapterFiles(c).length > 0
            ? { onMove: (x: SeriesChapter) => openReroute(chapterSource(x)) }
            : {}),
          online,
        }),
      });
    } else setChap(c);
  };

  const openVolumeMenu = (v: Volume, at: PressPoint) => {
    const live = liveVolumes.find((x) => x.id === v.id) ?? v;
    const m = volumeMenu(live, s, device, {
      onRead: (x) => {
        const p = volumeReaderParams(s, x);
        if (p) read(p);
      },
      onToggleRead: (x) =>
        setVolumeRead.mutate(
          { volumeId: x.id, fileId: x.libraryFileId ?? null, read: x.read !== 'finished' },
          {
            onSuccess: () =>
              toast({ message: x.read === 'finished' ? 'Marked as unread' : 'Marked as read' }),
            onError: () => toast({ message: "Couldn't save the read mark", tone: 'err' }),
          },
        ),
      onDownload: (x) => startDownloads([x]),
      onFind: findVolume,
      onOpenActivity: openActivity,
      ...(admin && volumeFiles(v).length > 0
        ? { onMove: (x: Volume) => openReroute(volumeSource(x)), online }
        : {}),
    });
    setCtx({ at, ...m });
  };

  // Admin: re-score this series' past releases against the current matcher
  // settings (web's per-series "Replay matcher"), then open the run.
  function replayMatcher() {
    runReplay.mutate(
      { windowDays: 90, seriesId: s.id },
      {
        onSuccess: (r) => {
          toast({
            message: r.alreadyRunning
              ? 'A replay is already running'
              : r.runId !== null
                ? `Replay #${r.runId} started`
                : 'Replay started',
            tone: r.alreadyRunning ? 'info' : 'ok',
          });
          const tabs = navigation.getParent<NavigationProp<AppTabsParamList>>();
          if (r.runId !== null && tabs) openSettingsPage(tabs, 'MatcherRun', { runId: r.runId });
        },
        onError: (e) =>
          toast({ message: apiErrorMessage(e, "Couldn't start the replay."), tone: 'err' }),
      },
    );
  }

  const groups = moreGroups({
    device,
    single,
    admin,
    nothing: hold.nothing,
    onDownload: () => open('download'),
    onSearch: () => findAll(),
    onMagnet: gate(() => open('magnet')),
    onOrganize: gate(() => open('organize')),
    onRefresh: gate(() =>
      refresh.mutate(undefined, {
        onSuccess: () => toast({ message: 'Metadata refresh queued' }),
        onError: () => toast({ message: "Couldn't queue a metadata refresh", tone: 'err' }),
      }),
    ),
    onSettings: () => setTab('settings'),
    onDelete: gate(() => open('delete')),
    onReplay: gate(replayMatcher),
  });

  /* ---------- layout ---------- */

  const tabBar = (
    <View
      style={{
        paddingHorizontal: tablet && android ? 0 : 20,
        paddingVertical: 10,
        backgroundColor: t.bg,
      }}
    >
      {tablet ? (
        <TabletTabs value={activeTab} onChange={setTab} options={tabs} />
      ) : (
        <Segmented
          size="sm"
          label="Sections"
          testID="series-tabs"
          value={activeTab}
          onChange={setTab}
          options={tabs}
        />
      )}
    </View>
  );

  const body = (
    <View style={{ paddingBottom: 24 }}>
      {activeTab === 'overview' ? (
        <OverviewTab
          s={s}
          admin={admin}
          collection={collection}
          onOpenCollection={() =>
            bsId !== null && navigation.navigate('BookSeriesDetail', { bookSeriesId: String(bsId) })
          }
          onOpenToc={(fileId) => read({ fileId: String(fileId) })}
        />
      ) : null}
      {activeTab === 'volumes' ? (
        <VolumesTab
          s={s}
          volumes={liveVolumes}
          admin={admin}
          serverUrl={serverUrl}
          loose={chapters.filter((c) => c.loose)}
          acquisition={acquisition}
          onOpenActivity={openActivity}
          fluid={tablet}
          onVolume={(v, at) => (tablet && at ? openVolumeMenu(v, at) : setVol(v))}
          onFind={findVolume}
          onFindAll={findAll}
          onReadChapter={(c) =>
            c.fileId != null && read({ fileId: String(c.fileId), unit: 'chapter' })
          }
        />
      ) : null}
      {activeTab === 'chapters' ? (
        <ChaptersTab
          s={s}
          admin={admin}
          chapters={liveChapters}
          acquisition={acquisition}
          onOpenActivity={openActivity}
          loading={chaptersQ.isLoading}
          error={chaptersQ.isError}
          onRetry={() => void chaptersQ.refetch()}
          onRead={(c) => c.fileId != null && read({ fileId: String(c.fileId), unit: 'chapter' })}
          onFind={findChapter}
          onChapterActions={admin ? chapterActions : undefined}
        />
      ) : null}
      {activeTab === 'settings' && admin ? (
        <SettingsTab
          s={s}
          form={form}
          onMoveGroup={gate(() => open('move'))}
          onDelete={gate(() => open('delete'))}
        />
      ) : null}
    </View>
  );

  const hero = (
    <Hero
      s={s}
      single={single}
      hold={hold}
      cta={cta}
      hydrating={hydrating}
      variant={tablet ? (layout.twoPane ? 'column' : 'row') : undefined}
      acquisition={acquisition?.counts}
      onOpenActivity={openActivity}
      onRead={() => cta && read(cta.params)}
      onFind={findAll}
      onDownload={(e) => (tablet ? openDownloadMenu(pointOf(e)) : open('download'))}
    />
  );

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => {
        onRefresh();
        // Chapter rows live in their own query; pull-to-refresh covers them too.
        if (!single) void chaptersQ.refetch();
      }}
      tintColor={t.primary}
      colors={[t.primary]}
    />
  );

  const more =
    groups.length > 0 ? (
      <BarIconButton
        testID="btn-series-more"
        icon={android ? MoreVertical : MoreHorizontal}
        label="More actions"
        onPress={() =>
          tablet
            ? setCtx({
                at: { x: layout.width - 280, y: insets.top + 64 },
                title: s.title,
                // Items open sheets and dialogs: wait for the menu to leave (iOS).
                groups: groups.map((g) =>
                  g.map((it) => ({
                    ...it,
                    onPress: () => setTimeout(it.onPress, MODAL_HANDOFF_MS),
                  })),
                ),
              })
            : open('more')
        }
      />
    ) : null;

  const sectionsPane = (
    <ScrollView
      ref={sectionsScroll.ref}
      testID="series-scroll"
      onScroll={sectionsScroll.onScroll}
      onContentSizeChange={sectionsScroll.onContentSizeChange}
      scrollEventThrottle={32}
      showsVerticalScrollIndicator={false}
      stickyHeaderIndices={[0]}
      refreshControl={refreshControl}
      contentContainerStyle={{ paddingBottom: scrollBottom }}
    >
      {tabBar}
      {body}
    </ScrollView>
  );

  const saveBar =
    activeTab === 'settings' && form.dirty ? (
      <View
        style={{
          position: 'absolute',
          left: 12,
          right: 12,
          bottom: (shellOverlay > 0 ? shellOverlay : insets.bottom) + 12,
        }}
      >
        <SaveBar
          dirty={form.dirty}
          error={form.error}
          saving={form.saving}
          onDiscard={form.discard}
          onSave={form.save}
        />
      </View>
    ) : null;

  return (
    <View testID="screen-series-overview" style={{ flex: 1, backgroundColor: t.bg }}>
      <PushBar
        backLabel="Library"
        onBack={() => navigation.goBack()}
        title={s.title}
        scrolled={tablet && layout.twoPane ? true : scrolled}
        actions={more}
      />
      {tablet && layout.twoPane ? (
        // Two panes: a sticky identity column beside the tabbed content, which
        // scrolls on its own with the tabs stuck to its top. Unfolded foldables
        // cut the panes exactly at the fold (identity left, sections right).
        layout.splitAtFold ? (
          <FoldSplit
            testID="series-split"
            divider={false}
            left={
              <ScrollView
                testID="series-identity-scroll"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                  paddingLeft: 32,
                  paddingRight: 16,
                  paddingTop: 8,
                  paddingBottom: heroBottom,
                }}
              >
                {hero}
              </ScrollView>
            }
            right={sectionsPane}
          />
        ) : (
          <View testID="series-split" style={{ flex: 1, alignItems: 'center' }}>
            <View style={{ flex: 1, flexDirection: 'row', width: '100%', maxWidth: 1180 }}>
              <View testID="series-split-left" style={{ width: 364, minWidth: 0 }}>
                <ScrollView
                  testID="series-identity-scroll"
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{
                    paddingHorizontal: 32,
                    paddingTop: 8,
                    paddingBottom: heroBottom,
                  }}
                >
                  {hero}
                </ScrollView>
              </View>
              <View testID="series-split-right" style={{ flex: 1, minWidth: 0 }}>
                {sectionsPane}
              </View>
            </View>
          </View>
        )
      ) : (
        <ScrollView
          ref={sectionsScroll.ref}
          testID="series-scroll"
          onScroll={(e) => {
            onScroll(e);
            sectionsScroll.onScroll(e);
          }}
          onContentSizeChange={sectionsScroll.onContentSizeChange}
          scrollEventThrottle={32}
          showsVerticalScrollIndicator={false}
          stickyHeaderIndices={[1]}
          refreshControl={refreshControl}
          contentContainerStyle={{
            paddingTop: 8,
            paddingBottom: scrollBottom,
            alignItems: tablet ? 'center' : undefined,
          }}
        >
          <View
            style={tablet ? { width: '100%', maxWidth: 760, paddingHorizontal: 24 } : undefined}
          >
            {hero}
          </View>
          <View
            testID="series-tabs-wrap"
            onLayout={sectionsScroll.onTabsLayout}
            style={tablet ? { width: '100%', maxWidth: 760 } : { marginTop: 12 }}
          >
            {tabBar}
          </View>
          <View style={tablet ? { width: '100%', maxWidth: 760 } : undefined}>{body}</View>
        </ScrollView>
      )}
      {saveBar}

      <ContextMenu
        at={ctx?.at ?? null}
        title={ctx?.title}
        groups={ctx?.groups ?? []}
        onClose={() => setCtx(null)}
      />
      <MoreMenu open={sheet === 'more'} onClose={close} title={s.title} groups={groups} />
      <ReleasesSheet
        key={`r${nonce}`}
        open={sheet === 'releases'}
        onClose={close}
        seriesId={s.id}
        contentType={s.contentType}
        title={s.title}
        focus={focus.label}
        query={focus.query}
        onViewDownloads={openActivity}
      />
      <MagnetSheet
        key={`m${nonce}`}
        open={sheet === 'magnet'}
        onClose={close}
        seriesId={s.id}
        onDone={() => {
          close();
          toast({ message: 'Magnet added', sub: 'The download will show up in Activity.' });
        }}
        onViewDownloads={openActivity}
      />
      <OrganizeSheet
        key={`o${nonce}`}
        open={sheet === 'organize'}
        onClose={close}
        seriesId={s.id}
        onDone={(renamed, errors) => {
          close();
          toast(
            renamed < 0
              ? { message: "Couldn't organize the files", tone: 'err' }
              : errors > 0
                ? { message: `Renamed ${renamed}, ${errors} failed`, tone: 'err' }
                : { message: `Renamed ${renamed} ${renamed === 1 ? 'item' : 'items'}` },
          );
        }}
      />
      <DeleteSheet
        key={`d${nonce}`}
        open={sheet === 'delete'}
        onClose={close}
        s={s}
        onDeleted={(files) => {
          close();
          toast({ message: `Deleted "${s.title}"`, sub: files ? 'Files removed.' : 'Files kept.' });
          navigation.goBack();
        }}
      />
      <DownloadSheet
        open={sheet === 'download'}
        onClose={close}
        choices={downloadChoices}
        onPick={(c) => {
          close();
          startDownloads(c.volumes, c.chapters);
        }}
      />
      <VolumeSheet
        v={vol ? (liveVolumes.find((x) => x.id === vol.id) ?? vol) : null}
        s={s}
        onClose={() => setVol(null)}
        onRead={(v) => {
          setVol(null);
          const p = volumeReaderParams(s, v);
          if (p) setTimeout(() => read(p), MODAL_HANDOFF_MS);
        }}
        onToggleRead={(v) => {
          setVol(null);
          setVolumeRead.mutate(
            { volumeId: v.id, fileId: v.libraryFileId ?? null, read: v.read !== 'finished' },
            {
              onSuccess: () =>
                toast({ message: v.read === 'finished' ? 'Marked as unread' : 'Marked as read' }),
              onError: () => toast({ message: "Couldn't save the read mark", tone: 'err' }),
            },
          );
        }}
        onDownload={(v) => {
          setVol(null);
          startDownloads([v]);
        }}
        // Hidden (not a silent no-op) when the unit has no file of its own,
        // e.g. a volume owned only through chapter files.
        onMove={
          admin && vol && volumeFiles(vol).length > 0
            ? (v) => {
                setVol(null);
                openReroute(volumeSource(v));
              }
            : undefined
        }
        online={online}
      />
      <ChapterSheet
        c={chap}
        s={s}
        onClose={() => setChap(null)}
        onRead={(c) => {
          setChap(null);
          setTimeout(() => readChapter(c), MODAL_HANDOFF_MS);
        }}
        // Hidden for a chapter held only inside a volume file (no file of its own).
        onMove={
          admin && chap && chapterFiles(chap).length > 0
            ? (c) => {
                setChap(null);
                openReroute(chapterSource(c));
              }
            : undefined
        }
        online={online}
      />
      {admin ? (
        <RerouteSheet
          s={s}
          source={reroute}
          onClose={() => setReroute(null)}
          onGone={() => {
            onRefresh();
            if (!single) void chaptersQ.refetch();
          }}
        />
      ) : null}
      {sheet === 'move' ? (
        <MoveToGroupSheet
          series={{ id: s.id, title: s.title, coverUrl: s.coverUrl, groupId: s.groupId }}
          visible
          onClose={close}
        />
      ) : null}
    </View>
  );
}

function volumeReaderParams(
  s: SeriesDetail,
  v: Volume,
): { volumeId?: string; fileId?: string } | null {
  if (v.libraryFileId == null) return null;
  return s.contentType === 'audio'
    ? { volumeId: String(v.id) }
    : { fileId: String(v.libraryFileId) };
}
