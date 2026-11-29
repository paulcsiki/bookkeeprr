import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Send } from 'lucide-react-native';
import {
  Badge,
  Button,
  Card,
  Lead,
  OfflineBanner,
  SaveBar,
  Screen,
  SecretField,
  SwitchRow,
  TextField,
  toast,
  useDirty,
} from '@/components/kit';
import { View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import { useMe, useNotifications, useSaveNotifications, useTestNotifications } from '@/api/hooks';
import { INTEGRATIONS_SECRET_SENTINEL, type NotificationsTestResult } from '@/api/schemas';
import { AdminGate } from '@/features/settings/sources/common';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

type Channel = NotificationsTestResult['discord'];

/** "Discord: sent", "Apprise: not configured", "Apprise: <error>". */
export function channelResult(label: string, r: Channel): string {
  if (r === 'ok') return `${label}: sent`;
  if (r === 'not-configured') return `${label}: not configured`;
  return `${label}: ${r.error}`;
}

/** Settings > Server notifications: Discord, Apprise and which events they carry. */
export default function Notifications() {
  const t = useTokens();
  const navigation = useNavigation();
  const online = useIsOnline();
  const { gate, disabledProps } = useOnlineGate();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const q = useNotifications();
  const save = useSaveNotifications();
  const testMut = useTestNotifications();
  const config = q.data;

  const s = useDirty({
    webhook: '',
    username: '',
    avatar: '',
    apprise: '',
    grab: false,
    imp: false,
    fail: false,
  });
  const { dirty, rebase } = s;
  const [result, setResult] = useState<NotificationsTestResult | null>(null);

  useEffect(() => {
    // Re-seed from the server only while the form is clean.
    if (config && !dirty) {
      rebase({
        webhook: '',
        username: config.discordUsername,
        avatar: config.discordAvatarUrl ?? '',
        apprise: '',
        grab: config.eventGrabSuccess,
        imp: config.eventImportSuccess,
        fail: config.eventFailure,
      });
    }
  }, [config]);

  const discordSet =
    !!config &&
    (config.discordWebhookConfigured || config.discordWebhookUrl === INTEGRATIONS_SECRET_SENTINEL);
  const appriseSet =
    !!config && (config.appriseConfigured || config.appriseUrl === INTEGRATIONS_SECRET_SENTINEL);

  function onSave() {
    if (!config) return;
    // A blank secret keeps the stored one. The update-available event is not on
    // this page (Updates owns it): echo it back so a save never resets it.
    save.mutate(
      {
        discordWebhookUrl: s.v.webhook.trim(),
        discordUsername: s.v.username,
        discordAvatarUrl: s.v.avatar.trim() === '' ? null : s.v.avatar.trim(),
        appriseUrl: s.v.apprise.trim(),
        eventGrabSuccess: s.v.grab,
        eventImportSuccess: s.v.imp,
        eventFailure: s.v.fail,
        eventUpdateAvailable: config.eventUpdateAvailable,
      },
      {
        onSuccess: () => {
          s.rebase({ ...s.v, webhook: '', apprise: '' });
          setResult(null);
          toast({ message: 'Saved', tone: 'ok' });
        },
        onError: (e) =>
          toast({
            message: apiErrorMessage(e, 'Could not save the notification settings.'),
            tone: 'err',
          }),
      },
    );
  }
  function onTest() {
    testMut.mutate(undefined, {
      onSuccess: (r) => setResult(r),
      onError: () => {
        const failed = { error: 'Test failed unexpectedly.' };
        setResult({ discord: failed, apprise: failed });
      },
    });
  }

  const edited = <K extends keyof typeof s.v>(k: K, v: (typeof s.v)[K]) => {
    s.set({ [k]: v } as Partial<typeof s.v>);
    setResult(null);
  };

  return (
    <Screen
      testID="screen-notifications"
      title="Notifications"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        online ? undefined : (
          <OfflineBanner message="Notifications open again when you reconnect." />
        )
      }
      floating={
        isAdmin && config && s.dirty ? (
          <SaveBar dirty saving={save.isPending} onDiscard={s.discard} onSave={gate(onSave)} />
        ) : undefined
      }
    >
      <AdminGate what="Notification settings" testID="notifications-readonly-note">
        <View style={{ gap: 20 }}>
          <Lead>
            Get a message on Discord or any Apprise endpoint when things are grabbed, imported or go
            wrong.
          </Lead>
          <SettingsQueryState
            testID="notif"
            online={online}
            isLoading={q.isLoading}
            isError={q.isError}
            hasData={config !== undefined}
            onRetry={() => void q.refetch()}
            errorTitle="Couldn't load notification settings"
            skeletonHeight={240}
          >
            <Card
              testID="notif-discord"
              title="Discord"
              desc="Posts to a channel through a webhook."
              action={
                <Badge tone={discordSet ? 'ok' : 'neutral'} size="md">
                  {discordSet ? 'Set' : 'Not set'}
                </Badge>
              }
            >
              <SecretField
                testID="notif-discord-url"
                label="Webhook URL"
                stored={discordSet}
                value={s.v.webhook}
                onChangeText={(v) => edited('webhook', v)}
                hint="Channel settings, Integrations, Webhooks."
              />
              <TextField
                testID="notif-discord-username"
                label="Display name"
                value={s.v.username}
                onChangeText={(v) => edited('username', v)}
              />
              <TextField
                testID="notif-discord-avatar"
                label="Avatar URL"
                value={s.v.avatar}
                onChangeText={(v) => edited('avatar', v)}
                placeholder="https://"
                helper="Optional."
                keyboardType="url"
                mono
              />
            </Card>

            <Card
              testID="notif-apprise"
              title="Apprise"
              desc="Fans out to Telegram, Pushover, email and dozens more through an Apprise API endpoint."
              action={
                <Badge tone={appriseSet ? 'ok' : 'neutral'} size="md">
                  {appriseSet ? 'Set' : 'Not set'}
                </Badge>
              }
            >
              <SecretField
                testID="notif-apprise-url"
                label="Apprise URL"
                stored={appriseSet}
                value={s.v.apprise}
                onChangeText={(v) => edited('apprise', v)}
                hint="e.g. http://apprise:8000/notify/<token>"
              />
            </Card>

            <Card testID="notif-events" title="Events" desc="Sent on every channel above.">
              <SwitchRow
                testID="notif-evt-grab"
                label="Grab success"
                hint="A release was sent to the download client."
                on={s.v.grab}
                onChange={(v) => edited('grab', v)}
              />
              <SwitchRow
                testID="notif-evt-import"
                label="Import success"
                hint="A download was imported into the library."
                on={s.v.imp}
                onChange={(v) => edited('imp', v)}
              />
              <SwitchRow
                testID="notif-evt-failure"
                label="Grab or import failure"
                on={s.v.fail}
                onChange={(v) => edited('fail', v)}
              />
            </Card>

            <Card
              testID="notif-test-card"
              title="Send a test"
              desc="Uses the saved settings and sends to every configured channel."
            >
              <Button
                testID="notif-test"
                label={testMut.isPending ? 'Sending' : 'Send test message'}
                icon={Send}
                variant="secondary"
                size="lg"
                loading={testMut.isPending}
                disabled={disabledProps.disabled || dirty}
                onPress={gate(onTest)}
              />
              {dirty ? (
                <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}>
                  Save your changes first.
                </Text>
              ) : null}
              {result ? (
                <View testID="notif-result" style={{ gap: 4 }}>
                  {(
                    [
                      ['Discord', result.discord],
                      ['Apprise', result.apprise],
                    ] as const
                  ).map(([label, r]) => (
                    <Text
                      key={label}
                      testID={`notif-result-${label.toLowerCase()}`}
                      style={{
                        fontFamily: fonts.mono.regular,
                        fontSize: 12,
                        color: typeof r === 'object' ? t.err : r === 'ok' ? t.ok : t.textMuted,
                      }}
                    >
                      {channelResult(label, r)}
                    </Text>
                  ))}
                </View>
              ) : null}
            </Card>
          </SettingsQueryState>
        </View>
      </AdminGate>
    </Screen>
  );
}
