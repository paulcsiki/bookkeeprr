import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { NavigationProp } from '@react-navigation/native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useAuth } from '@/auth/AuthContext';
import { useMe } from '@/api/hooks/useMe';
import { useDownloadCounts } from '@/api/hooks/useDownloadCounts';
import { useProfile } from '@/state/profileStore';
import { useIsOnline } from '@/state/connectivityStore';
import { useOnlineGate } from '@/features/system/online';
import type { AccountDestination } from '@/features/dashboard/AccountSheet';
import type { AppTabsParamList } from '@/navigation/types';
import { openHomeScreen, openSettingsScreen } from '@/navigation/openSeriesInLibrary';
import { ActivityButton, Avatar, TabletDialog, useSheetHandoff } from '@/components/kit';
import { AccountMenu } from '@/components/kit/tablet/AccountMenu';

type TabNavigation = BottomTabBarProps['navigation'];

/**
 * The shell's app-wide trailing items: the Activity button (live downloading /
 * failed / idle state, opens Activity pushed on Home) and the account avatar
 * (opens `AccountMenu`). Pages never render their own copies on tablets. Also
 * owns the menu's navigation and the sign-out confirmation (`TabletDialog`).
 * testIDs: `shell-activity-button` (+ `-count`), `shell-avatar-btn`.
 */
export function ShellTrailing({ navigation }: { navigation: TabNavigation | null }) {
  const { state, signOut } = useAuth();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const me = useMe();
  const profile = useProfile();
  const [menu, setMenu] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  // The confirmation is a modal of its own: on iOS it may only present once
  // the account popover's modal has gone, or UIKit silently drops it.
  const handoff = useSheetHandoff();

  // Failures in the last day, else active downloads, else idle. Unavailable
  // counts show idle, not stale numbers (offline the query pauses with its last
  // answer cached, which would leave a spinning ring for transfers we can't see).
  const countsQuery = useDownloadCounts();
  const counts = countsQuery.isError || !online ? undefined : countsQuery.data;
  const activity = { failed: counts?.failedRecent ?? 0, active: counts?.active ?? 0 };

  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const displayName = profile.displayName ?? profile.username ?? 'reader';

  const go = (to: AccountDestination): void => {
    if (!navigation) return;
    const tabs = navigation as unknown as NavigationProp<AppTabsParamList>;
    if (to === 'profile') return gate(() => openHomeScreen(tabs, 'UserProfile'))();
    if (to === 'downloads') return openSettingsScreen(tabs, 'Downloads');
    if (to === 'appearance') return openSettingsScreen(tabs, 'Appearance');
    gate(() => openSettingsScreen(tabs, to === 'account' ? 'MobAccount' : 'MobPairDevice'))();
  };

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <ActivityButton
          testID="shell-activity-button"
          state={activity}
          onPress={() =>
            navigation &&
            openHomeScreen(navigation as unknown as NavigationProp<AppTabsParamList>, 'Activity')
          }
        />
        <Pressable
          testID="shell-avatar-btn"
          accessibilityRole="button"
          accessibilityLabel="Account"
          accessibilityState={{ expanded: menu }}
          onPress={() => setMenu(true)}
        >
          <Avatar
            size={44}
            name={displayName}
            email={profile.email ?? ''}
            avatarLocalPath={profile.avatarLocalPath}
            testID="shell-avatar"
          />
        </Pressable>
      </View>
      <AccountMenu
        open={menu}
        onClose={() => setMenu(false)}
        name={displayName}
        email={profile.email ?? me.data?.email ?? null}
        avatarLocalPath={profile.avatarLocalPath}
        role={me.data?.role ?? null}
        serverHost={serverUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}
        online={online}
        onNavigate={go}
        onSignOut={() => handoff(() => setConfirmOut(true))}
      />
      <TabletDialog
        open={confirmOut}
        onClose={() => setConfirmOut(false)}
        title="Sign out of bookkeeprr?"
        body="You'll need to sign in again on this device."
        confirm="Sign out"
        danger
        testID="sign-out-dialog"
        onConfirm={() => {
          setConfirmOut(false);
          void signOut();
        }}
      />
    </>
  );
}
