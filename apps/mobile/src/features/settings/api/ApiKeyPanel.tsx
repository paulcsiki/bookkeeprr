import { useState } from 'react';
import { Clipboard, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Copy, Eye, EyeOff, KeyRound, Terminal } from 'lucide-react-native';
import {
  Badge,
  Banner,
  Button,
  Card,
  CodeBox,
  Field,
  Lead,
  ListGroup,
  ListRow,
  toast,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { useApiKey, useMutateApiKey, useTestApiKey } from '@/api/hooks';
import type { ApiKeyTestResult } from '@/api/schemas';
import type { SettingsStackParamList } from '@/navigation/types';
import { ConfirmSheet } from '@/features/settings/server/ConfirmSheet';
import { agoLabel } from '@/features/settings/server/format';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

/** The key with all but its last four characters hidden. */
function masked(key: string): string {
  const prefix = key.startsWith('bkk_') ? 'bkk_' : '';
  return `${prefix}${'•'.repeat(20)}${key.slice(-4)}`;
}

/**
 * Settings > API access (admin): the one system key for scripts and
 * Readarr-compatible apps, the way to try it, and a way over to your own keys.
 * Regenerating and turning the key off confirm in sheets because every app that
 * uses the key breaks the moment it changes.
 */
export function ApiKeyPanel() {
  const t = useTokens();
  const nav = useNavigation<Nav>();
  const { state } = useAuth();
  const q = useApiKey();
  const mutate = useMutateApiKey();
  const testKey = useTestApiKey();
  const online = useIsOnline();
  const { gate } = useOnlineGate();

  const [revealed, setRevealed] = useState(false);
  const [confirm, setConfirm] = useState<'regen' | 'off' | null>(null);
  const [testResult, setTestResult] = useState<ApiKeyTestResult | null>(null);

  // After a mutation the query cache is updated in onSuccess; use mutate.data
  // while it is the fresher of the two.
  const live = mutate.data ?? q.data;
  const enabled = live?.enabled ?? false;
  const key = live?.key ?? '';
  const createdAt = live?.createdAt ?? null;
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';

  async function generate() {
    setConfirm(null);
    setTestResult(null);
    try {
      await mutate.mutateAsync('generate');
      setRevealed(true);
      toast({ message: 'API key generated', tone: 'ok' });
    } catch {
      /* shown through mutate.isError */
    }
  }
  async function turnOff() {
    setConfirm(null);
    setTestResult(null);
    try {
      await mutate.mutateAsync('disable');
      setRevealed(false);
      toast({ message: 'API key turned off' });
    } catch {
      /* shown through mutate.isError */
    }
  }
  async function runTest() {
    try {
      setTestResult(await testKey.mutateAsync(key));
    } catch {
      setTestResult({ ok: false, error: 'Could not reach the server.' });
    }
  }

  return (
    <SettingsQueryState
      testID="apikey"
      online={online}
      isLoading={q.isLoading}
      isError={q.isError}
      hasData={q.data !== undefined || mutate.data !== undefined}
      onRetry={() => void q.refetch()}
      errorTitle="Couldn't load the API key"
      skeletonHeight={200}
    >
      <Lead>
        One key for scripts and Readarr-compatible apps. Once a key exists, every API request must
        send it as X-Api-Key. The web and mobile apps use your sign-in instead.
      </Lead>
      <View style={{ marginTop: 16, gap: 16 }}>
        <Card
          testID="apikey-card"
          title="API key"
          desc="Authenticates the Readarr-compatible API and any script that talks to bookkeeprr."
          action={
            <Badge testID="apikey-status" tone={enabled ? 'ok' : 'neutral'}>
              {enabled ? 'Active' : 'Off'}
            </Badge>
          }
        >
          {enabled && key ? (
            <>
              <Field label="Key" {...(createdAt ? { hint: `Created ${agoLabel(createdAt)}` } : {})}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    height: 48,
                    paddingLeft: 14,
                    paddingRight: 2,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: t.border,
                    backgroundColor: t.elevated,
                  }}
                >
                  <Text
                    testID="apikey-value"
                    selectable
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontFamily: fonts.mono.regular,
                      fontSize: 13,
                      color: t.text,
                    }}
                  >
                    {revealed ? key : masked(key)}
                  </Text>
                  <Pressable
                    testID="apikey-reveal"
                    accessibilityRole="button"
                    accessibilityLabel={revealed ? 'Hide key' : 'Show key'}
                    onPress={() => setRevealed((r) => !r)}
                    style={{
                      width: 40,
                      height: 40,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {revealed ? (
                      <EyeOff size={16} color={t.textMuted} />
                    ) : (
                      <Eye size={16} color={t.textMuted} />
                    )}
                  </Pressable>
                  <Pressable
                    testID="apikey-copy"
                    accessibilityRole="button"
                    accessibilityLabel="Copy key"
                    onPress={() => {
                      Clipboard.setString(key);
                      toast({ message: 'API key copied' });
                    }}
                    style={{
                      width: 40,
                      height: 40,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Copy size={16} color={t.textMuted} />
                  </Pressable>
                </View>
              </Field>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  testID="apikey-test"
                  label="Test"
                  variant="secondary"
                  size="sm"
                  style={{ flex: 1 }}
                  loading={testKey.isPending}
                  disabled={!online}
                  onPress={gate(() => void runTest())}
                />
                <Button
                  testID="apikey-generate"
                  label="Regenerate"
                  variant="secondary"
                  size="sm"
                  style={{ flex: 1 }}
                  disabled={!online || mutate.isPending}
                  onPress={() => setConfirm('regen')}
                />
                <Button
                  testID="apikey-disable"
                  label="Turn off"
                  variant="secondary"
                  size="sm"
                  style={{ flex: 1 }}
                  disabled={!online || mutate.isPending}
                  onPress={() => setConfirm('off')}
                />
              </View>
            </>
          ) : (
            <>
              <Text style={[text.body, { fontSize: 14, color: t.textMuted }]}>
                No key yet. Until you generate one, the API only accepts signed-in requests.
              </Text>
              <Button
                testID="apikey-generate"
                label="Generate key"
                icon={KeyRound}
                loading={mutate.isPending}
                disabled={!online}
                onPress={gate(() => void generate())}
              />
            </>
          )}
          {testResult ? (
            <Banner
              tone={testResult.ok ? 'ok' : 'err'}
              title={testResult.ok ? 'Key is valid' : 'Key is invalid'}
              testID="apikey-test-result"
            >
              {testResult.note ??
                testResult.error ??
                (testResult.ok ? 'Authentication succeeded.' : 'Authentication failed.')}
            </Banner>
          ) : null}
          {mutate.isError ? (
            <Banner tone="err" testID="apikey-mutate-error">
              Could not update the API key. Please try again.
            </Banner>
          ) : null}
        </Card>

        <Card title="Try it" action={<Terminal size={16} color={t.textMuted} />}>
          <CodeBox
            testID="apikey-curl"
            wrap
            copyLabel="Copy example"
            value={`curl -H "X-Api-Key: $BOOKKEEPRR_KEY" \\\n  ${serverUrl}/api/readarr/v1/system/status`}
          />
          <Text style={[text.rowSub, { color: t.textMuted }]}>
            /api/health and /api/first-run never need a key.
          </Text>
        </Card>

        <ListGroup first>
          <ListRow
            testID="row-personal-keys"
            icon={KeyRound}
            label="Personal keys and AI agents"
            sub="Keys that act as you live in your Account."
            onPress={() => nav.navigate('MyApiKeys')}
          />
        </ListGroup>
      </View>

      <ConfirmSheet
        testID="apikey-regenerate-sheet"
        open={confirm === 'regen'}
        title="Regenerate the API key?"
        sub="The current key stops working immediately. Update every app that uses it."
        action="Regenerate"
        busy={mutate.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={() => void generate()}
      />
      <ConfirmSheet
        testID="apikey-disable-sheet"
        open={confirm === 'off'}
        title="Turn off the API key?"
        sub="Apps using the key lose access until you generate a new one."
        action="Turn off"
        busy={mutate.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={() => void turnOff()}
      />
    </SettingsQueryState>
  );
}
