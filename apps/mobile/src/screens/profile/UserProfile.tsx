import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import { AlertTriangle, CloudOff, Pencil, RefreshCw } from 'lucide-react-native';
import {
  Banner,
  BarIconButton,
  Button,
  EmptyState,
  Screen,
  useBottomClearance,
} from '@/components/kit';
import { TabletPushHeader } from '@/components/kit/tablet/TabletPushHeader';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import { useOwnProfileId, useUserProfile } from '@/api/hooks';
import { useProfile } from '@/state/profileStore';
import { useIsOnline } from '@/features/system/online';
import { FoldSplit } from '@/responsive/FoldSplit';
import { useLayout } from '@/responsive/useLayout';
import { useScrollKeep } from '@/responsive/useScrollKeep';
import { relativeTime } from '@/features/settings/matcher/format';
import type { AppTabsParamList } from '@/navigation/types';
import { openSeriesInLibrary, openSettingsScreen } from '@/navigation/openSeriesInLibrary';
import { isNewAccount } from '@/features/profile/model';
import {
  ActivitySection,
  FinishedSection,
  FormatSection,
  HeaderCard,
  HeatmapSection,
  ProfileSkeleton,
  ReadingSection,
  TABLET_ASIDE,
  TrendSection,
} from '@/features/profile/sections';

function ErrorState({ onRetry }: { onRetry: () => void }) {
  const t = useTokens();
  return (
    <View
      testID="profile-error"
      accessibilityRole="alert"
      style={{ alignItems: 'center', paddingHorizontal: 16, paddingTop: 48 }}
    >
      <AlertTriangle size={32} color={t.err} strokeWidth={2} />
      <Text
        style={{
          marginTop: 16,
          fontFamily: fonts.sans.semibold,
          fontSize: 18,
          color: t.text,
          textAlign: 'center',
        }}
      >
        Couldn&apos;t load profile
      </Text>
      <Text
        style={{
          marginTop: 6,
          fontFamily: fonts.sans.regular,
          fontSize: 14,
          lineHeight: 20,
          color: t.textMuted,
          textAlign: 'center',
        }}
      >
        The server didn&apos;t answer. Check your connection and try again.
      </Text>
      <Button
        label="Try again"
        icon={RefreshCw}
        size="sm"
        onPress={onRetry}
        testID="profile-retry"
        style={{ marginTop: 20 }}
      />
    </View>
  );
}

/**
 * Your own profile (MagicPath mobile profile design): identity, lifetime
 * stats, what you're reading, recent activity, format mix, 12-week trend,
 * the year heatmap and the finished shelf. Only ever the signed-in user:
 * there is no way to open another member's profile. Pushed from the Home
 * header avatar.
 */
