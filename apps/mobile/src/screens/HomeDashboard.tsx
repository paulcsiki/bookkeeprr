import { useCallback, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  CalendarDays,
  Clock,
  CloudOff,
  Flame,
  Link2,
  SlidersHorizontal,
  X,
} from 'lucide-react-native';
import {
  ActivityButton,
  Avatar,
  Banner,
  EmptyState,
  InfoChip,
  OfflineBanner,
  Screen,
  SearchBarButton,
  Segmented,
  toast,
  useDeviceName,
  useKitPlatform,
} from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useScrollKeep } from '@/responsive/useScrollKeep';
import { useAuth } from '@/auth/AuthContext';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useDashboard, type DashboardRange } from '@/api/hooks/useDashboard';
import { useDashboardPrefs, useSetDashboardPrefs } from '@/api/hooks/useDashboardPrefs';
import { useContinueReading } from '@/api/hooks/useContinueReading';
import { useDownloadCounts } from '@/api/hooks/useDownloadCounts';
import { useSetReadingGoals } from '@/api/hooks/useReadingGoals';
import { useMe } from '@/api/hooks/useMe';
import type { ReadingGoals, WidgetId } from '@/api/schemas';
import { useProfile } from '@/state/profileStore';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { useHomeUpdateRow } from '@/features/updates/HomeUpdateRow';
import { linksBannerCopy, useSuwayomiLinksBanner } from '@/features/suwayomi/linksBanner';
import { DownloadedRail } from '@/features/library/DownloadedRail';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { useOfflineHomeItems, offlineReaderParams } from '@/features/system/offlineContent';
import type { OfflineItem } from '@/features/reader/lib/useOfflineDownloads';
import {
  PERIOD_OPTIONS,
  PERIOD_WIDGETS,
  dateEyebrow,
  firstName,
  greeting,
  mergePrefs,
  minsLabel,
  mondayIndex,
  visibleWidgets,
} from '@/features/dashboard/model';
import { ContinueReadingSection, inProgress } from '@/features/dashboard/widgets/ContinueWidget';
import {
  FormatWidget,
  PersonalWidget,
  ServerWidget,
} from '@/features/dashboard/widgets/StatsWidgets';
import { GoalsWidget } from '@/features/dashboard/widgets/GoalsWidget';
import { FeedWidget, LeaderboardWidget } from '@/features/dashboard/widgets/HouseholdWidgets';
import { RecentWidget, ReleasesWidget } from '@/features/dashboard/widgets/LibraryWidgets';
import { HomeSkeleton } from '@/features/dashboard/widgets/HomeSkeleton';
import { TabletHomeLayout } from '@/features/dashboard/tablet/TabletHomeLayout';
import { CustomizeSheet } from '@/features/dashboard/CustomizeSheet';
import { GoalsSheet } from '@/features/dashboard/GoalsSheet';
import { AccountSheet, type AccountDestination } from '@/features/dashboard/AccountSheet';
import type { AppTabsParamList, HomeStackParamList, RootStackParamList } from '@/navigation/types';
import {
  openLibraryRoot,
  openReaderInLibrary,
  openSeriesInLibrary,
  openSettingsScreen,
} from '@/navigation/openSeriesInLibrary';

type SheetName = 'customize' | 'goals' | 'account' | null;

/**
 * Mobile Home: the approved dashboard design (MagicPath "Mobile - Home").
 * Greeting header with the Activity button, the update row and offline
 * banner, quick chips, the stats period, then the user's widgets in their
 * saved order (prefs shared with the web dashboard) and a Customize button.
 */
