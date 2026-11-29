import { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Plus } from 'lucide-react-native';
import { BarIconButton, Banner, Lead, OfflineBanner, Screen } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { useUsers, useMe } from '@/api/hooks';
import { UserActionsSheet } from '@/features/settings/users/UserActionsSheet';
import { UserListRow } from '@/features/settings/server/UserListRow';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import type { UserRow } from '@/api/schemas';
import type { SettingsStackParamList } from '@/navigation/types';
import { useIsOnline } from '@/features/system/online';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

/** Inner component rendered only when the current user is confirmed admin.
 *  Keeps the `useUsers()` call in an admin-only subtree so non-admins never
 *  trigger GET /api/users -> 403. */
function UsersAdminView() {
  const t = useTokens();
  const q = useUsers();
  const me = useMe();
  const online = useIsOnline();
  const [selected, setSelected] = useState<UserRow | null>(null);
  const [open, setOpen] = useState(false);

  const users = q.data?.users ?? [];
  const activeAdmins = users.filter((u) => u.role === 'admin' && !u.disabled).length;
  const selfId = me.data?.id ?? null;

  return (
    <SettingsQueryState
      testID="users"
      online={online}
      isLoading={q.isLoading}
      isError={q.isError}
      hasData={q.data !== undefined}
      onRetry={() => void q.refetch()}
      errorTitle="Couldn't load users"
      skeletonHeight={220}
    >
      <View
        style={{
          marginTop: 16,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
          overflow: 'hidden',
        }}
      >
        {users.map((u, i) => (
          <UserListRow
            key={u.id}
            user={u}
            isSelf={u.id === selfId}
            last={i === users.length - 1}
            onPress={() => {
              setSelected(u);
              setOpen(true);
            }}
          />
        ))}
      </View>
      <Text style={[text.rowSub, { marginTop: 8, paddingHorizontal: 4, color: t.textMuted }]}>
        Single sign-on users are created the first time they sign in.
      </Text>
      {selected ? (
        <UserActionsSheet
          // Re-key per user so a sheet's own state never leaks to the next one.
          key={selected.id}
          user={users.find((u) => u.id === selected.id) ?? selected}
          selfId={selfId}
          activeAdmins={activeAdmins}
          open={open}
          onDone={() => setOpen(false)}
        />
      ) : null}
    </SettingsQueryState>
  );
}

export default function Users() {
  const navigation = useNavigation<Nav>();
  const me = useMe();
  const online = useIsOnline();
  const isAdmin = me.data?.role === 'admin';

  return (
    <Screen
      testID="screen-users"
      title="Users"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      actions={
        isAdmin ? (
          <BarIconButton
            testID="btn-add-user"
            icon={Plus}
            label="Add user"
            onPress={() => navigation.navigate('CreateUser')}
          />
        ) : undefined
      }
      banner={
        isAdmin && !online ? (
          <OfflineBanner message="Users open again when you reconnect." />
        ) : undefined
      }
    >
      {me.data !== undefined && !isAdmin ? (
        <Banner tone="info" testID="users-readonly-note">
          User management requires an administrator account.
        </Banner>
      ) : isAdmin ? (
        <>
          <Lead>
            Who can sign in. The last active admin can&apos;t be demoted, disabled or deleted.
          </Lead>
          <UsersAdminView />
        </>
      ) : null}
    </Screen>
  );
}
