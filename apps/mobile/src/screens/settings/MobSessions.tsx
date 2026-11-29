// Settings > Devices: sign in another device (QR), the browsers signed in as
// you, and "Sign out everywhere".
//
// The browser list is GET /api/auth/sessions (a phone signs in with a Bearer
// token, so none of the rows is this phone and the server does not list
// phones). Each row signs out with DELETE /api/auth/sessions/:id; "Sign out
// all browsers" does them all. "Sign out everywhere" (POST /api/auth/logout/all)
// also signs out every phone (this one too), paired device and AI agent.

import { useCallback } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AlertTriangle, ChevronRight, LogOut, Monitor, Smartphone } from 'lucide-react-native';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ListGroup,
  ListRow,
  OfflineBanner,
  RowAction,
  Screen,
  Skeleton,
  deviceNounTitle,
  toast,
  useDeviceNoun,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { isSignedOut401, notRenewedMessage } from '@/api/client';
import { useRevokeSessions, useSessions } from '@/api/hooks';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';
import { activeLabel, describeUserAgent } from '@/features/settings/devices/model';
import {
  signOutEverywhereDesc,
  useSignOutEverywhere,
} from '@/features/settings/account/useSignOutEverywhere';
import type { SettingsStackParamList } from '@/navigation/types';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

export function MobSessions() {
  const t = useTokens();
  const device = useDeviceNoun();
  const navigation = useNavigation<Nav>();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const sessions = useSessions();
  const revoke = useRevokeSessions();
  const everywhere = useSignOutEverywhere();
  const list = sessions.data ?? [];
  const others = list.filter((s) => !s.current);

  const { refetch } = sessions;
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  async function signOutOne(id: string, name: string) {
    try {
      await revoke.mutateAsync([id]);
      toast({ message: `Signed out ${name}` });
    } catch (err) {
      // A 401 means this phone's own token died: the sign-out already ran. A
      // renewal that failed for now is still signed in: say why.
      if (!isSignedOut401(err)) {
        const why = notRenewedMessage(err);
        toast({
          message: 'Could not sign that browser out.',
          ...(why ? { sub: why } : {}),
          tone: 'err',
        });
      }
    }
  }

  function signOutBrowsers() {
    Alert.alert(
      'Sign out all browsers?',
      `This signs out ${others.length} browser session${others.length === 1 ? '' : 's'}. ${deviceNounTitle(device)} stays signed in.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: () => {
            void revoke.mutateAsync(others.map((s) => s.id)).then(
              () => toast({ message: 'Signed out all browsers' }),
              (err: unknown) => {
                if (!isSignedOut401(err)) {
                  const why = notRenewedMessage(err);
                  toast({
                    message: 'Could not sign out all browsers.',
                    ...(why ? { sub: why } : {}),
                    tone: 'err',
                  });
                }
              },
            );
          },
        },
      ],
    );
  }

  return (
    <Screen
      testID="screen-mob-sessions"
      title="Devices"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        online ? undefined : <OfflineBanner message="Devices open again when you reconnect." />
      }
    >
      <Pressable
        testID="row-mob-pair-device"
        accessibilityRole="button"
        accessibilityLabel="Sign in another device"
        onPress={() => navigation.navigate('MobPairDevice')}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          padding: 14,
          borderRadius: 16,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : 'transparent',
        })}
      >
        <Smartphone size={20} color={t.primary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}>
            Sign in another device
          </Text>
          <Text style={[text.rowSub, { fontSize: 13, color: t.textMuted }]}>
            Show a QR code to scan with the other phone.
          </Text>
        </View>
        <ChevronRight size={16} color={t.textMuted} />
      </Pressable>

      {!online && !sessions.data ? (
        <SettingsOfflineState />
      ) : sessions.isLoading ? (
        <View testID="sessions-loading" style={{ marginTop: 24 }}>
          <Skeleton variant="card" height={140} />
        </View>
      ) : sessions.isError && !sessions.data ? (
        <EmptyState
          layout="screen"
          variant="err"
          icon={AlertTriangle}
          title="Couldn't load your devices"
          body="The server didn't answer. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void sessions.refetch()}
          actionTestID="sessions-retry"
          testID="sessions-error"
        />
      ) : list.length === 0 ? (
        <Text
          testID="sessions-empty"
          style={[text.body, { marginTop: 24, textAlign: 'center', color: t.textMuted }]}
        >
          No browsers are signed in.
        </Text>
      ) : (
        <>
          <ListGroup title={`Browsers signed in · ${list.length}`} testID="sessions-list">
            {list.map((s) => {
              const name = describeUserAgent(s.userAgent);
              return (
                <ListRow
                  key={s.id}
                  testID={`session-${s.id}`}
                  icon={Monitor}
                  label={name}
                  sub={`${s.ipAddress ? `${s.ipAddress} · ` : ''}${activeLabel(s.lastSeenAt)}`}
                  trailing={
                    s.current ? (
                      <Badge tone="neutral">THIS DEVICE</Badge>
                    ) : (
                      <RowAction
                        testID={`btn-revoke-${s.id}`}
                        label="Sign out"
                        disabled={!online}
                        loading={revoke.isPending && revoke.variables?.includes(s.id) === true}
                        onPress={gate(() => void signOutOne(s.id, name))}
                      />
                    )
                  }
                />
              );
            })}
          </ListGroup>
          {others.length > 0 ? (
            <View style={{ marginTop: 12 }}>
              <Button
                testID="btn-signout-others"
                label="Sign out all browsers"
                variant="secondary"
                disabled={!online}
                loading={revoke.isPending && (revoke.variables?.length ?? 0) > 1}
                onPress={gate(signOutBrowsers)}
              />
            </View>
          ) : null}
        </>
      )}

      <View style={{ marginTop: 20 }}>
        <Card
          title="Sign out everywhere"
          desc={signOutEverywhereDesc(device)}
          tone="danger"
          testID="card-signout-everywhere"
        >
          <Button
            testID="btn-signout-everywhere"
            label="Sign out everywhere"
            variant="danger"
            size="lg"
            icon={LogOut}
            disabled={!online}
            loading={everywhere.pending}
            onPress={everywhere.confirm}
          />
        </Card>
      </View>
    </Screen>
  );
}

export default MobSessions;
