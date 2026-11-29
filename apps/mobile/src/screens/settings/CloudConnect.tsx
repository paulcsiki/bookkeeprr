import { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Banner, Button, Card, Lead, Screen, SwitchRow } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { useCloudConnect, useCloudTerms, useCloudSettings } from '@/api/hooks';
import { ApiError } from '@/api/client';
import type { SettingsStackParamList } from '@/navigation/types';
import { useOnlineGate } from '@/features/system/online';

type Nav = NativeStackNavigationProp<SettingsStackParamList, 'CloudConnect'>;

/**
 * Full-screen consent form to connect this installation to cloud. Reachable only
 * from the disconnected cloud view; reads the cloud base URL from the same cloud
 * settings query the host screen uses, fetches the live terms, and requires both
 * the EULA and Privacy toggles before the connect mutation is enabled. Pushed
 * onto the SettingsStack; pops back on success or cancel.
 */
export default function CloudConnect() {
  const t = useTokens();
  const nav = useNavigation<Nav>();
  const settingsQuery = useCloudSettings();
  const cloudBaseUrl = settingsQuery.data?.config.cloudBaseUrl ?? null;
  const connect = useCloudConnect();
  const { gate, disabledProps } = useOnlineGate();
  const termsQuery = useCloudTerms();
  const terms = termsQuery.data?.terms ?? null;
  const [eulaOk, setEulaOk] = useState(false);
  const [privacyOk, setPrivacyOk] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ready = terms !== null && eulaOk && privacyOk;

  async function submit() {
    if (!ready || !terms) return;
    setErr(null);
    try {
      await connect.mutateAsync({
        acceptedEulaVersion: terms.eulaVersion,
        acceptedPrivacyVersion: terms.privacyVersion,
      });
      nav.goBack();
    } catch (e) {
      setErr(
        e instanceof ApiError
          ? ((e.body as { message?: string })?.message ?? 'Could not connect to cloud')
          : 'Could not connect to cloud',
      );
    }
  }

  return (
    <Screen
      testID="screen-cloud-connect"
      title="Connect to cloud"
      back={{ label: 'Cloud connection', onPress: () => nav.goBack() }}
    >
      <Lead>
        Connecting registers this installation and provisions a tenant ID. Push notifications and
        remote device features will be enabled.
      </Lead>
      <View style={{ marginTop: 16, gap: 16 }}>
        {cloudBaseUrl ? (
          <Text style={[text.mono, { color: t.textMuted }]}>{cloudBaseUrl}</Text>
        ) : settingsQuery.isLoading && !settingsQuery.isError ? (
          <Text style={[text.bodySm, { color: t.textMuted }]}>Loading…</Text>
        ) : null}

        {err ? (
          <Banner tone="err" testID="cloud-connect-error">
            {err}
          </Banner>
        ) : null}

        {termsQuery.isError ? (
          <Banner tone="err" testID="cloud-terms-error">
            Could not fetch the current terms from cloud. Try again later.
          </Banner>
        ) : null}

        {!terms && !termsQuery.isError ? (
          <Text testID="cloud-terms-loading" style={[text.bodySm, { color: t.textMuted }]}>
            Loading terms…
          </Text>
        ) : null}

        {terms ? (
          <Card title="Terms">
            <SwitchRow
              testID="cloud-accept-eula"
              label={`I accept the EULA (v${terms.eulaVersion})`}
              on={eulaOk}
              onChange={setEulaOk}
            />
            <SwitchRow
              testID="cloud-accept-privacy"
              label={`I accept the Privacy Policy (v${terms.privacyVersion})`}
              on={privacyOk}
              onChange={setPrivacyOk}
            />
          </Card>
        ) : null}

        <Button
          testID="cloud-connect-submit"
          label={connect.isPending ? 'Connecting…' : 'Connect'}
          size="lg"
          onPress={gate(submit)}
          disabled={!ready || connect.isPending || disabledProps.disabled}
        />
        <Button
          testID="cloud-connect-cancel"
          label="Cancel"
          variant="ghost"
          onPress={() => nav.goBack()}
        />
      </View>
    </Screen>
  );
}
