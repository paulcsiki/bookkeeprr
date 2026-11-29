import { useState } from 'react';
import { View, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Badge, Banner, Button, Card, Lead, OfflineBanner, Screen } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { useMe, useCloudSettings, useCloudDisconnect } from '@/api/hooks';
import type { CloudSettings } from '@/api/schemas';
import type { SettingsStackParamList } from '@/navigation/types';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';

type DisconnectedNav = NativeStackNavigationProp<SettingsStackParamList, 'Cloud'>;

function StatusBadge({ connected }: { connected: boolean }) {
  return (
    <Badge testID="cloud-badge" tone={connected ? 'ok' : 'neutral'}>
      {connected ? 'CONNECTED' : 'NOT CONNECTED'}
    </Badge>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const t = useTokens();
  return (
    <View style={{ gap: 3 }}>
      <Text style={[text.label, { color: t.textMuted }]}>{label}</Text>
      <Text
        style={[mono ? text.mono : text.body, { color: t.text }]}
        selectable
        numberOfLines={mono ? 2 : undefined}
      >
        {value}
      </Text>
    </View>
  );
}

function ConnectedView({
  config,
  onDisconnected,
}: {
  config: CloudSettings;
  onDisconnected: (devicesRemoved: number) => void;
}) {
  const t = useTokens();
  const disconnect = useCloudDisconnect();
  const { gate, disabledProps } = useOnlineGate();
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function onDisconnect() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setErr(null);
    try {
      const res = await disconnect.mutateAsync();
      // Surfaced by the parent so it survives the flip to the disconnected view.
      onDisconnected(res.devicesRemoved);
    } catch {
      setErr('Could not disconnect from cloud.');
      setConfirming(false);
    }
  }

  return (
    <Card testID="cloud-status" title="Cloud" action={<StatusBadge connected />}>
      {config.tenantId ? <Field label="Tenant ID" value={config.tenantId} mono /> : null}
      <Field label="Install UUID" value={config.installUuid} mono />
      <Field label="Cloud URL" value={config.cloudBaseUrl} mono />
      {config.acceptedEulaVersion ? (
        <Field label="EULA version" value={`v${config.acceptedEulaVersion}`} mono />
      ) : null}
      {config.acceptedPrivacyVersion ? (
        <Field label="Privacy version" value={`v${config.acceptedPrivacyVersion}`} mono />
      ) : null}
      {config.acceptedAt ? (
        <Field label="Accepted at" value={new Date(config.acceptedAt).toLocaleString()} />
      ) : null}

      {err ? (
        <Banner tone="err" testID="cloud-disconnect-error">
          {err}
        </Banner>
      ) : null}

      {confirming ? (
        <Text style={[text.bodySm, { color: t.errFg }]}>Tap again to confirm disconnect</Text>
      ) : null}
      <Button
        testID="cloud-disconnect"
        label={
          disconnect.isPending
            ? 'Disconnecting…'
            : confirming
              ? 'Tap to confirm'
              : 'Disconnect from cloud'
        }
        variant="secondary"
        onPress={gate(onDisconnect)}
        disabled={disconnect.isPending || disabledProps.disabled}
      />
    </Card>
  );
}

function DisconnectedView({
  config,
  devicesRemoved,
}: {
  config: CloudSettings;
  devicesRemoved: number | null;
}) {
  const nav = useNavigation<DisconnectedNav>();
  const { gate, disabledProps } = useOnlineGate();

  return (
    <Card testID="cloud-status" title="Cloud" action={<StatusBadge connected={false} />}>
      {devicesRemoved != null ? (
        <Banner tone="info" testID="cloud-disconnect-result">
          {`Disconnected. ${devicesRemoved} push device${devicesRemoved === 1 ? '' : 's'} removed.`}
        </Banner>
      ) : null}
      <Field label="Cloud URL" value={config.cloudBaseUrl} mono />
      <Field label="Install UUID" value={config.installUuid} mono />
      {config.lastRegisterError ? (
        <Banner tone="err" title="Last registration error" testID="cloud-register-error">
          {config.lastRegisterError}
        </Banner>
      ) : null}
      <Button
        testID="cloud-connect"
        label="Connect to cloud"
        onPress={gate(() => nav.navigate('CloudConnect'))}
        disabled={disabledProps.disabled}
      />
    </Card>
  );
}

function CloudAdminView() {
  const t = useTokens();
  const q = useCloudSettings();
  const config = q.data?.config;
  const online = useIsOnline();
  const [devicesRemoved, setDevicesRemoved] = useState<number | null>(null);

  if (!online && q.data?.config === undefined) return <SettingsOfflineState />;
  if (q.isLoading || config === undefined) {
    return (
      <Text style={[text.bodySm, { color: t.textMuted, padding: 24, textAlign: 'center' }]}>
        Loading…
      </Text>
    );
  }
  if (q.isError) {
    return (
      <Banner tone="err" testID="cloud-load-error">
        Couldn&apos;t load cloud settings.
      </Banner>
    );
  }

  return config.enabled ? (
    <ConnectedView config={config} onDisconnected={setDevicesRemoved} />
  ) : (
    <DisconnectedView config={config} devicesRemoved={devicesRemoved} />
  );
}

export default function Cloud() {
  const navigation = useNavigation();
  const me = useMe();
  const online = useIsOnline();
  const isAdmin = me.data?.role === 'admin';

  return (
    <Screen
      testID="screen-cloud"
      title="Cloud connection"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        isAdmin && !online ? (
          <OfflineBanner message="Cloud connection opens again when you reconnect." />
        ) : undefined
      }
    >
      {me.data !== undefined && !isAdmin ? (
        <Banner tone="info" testID="cloud-readonly-note">
          Cloud connection requires an administrator account.
        </Banner>
      ) : isAdmin ? (
        <>
          <Lead>
            Connecting registers this installation with bookkeeprr cloud for push notifications and
            remote device features.
          </Lead>
          <View style={{ marginTop: 16 }}>
            <CloudAdminView />
          </View>
        </>
      ) : null}
    </Screen>
  );
}