export default function UserProfile() {
  // The audiobook mini player floats over tablet pages: end the scroll clear of it.
  const bottomClearance = useBottomClearance(64);
  const nav = useNavigation<NavigationProp<Record<string, object | undefined>>>();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const avatarLocalPath = useProfile((s) => s.avatarLocalPath);
  const userId = useOwnProfileId();
  const q = useUserProfile(userId);
  const online = useIsOnline();
  const layout = useLayout();
  const tk = useTokens();
  // Fold / unfold swaps the scroll view; the reading position carries over.
  const scrollKeep = useScrollKeep();

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void q.refetch().finally(() => setRefreshing(false));
  }, [q]);

  // Covers and the edit action reach other tabs: the tab navigator is the
  // Home stack's parent.
  const tabNav = nav.getParent<NavigationProp<AppTabsParamList>>();
  const openSeries = useCallback(
    (seriesId: number) => {
      if (tabNav) openSeriesInLibrary(tabNav, seriesId);
    },
    [tabNav],
  );
  const openLibrary = useCallback(
    () => tabNav?.navigate('Library', { screen: 'LibraryHome' }),
    [tabNav],
  );
  const editAccount = useCallback(() => {
    if (tabNav) openSettingsScreen(tabNav, 'MobAccount');
  }, [tabNav]);

  const d = q.data;
  const resolveUri = (u: string | null) => resolveAssetUri(serverUrl, u);
  const showError = !d && q.isError;
  const offlineNoData = !d && !showError && !online;

  let banner: React.ReactNode;
  if (d && !online) {
    banner = (
      <Banner tone="warn" icon={CloudOff} title="Offline." testID="profile-offline">
        {`Showing stats from your last sync, ${relativeTime(new Date(q.dataUpdatedAt).toISOString())}.`}
      </Banner>
    );
  } else if (d && q.isError) {
    banner = (
      <Banner tone="err" title="Couldn't refresh." testID="profile-stale">
        Showing stats from your last sync.
      </Banner>
    );
  }

  const tablet = layout.isTablet;
  // The statuses that replace the whole page (shared by phone and tablet).
  let status: React.ReactNode = null;
  if (showError) {
    status = <ErrorState onRetry={() => void q.refetch()} />;
  } else if (offlineNoData) {
    status = (
      <View style={{ marginTop: 16 }}>
        <EmptyState
          testID="profile-offline-empty"
          icon={CloudOff}
          title="You're offline"
          body="Your profile loads when you reconnect."
        />
      </View>
    );
  } else if (!d) {
    status = <ProfileSkeleton twoPane={tablet && layout.twoPane} />;
  }

  let body: React.ReactNode = status;
  let tabletColumns: { aside: React.ReactNode; main: React.ReactNode } | null = null;
  if (!status && d) {
    const isNew = isNewAccount(d);
    const header = (
      <HeaderCard
        data={d}
        isNew={isNew}
        tablet={tablet}
        avatarUrl={resolveAssetUri(serverUrl, d.member.avatarUrl)}
        avatarLocalPath={d.isYou ? avatarLocalPath : null}
      />
    );
    const reading = (
      <ReadingSection
        data={d}
        tablet={tablet}
        resolveUri={resolveUri}
        onOpenSeries={openSeries}
        onOpenLibrary={openLibrary}
      />
    );
    // Tablet: recent activity beside the format split at equal height once the
    // window is wide enough for two cards.
    const paired = tablet && layout.width >= 1000;
    const activity = (
      <ActivitySection
        data={d}
        tablet={tablet}
        fill={paired}
        resolveUri={resolveUri}
        onOpenSeries={openSeries}
      />
    );
    const format = <FormatSection data={d} isNew={isNew} tablet={tablet} fill={paired} />;
    const trend = <TrendSection data={d} isNew={isNew} tablet={tablet} />;
    const heat = <HeatmapSection data={d} isNew={isNew} tablet={tablet} />;
    const finished = (
      <FinishedSection data={d} tablet={tablet} resolveUri={resolveUri} onOpenSeries={openSeries} />
    );
    if (tablet) {
      const main = (
        <View style={{ gap: 16 }}>
          {reading}
          {paired ? (
            <View style={{ flexDirection: 'row', gap: 16, alignItems: 'stretch' }}>
              <View style={{ flex: 1.3 }}>{activity}</View>
              <View style={{ flex: 1 }}>{format}</View>
            </View>
          ) : (
            <>
              {activity}
              {format}
            </>
          )}
          {trend}
          {heat}
          {finished}
        </View>
      );
      tabletColumns = { aside: header, main };
    } else if (layout.isLandscape) {
      body = (
        <View testID="profile-split" style={{ flexDirection: 'row', gap: 16 }}>
          <View style={{ flex: 1.4 }}>
            {header}
            {reading}
            {finished}
          </View>
          <View style={{ flex: 1 }}>
            {activity}
            {format}
            {trend}
            {heat}
          </View>
        </View>
      );
    } else {
      body = (
        <View testID="profile-content">
          {header}
          {reading}
          {activity}
          {format}
          {trend}
          {heat}
          {finished}
        </View>
      );
    }
  }

  if (tablet) {
    const refresh = online ? (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={onRefresh}
        tintColor={tk.primary}
        colors={[tk.primary]}
        progressBackgroundColor={tk.elevated}
      />
    ) : undefined;
    const split = tabletColumns && layout.twoPane ? tabletColumns : null;
    // Unfolded: identity | stats as two halves cut at the fold (the fold line,
    // not 50% of the content, so the Android rail does not shift the cut).
    const halves =
      split && layout.splitAtFold ? (
        <FoldSplit
          testID="profile-split"
          divider={false}
          left={
            <ScrollView
              testID="profile-aside"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingTop: 8,
                paddingBottom: bottomClearance,
                paddingLeft: 20,
                paddingRight: 8,
              }}
            >
              {split.aside}
            </ScrollView>
          }
          right={
            <ScrollView
              testID="profile-main"
              {...scrollKeep}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingTop: 8,
                paddingBottom: bottomClearance,
                paddingLeft: 8,
                paddingRight: 20,
              }}
              refreshControl={refresh}
            >
              {split.main}
            </ScrollView>
          }
        />
      ) : null;
    return (
      <View testID="screen-user-profile" style={{ flex: 1, backgroundColor: tk.bg }}>
        <TabletPushHeader
          title="Profile"
          backLabel="Home"
          onBack={() => nav.goBack()}
          actions={
            showError ? undefined : (
              <BarIconButton
                icon={Pencil}
                label="Edit account"
                onPress={editAccount}
                testID="profile-edit"
              />
            )
          }
        />
        <View
          style={
            halves
              ? { flex: 1, width: '100%' }
              : {
                  flex: 1,
                  width: '100%',
                  maxWidth: 1180,
                  alignSelf: 'center',
                  paddingHorizontal: 20,
                }
          }
        >
          {banner ? (
            <View
              style={{
                marginBottom: 16,
                marginTop: 4,
                marginHorizontal: halves ? 20 : 0,
              }}
            >
              {banner}
            </View>
          ) : null}
          {halves ? (
            halves
          ) : split ? (
            <View testID="profile-split" style={{ flex: 1, flexDirection: 'row', gap: 16 }}>
              <ScrollView
                testID="profile-aside"
                showsVerticalScrollIndicator={false}
                style={{ width: TABLET_ASIDE, flexGrow: 0 }}
                contentContainerStyle={{ paddingTop: 8, paddingBottom: bottomClearance }}
              >
                {split.aside}
              </ScrollView>
              <ScrollView
                testID="profile-main"
                {...scrollKeep}
                showsVerticalScrollIndicator={false}
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingTop: 8, paddingBottom: bottomClearance }}
                refreshControl={refresh}
              >
                {split.main}
              </ScrollView>
            </View>
          ) : (
            <ScrollView
              testID="profile-content"
              {...scrollKeep}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingTop: 8, paddingBottom: bottomClearance, gap: 16 }}
              refreshControl={refresh}
            >
              {tabletColumns ? (
                <>
                  {tabletColumns.aside}
                  {tabletColumns.main}
                </>
              ) : (
                body
              )}
            </ScrollView>
          )}
        </View>
      </View>
    );
  }

  return (
    <Screen
      testID="screen-user-profile"
      title="Profile"
      back={{ label: 'Home', onPress: () => nav.goBack() }}
      actions={
        showError ? undefined : (
          <BarIconButton
            icon={Pencil}
            label="Edit account"
            onPress={editAccount}
            testID="profile-edit"
          />
        )
      }
      banner={banner}
      scrollKeep={scrollKeep}
      refreshing={refreshing}
      onRefresh={online ? onRefresh : undefined}
    >
      <View style={{ marginTop: -24 }}>{body}</View>
    </Screen>
  );
}