export default function HomeDashboard() {
  const t = useTokens();
  const nav = useNavigation<NativeStackNavigationProp<HomeStackParamList>>();
  const tabNav = nav.getParent<NavigationProp<AppTabsParamList>>();
  const android = useKitPlatform() === 'android';
  // Tablets: the shell owns the Activity button and the avatar (pages must not
  // render their own copies).
  const shellOwnsTrailing = useLayout().isTablet;
  const tablet = shellOwnsTrailing;
  const device = useDeviceName();
  // The two layouts below are different components: the scroll position and the
  // sheets (kept in `sheets`, rendered at the same place in both) survive a fold.
  const scrollKeep = useScrollKeep();
  const qc = useQueryClient();
  const { state, signOut } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';

  const [period, setPeriod] = useState<DashboardRange>('week');
  const dash = useDashboard(period);
  const prefsQuery = useDashboardPrefs();
  const savePrefs = useSetDashboardPrefs();
  const saveGoals = useSetReadingGoals();
  const prefs = mergePrefs(prefsQuery.data);
  const online = useIsOnline();
  const { gate, disabledProps } = useOnlineGate();
  const offlineItems = useOfflineHomeItems();
  const cr = useContinueReading();
  const me = useMe();
  const profile = useProfile();
  const [sheet, setSheet] = useState<SheetName>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Activity lives in the header (not a tab): failures in the last day, else
  // active downloads, else idle. Unavailable counts show idle, not stale numbers:
  // offline the query pauses with its last answer cached, which would leave a
  // spinning "downloading" ring for transfers we can't see.
  const countsQuery = useDownloadCounts();
  const counts = countsQuery.isError || !online ? undefined : countsQuery.data;
  const activity = { failed: counts?.failedRecent ?? 0, active: counts?.active ?? 0 };

  // Everything Home shows: dashboard, prefs, continue reading, activity counts.
  // Pull-to-refresh only: returning to the foreground is covered by the query
  // focus refetch (AppState drives focusManager), so a second manual refresh
  // here would send every request twice.
  const refreshAll = useCallback(
    () =>
      Promise.all([
        dash.refetch(),
        prefsQuery.refetch(),
        qc.invalidateQueries({ queryKey: ['continue-reading'] }),
        qc.invalidateQueries({ queryKey: ['downloads', 'counts'] }),
      ]),
    [dash, prefsQuery, qc],
  );
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void refreshAll().finally(() => setRefreshing(false));
  }, [refreshAll]);

  // Navigation.
  const openSeries = (seriesId: number): void => {
    if (tabNav) openSeriesInLibrary(tabNav, seriesId);
  };
  const openLibrary = (setup: () => void): void => {
    const f = useLibraryFilter.getState();
    f.clearFilters();
    setup();
    if (tabNav) openLibraryRoot(tabNav);
  };
  const openDiscover = (): void => {
    tabNav?.navigate('Discover', { screen: 'DiscoverHome' });
  };
  const openSearch = (): void =>
    nav.getParent()?.getParent<NavigationProp<RootStackParamList>>()?.navigate('Search', {
      scope: 'library',
    });
  const openDownloaded = (item: OfflineItem): void => {
    if (tabNav)
      openReaderInLibrary(tabNav, {
        ...offlineReaderParams(item.readableKey),
        coverUrl: item.coverUrl,
        title: item.title,
        contentType: item.contentType,
      });
  };
  const accountNavigate = (to: AccountDestination): void => {
    if (to === 'profile') {
      gate(() => nav.navigate('UserProfile'))();
      return;
    }
    if (!tabNav) return;
    if (to === 'downloads') return openSettingsScreen(tabNav, 'Downloads');
    if (to === 'appearance') return openSettingsScreen(tabNav, 'Appearance');
    gate(() => openSettingsScreen(tabNav, to === 'account' ? 'MobAccount' : 'MobPairDevice'))();
  };
  const confirmSignOut = (): void =>
    Alert.alert('Sign out of bookkeeprr?', "You'll need to sign in again on this device.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  const updateRow = useHomeUpdateRow(() => {
    if (tabNav) openSettingsScreen(tabNav, 'VersionHistory');
  });

  // Identity: the cached profile is offline-safe; the dashboard's name is a
  // last resort for a brand-new install.
  const d = dash.data;
  const displayName = profile.displayName ?? profile.username ?? d?.greetingName ?? null;
  const name = firstName(displayName);
  const youId = profile.id ?? me.data?.id ?? null;
  const isAdmin = me.data?.role === 'admin';
  const now = new Date();
  // Admins: Suwayomi links waiting for a decision (dismissed for the session).
  const links = useSuwayomiLinksBanner(isAdmin);
  const linksRow =
    links.visible && online ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <View style={{ flex: 1 }}>
          <Banner
            tone="warn"
            icon={Link2}
            action={{
              label: 'Review',
              onPress: () => tabNav && openSettingsScreen(tabNav, 'SuwayomiLinks'),
            }}
            testID="home-suwayomi-links"
          >
            {linksBannerCopy(links.count)}
          </Banner>
        </View>
        <Pressable
          testID="home-suwayomi-links-dismiss"
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={links.dismiss}
          hitSlop={6}
          style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
        >
          <X size={18} color={t.textMuted} />
        </Pressable>
      </View>
    ) : null;

  const avatarButton = (size: number) => (
    <Pressable
      accessibilityLabel="Account"
      accessibilityRole="button"
      onPress={() => setSheet('account')}
      testID="home-avatar-btn"
    >
      <Avatar
        size={size}
        name={displayName ?? 'reader'}
        email={profile.email ?? ''}
        avatarLocalPath={profile.avatarLocalPath}
        testID="home-avatar"
      />
    </Pressable>
  );

  const crItems = cr.data?.items;
  // A paused / unloaded Continue Reading list (offline) is unknown, not empty.
  const continueEmpty = crItems != null && inProgress(crItems).length === 0;
  const loading = !d && dash.isLoading && online;
  const isNew = !!d && continueEmpty && d.personal.current.minutes === 0 && d.recent.length === 0;
  const nextRelease = d?.releases.find((r) => r.soon);
  const weekMinutes = d?.goals.weekMinutesDone ?? 0;
  const streak = d?.goals.streakDays ?? 0;
  const visible = visibleWidgets(prefs);
  const firstPeriodWidget = visible.find((id) => PERIOD_WIDGETS.includes(id));

  const renderWidget = (id: WidgetId): ReactNode => {
    if (id === 'continue') {
      return (
        <ContinueReadingSection
          onOpenSeries={openSeries}
          onSeeAll={() => openLibrary(() => useLibraryFilter.getState().setRead('reading'))}
          onDiscover={openDiscover}
        />
      );
    }
    if (!d) return null;
    switch (id) {
      case 'personal':
        return (
          <PersonalWidget personal={d.personal} period={period} todayIndex={mondayIndex(now)} />
        );
      case 'goals':
        return (
          <GoalsWidget
            goals={d.goals}
            year={now.getFullYear()}
            onEdit={gate(() => setSheet('goals'))}
            editDisabled={disabledProps.disabled}
          />
        );
      case 'leaderboard':
        return (
          <LeaderboardWidget
            leaderboard={d.leaderboard}
            memberCount={d.memberCount}
            period={period}
            youId={youId}
            isAdmin={isAdmin}
            onInvite={gate(() => tabNav && openSettingsScreen(tabNav, 'Users'))}
          />
        );
      case 'format':
        return <FormatWidget format={d.format} period={period} />;
      case 'feed':
        return <FeedWidget feed={d.feed} youId={youId} onSeeAll={() => nav.navigate('Activity')} />;
      case 'releases':
        return (
          <ReleasesWidget
            releases={d.releases}
            onCalendar={gate(() => nav.navigate('Calendar'))}
            calendarDisabled={disabledProps.disabled}
            onOpenSeries={openSeries}
          />
        );
      case 'server':
        return <ServerWidget server={d.server} period={period} />;
      case 'recent':
        return (
          <RecentWidget
            recent={d.recent}
            onOpenSeries={openSeries}
            onSeeAll={() => openLibrary(() => useLibraryFilter.getState().setSort('added_at:desc'))}
          />
        );
      default:
        return null;
    }
  };

  const banner =
    !online || updateRow || linksRow ? (
      <View style={{ gap: 12 }}>
        {linksRow}
        {!online ? (
          <OfflineBanner
            onDownloads={() => tabNav && openSettingsScreen(tabNav, 'Downloads')}
            message={tablet ? `Showing what's saved on ${device}.` : undefined}
          />
        ) : null}
        {updateRow}
      </View>
    ) : undefined;

  const chipText = { fontFamily: fonts.sans.medium, fontSize: 13, color: t.text };
  const chips =
    d && !isNew ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={tablet ? undefined : { marginHorizontal: -20 }}
        contentContainerStyle={tablet ? { gap: 8 } : { gap: 8, paddingHorizontal: 20 }}
      >
        {nextRelease ? (
          <InfoChip
            testID="home-next-release"
            icon={CalendarDays}
            iconColor={t.primary}
            onPress={gate(() => nav.navigate('Calendar'))}
          >
            <Text style={chipText}>
              {`${nextRelease.title} ${nextRelease.detail} `}
              <Text style={{ fontFamily: fonts.sans.regular, color: t.textMuted }}>
                {nextRelease.whenLabel.toLowerCase()}
              </Text>
            </Text>
          </InfoChip>
        ) : null}
        <InfoChip testID="home-week-minutes" icon={Clock}>
          <Text style={chipText}>
            <Text style={{ fontFamily: fonts.mono.medium }}>{minsLabel(weekMinutes)}</Text>
            <Text style={{ fontFamily: fonts.sans.regular, color: t.textMuted }}> this week</Text>
          </Text>
        </InfoChip>
        {streak > 0 ? (
          <InfoChip testID="home-streak" icon={Flame} iconColor={t.warn}>
            <Text style={chipText}>
              <Text style={{ fontFamily: fonts.mono.medium }}>{`${streak}-day`}</Text>
              <Text style={{ fontFamily: fonts.sans.regular, color: t.textMuted }}> streak</Text>
            </Text>
          </InfoChip>
        ) : null}
      </ScrollView>
    ) : undefined;

  const showWidgets = online || !!d;

  const errorNotice =
    dash.isError && online ? (
      <View style={tablet ? undefined : { marginBottom: 16 }}>
        <Banner
          tone="err"
          title="Couldn't load your dashboard."
          action={{ label: 'Retry', onPress: () => void dash.refetch() }}
          testID="home-error"
        >
          Pull down or retry.
        </Banner>
      </View>
    ) : null;

  const offlineRail = !online ? (
    <View style={{ gap: 16, marginBottom: tablet ? 0 : 16 }}>
      <DownloadedRail items={offlineItems} onOpen={openDownloaded} />
      {offlineItems.length === 0 && continueEmpty ? (
        <EmptyState
          variant="primary"
          icon={CloudOff}
          title="Nothing downloaded yet"
          body="Download volumes while you're online to read them here."
        />
      ) : null}
    </View>
  ) : null;

  const sheets = (
    <>
      <CustomizeSheet
        open={sheet === 'customize'}
        prefs={prefs}
        onClose={() => setSheet(null)}
        onSave={(next) =>
          savePrefs.mutate(next, {
            onError: () => toast({ message: "Couldn't save your home layout", tone: 'err' }),
          })
        }
      />
      <GoalsSheet
        open={sheet === 'goals'}
        goals={d?.goals.goals ?? {}}
        year={now.getFullYear()}
        saving={saveGoals.isPending}
        onClose={() => setSheet(null)}
        onSave={(next: ReadingGoals) =>
          saveGoals.mutate(next, {
            onSuccess: () => setSheet(null),
            onError: () => toast({ message: "Couldn't save your goals" }),
          })
        }
      />
      <AccountSheet
        open={sheet === 'account'}
        onClose={() => setSheet(null)}
        name={displayName ?? 'reader'}
        email={profile.email ?? me.data?.email ?? null}
        avatarLocalPath={profile.avatarLocalPath}
        role={me.data?.role ?? null}
        serverHost={serverUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}
        online={online}
        onNavigate={accountNavigate}
        onSignOut={confirmSignOut}
      />
    </>
  );

  if (tablet) {
    // Tablet: widgets packed into rows (see TabletHomeLayout); the shell owns
    // the Activity button and the account menu.
    const slots = loading
      ? []
      : visible.flatMap((id) => {
          if (id !== 'continue' && !showWidgets) return [];
          const node = renderWidget(id);
          return node ? [{ id, node }] : [];
        });
    const notices =
      errorNotice || offlineRail ? (
        <>
          {errorNotice}
          {offlineRail}
        </>
      ) : undefined;
    const customize = gate(() => setSheet('customize'));
    return (
      <>
        <TabletHomeLayout
          eyebrow={dateEyebrow(now)}
          greeting={greeting(now.getHours())}
          name={name}
          banner={banner}
          notices={notices}
          chips={chips}
          period={period}
          onPeriod={setPeriod}
          showPeriod={!!d && !!firstPeriodWidget}
          onCustomize={customize}
          customizeDisabled={disabledProps.disabled}
          refreshing={refreshing}
          onRefresh={onRefresh}
          scrollKeep={scrollKeep}
          loading={loading}
          skeleton={<HomeSkeleton />}
          slots={slots}
          onFindInDiscover={(q) =>
            tabNav?.navigate('Discover', { screen: 'DiscoverHome', params: { q } })
          }
          footer={
            <>
              {!online && !d ? (
                <EmptyState
                  testID="offline-section"
                  icon={CloudOff}
                  title="Stats & releases are back online"
                  body="Reconnect to see your reading stats, goals and upcoming releases."
                />
              ) : null}
              {visible.length === 0 ? (
                <EmptyState
                  testID="home-empty"
                  icon={SlidersHorizontal}
                  title="Your home is empty"
                  body="Every section is hidden. Turn some back on."
                  actionLabel="Customize home"
                  onAction={customize}
                  actionTestID="home-empty-customize"
                />
              ) : null}
            </>
          }
        />
        {sheets}
      </>
    );
  }

  return (
    <>
      <Screen
        testID="screen-home"
        title="Home"
        tabRoot
        scrollKeep={scrollKeep}
        eyebrow={dateEyebrow(now)}
        banner={banner}
        top={
          android ? (
            <SearchBarButton
              testID="home-search-bar"
              onOpen={openSearch}
              trailing={shellOwnsTrailing ? undefined : avatarButton(36)}
            />
          ) : undefined
        }
        headerTrailing={
          shellOwnsTrailing ? undefined : (
            <>
              <ActivityButton
                testID="home-activity-button"
                state={activity}
                onPress={() => nav.navigate('Activity')}
              />
              {android ? null : avatarButton(44)}
            </>
          )
        }
        header={chips}
        refreshing={refreshing}
        onRefresh={onRefresh}
        // The large title is the two-line greeting; the compact bar says "Home".
        largeTitle={
          <>
            {`${greeting(now.getHours())},\n`}
            <Text testID="home-greeting-name" style={{ color: t.primary }}>
              {name}
            </Text>
          </>
        }
      >
        {errorNotice}

        {offlineRail}

        {loading ? (
          <HomeSkeleton />
        ) : (
          <View style={{ gap: 16 }}>
            {visible.map((id) => {
              if (id !== 'continue' && !showWidgets) return null;
              const node = renderWidget(id);
              if (!node) return null;
              return (
                <View key={id} testID={`home-slot-${id}`}>
                  {id === firstPeriodWidget && d ? (
                    <View style={{ marginBottom: 12 }}>
                      <Segmented
                        testID="home-period"
                        size="sm"
                        label="Stats period"
                        value={period}
                        onChange={setPeriod}
                        options={PERIOD_OPTIONS}
                      />
                    </View>
                  ) : null}
                  {node}
                </View>
              );
            })}
            {!online && !d ? (
              <EmptyState
                testID="offline-section"
                icon={CloudOff}
                title="Stats & releases are back online"
                body="Reconnect to see your reading stats, goals and upcoming releases."
              />
            ) : null}
            {visible.length === 0 ? (
              <EmptyState
                testID="home-empty"
                icon={SlidersHorizontal}
                title="Your home is empty"
                body="Every section is hidden. Turn some back on."
                actionLabel="Customize home"
                onAction={gate(() => setSheet('customize'))}
                actionTestID="home-empty-customize"
              />
            ) : null}
            <Pressable
              testID="home-customize"
              accessibilityRole="button"
              accessibilityState={{ disabled: disabledProps.disabled }}
              onPress={gate(() => setSheet('customize'))}
              style={({ pressed }) => ({
                alignSelf: 'center',
                marginTop: 8,
                height: 44,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: pressed ? t.hover : t.elevated,
                paddingHorizontal: 16,
                opacity: disabledProps.disabled ? 0.45 : 1,
              })}
            >
              <SlidersHorizontal size={16} color={t.text} />
              <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>
                Customize home
              </Text>
            </Pressable>
          </View>
        )}
      </Screen>
      {sheets}
    </>
  );
}
