import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  Banner,
  Lead,
  ListGroup,
  ListRow,
  OfflineBanner,
  Screen,
  toast,
  useDeviceNoun,
} from '@/components/kit';
import { Toggle } from '@/components/Toggle';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { accountErrorMessage } from '@/api/hooks/useAccount';
import { useMe, useNotificationPrefs, usePatchNotificationPrefs } from '@/api/hooks';
import type { NotificationPrefs } from '@/api/schemas';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline } from '@/features/system/online';

type EventKey = keyof Omit<NotificationPrefs, 'channel'>;

const EVENTS: { key: EventKey; label: string; sub: string; adminOnly?: boolean }[] = [
  {
    key: 'eventImportSuccess',
    label: 'New in your library',
    sub: 'A volume, issue or book you follow is ready to read.',
  },
  {
    key: 'eventGrabSuccess',
    label: 'Download finished',
    sub: 'Anything you grabbed by hand has finished.',
  },
  {
    key: 'eventFailure',
    label: 'Something failed',
    sub: 'A grab or import you started went wrong.',
  },
  {
    key: 'eventUpdateAvailable',
    label: 'New bookkeeprr version',
    sub: 'The server has an update ready.',
    adminOnly: true,
  },
];

/** Settings > Notifications: your email preferences (server alerts are admin-only). */
export function MyNotifications() {
  const t = useTokens();
  const device = useDeviceNoun();
  const navigation = useNavigation();
  const online = useIsOnline();
  const me = useMe();
  const prefs = useNotificationPrefs();
  const patch = usePatchNotificationPrefs();
  const isAdmin = me.data?.role === 'admin';
  const email = me.data?.email ?? null;
  const events = EVENTS.filter((e) => !e.adminOnly || isAdmin);

  function flip(key: EventKey, on: boolean) {
    patch.mutate(
      { [key]: on },
      {
        onSuccess: () => toast({ message: 'Saved' }),
        onError: (e) =>
          toast({ message: accountErrorMessage(e, 'Could not save that.'), tone: 'err' }),
      },
    );
  }

  return (
    <Screen
      testID="screen-my-notifications"
      title="Notifications"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        online ? undefined : (
          <OfflineBanner message="Your notification choices open again when you reconnect." />
        )
      }
    >
      <Lead testID="notifications-lead">
        {email ? (
          <>
            Emails to <Text style={{ fontFamily: fonts.mono.regular, color: t.text }}>{email}</Text>
            . Notifications on {device} aren&apos;t available yet.
          </>
        ) : (
          `Emails go to the address on your account. Notifications on ${device} aren't available yet.`
        )}
      </Lead>
      <SettingsQueryState
        testID="my-notifications"
        online={online}
        isLoading={prefs.isLoading}
        isError={prefs.isError}
        hasData={prefs.data !== undefined}
        onRetry={() => void prefs.refetch()}
        errorTitle="Couldn't load your choices"
      >
        {prefs.data ? (
          <>
            {!email ? (
              <View style={{ marginTop: 16 }}>
                <Banner tone="info" testID="notifications-no-email">
                  Add an email to your account to get these.
                </Banner>
              </View>
            ) : null}
            <ListGroup
              title="Email me about"
              testID="notifications-events"
              foot="Email sending isn't switched on for this server yet. Your choices are saved for when it is."
            >
              {events.map((e) => (
                <ListRow
                  key={e.key}
                  testID={`notif-${e.key}`}
                  label={e.label}
                  sub={e.sub}
                  trailing={
                    <Toggle
                      testID={`notif-toggle-${e.key}`}
                      accessibilityLabel={e.label}
                      on={prefs.data[e.key]}
                      disabled={!online}
                      onChange={(on) => flip(e.key, on)}
                    />
                  }
                />
              ))}
            </ListGroup>
            <Text
              testID="notifications-server-note"
              style={[text.rowSub, { marginTop: 16, paddingHorizontal: 4, color: t.textMuted }]}
            >
              {isAdmin
                ? 'Server-wide alerts to Discord or Apprise are set up under Server notifications.'
                : 'Server-wide alerts to Discord or Apprise are set by an admin.'}
            </Text>
          </>
        ) : null}
      </SettingsQueryState>
    </Screen>
  );
}

export default MyNotifications;
