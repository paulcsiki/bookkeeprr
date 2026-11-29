import { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Bot, KeyRound } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Button,
  Card,
  CodeBox,
  Field,
  Lead,
  ListGroup,
  ListRow,
  OfflineBanner,
  RowAction,
  Screen,
  Segmented,
  TextField,
  toast,
  useSheetHandoff,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { accountErrorMessage } from '@/api/hooks/useAccount';
import { useAgents, useCreateManualToken, useMcpUrl, useRevokeAgent } from '@/api/hooks';
import type { AgentAccess, AgentConnection } from '@/api/schemas';
import { RevealSheet } from '@/features/settings/personal/RevealSheet';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { ACCESS_LABEL, expiresLabel, usedLabel } from '@/features/settings/personal/format';
import { useIsOnline } from '@/features/system/online';

type Days = '7' | '30' | '90';
const DAYS: readonly { value: Days; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];
const ACCESS: readonly { value: AgentAccess; label: string }[] = [
  { value: 'full', label: 'Read and manage' },
  { value: 'read', label: 'Read only' },
];

/** Settings > AI agents: assistants connected through MCP that act as you. */
export function Agents() {
  const t = useTokens();
  const navigation = useNavigation();
  const online = useIsOnline();
  const agents = useAgents();
  const mcp = useMcpUrl();
  const revoke = useRevokeAgent();
  const createToken = useCreateManualToken();

  const [toRevoke, setToRevoke] = useState<AgentConnection | null>(null);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [name, setName] = useState('');
  const [access, setAccess] = useState<AgentAccess>('read');
  const [days, setDays] = useState<Days>('30');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const handoff = useSheetHandoff();

  function openToken() {
    setName('');
    setAccess('read');
    setDays('30');
    setTokenError(null);
    setTokenOpen(true);
  }
  async function submitToken() {
    setTokenError(null);
    try {
      const made = await createToken.mutateAsync({
        name: name.trim(),
        days: Number(days) as 7 | 30 | 90,
        access,
      });
      setTokenOpen(false);
      // The new value shows once the form sheet has gone (iOS).
      handoff(() => setRevealed(made.token));
    } catch (e) {
      setTokenError(accountErrorMessage(e, 'Could not create the token.'));
    }
  }
  async function confirmRevoke() {
    if (!toRevoke) return;
    const target = toRevoke;
    try {
      await revoke.mutateAsync(target.id);
      setToRevoke(null);
      toast({ message: `Disconnected ${target.name}` });
    } catch (e) {
      setToRevoke(null);
      toast({ message: accountErrorMessage(e, 'Could not disconnect it.'), tone: 'err' });
    }
  }

  const list = agents.data ?? [];
  return (
    <>
      <Screen
        testID="screen-agents"
        title="AI agents"
        back={{ label: 'Settings', onPress: () => navigation.goBack() }}
        banner={
          online ? undefined : (
            <OfflineBanner message="Your connected assistants open again when you reconnect." />
          )
        }
      >
        <Lead>
          AI assistants you&apos;ve connected through MCP can search, add and manage your library as
          you.
        </Lead>
        <View style={{ marginTop: 4 }}>
          <Card
            title="Connect an assistant"
            desc="Add this server to your assistant's MCP settings, then approve it when it asks."
            testID="agents-connect"
          >
            {mcp.data ? (
              <CodeBox value={mcp.data} copyLabel="Copy MCP address" testID="agents-mcp-url" />
            ) : (
              <Text
                testID="agents-mcp-unavailable"
                style={[text.rowSub, { fontSize: 13, color: t.textMuted }]}
              >
                {mcp.isError || !online
                  ? "The MCP address isn't available right now."
                  : 'Loading the address...'}
              </Text>
            )}
          </Card>
        </View>

        <SettingsQueryState
          testID="agents"
          online={online}
          isLoading={agents.isLoading}
          isError={agents.isError}
          hasData={agents.data !== undefined}
          onRetry={() => void agents.refetch()}
          errorTitle="Couldn't load your assistants"
        >
          {list.length === 0 ? (
            <Text
              testID="agents-empty"
              style={[text.body, { marginTop: 32, textAlign: 'center', color: t.textMuted }]}
            >
              No assistants connected.
            </Text>
          ) : (
            <ListGroup title="Connected" testID="agents-list">
              {list.map((a) => (
                <ListRow
                  key={a.id}
                  testID={`agent-${a.id}`}
                  icon={Bot}
                  label={a.name}
                  sub={`${ACCESS_LABEL[a.access]} · ${usedLabel(a.lastUsedAt)} · ${expiresLabel(a.expiresAt)}`}
                  {...(a.isManual ? { badge: { label: 'Manual', tone: 'warn' as const } } : {})}
                  trailing={
                    <RowAction
                      testID={`btn-revoke-agent-${a.id}`}
                      label="Revoke"
                      disabled={!online}
                      onPress={() => setToRevoke(a)}
                    />
                  }
                />
              ))}
            </ListGroup>
          )}
        </SettingsQueryState>

        <ListGroup foot="For a script or tool that cannot sign in through the browser.">
          <ListRow
            testID="row-agent-manual-token"
            icon={KeyRound}
            label="Create a token by hand"
            {...(online ? {} : { disabledReason: 'Needs connection' })}
            onPress={openToken}
          />
        </ListGroup>
      </Screen>

      <AdaptiveSheet
        testID="agent-token-sheet"
        open={tokenOpen}
        onClose={() => setTokenOpen(false)}
        label="Create a token"
        avoidKeyboard
        title="Create a token by hand"
        sub="It is shown once. Give it the least access it needs."
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
          <TextField
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Script via MCP"
            autoCapitalize="sentences"
            maxLength={100}
            testID="agent-token-name"
          />
          <Field label="Access">
            <Segmented
              label="Access"
              size="sm"
              value={access}
              onChange={setAccess}
              options={ACCESS}
              testID="agent-token-access"
            />
          </Field>
          <Field label="Expires after">
            <Segmented
              label="Expires after"
              size="sm"
              value={days}
              onChange={setDays}
              options={DAYS}
              testID="agent-token-days"
            />
          </Field>
          {tokenError ? (
            <Text style={[text.rowSub, { fontSize: 13, color: t.err }]} accessibilityRole="alert">
              {tokenError}
            </Text>
          ) : null}
          <Button
            testID="btn-create-agent-token"
            label="Create token"
            size="lg"
            disabled={name.trim() === '' || !online}
            loading={createToken.isPending}
            onPress={() => void submitToken()}
          />
        </View>
      </AdaptiveSheet>

      <RevealSheet
        testID="agent-token-reveal"
        open={revealed !== null}
        onClose={() => setRevealed(null)}
        title="Copy your token now"
        sub="You won't see it again. Store it somewhere safe."
        value={revealed ?? ''}
        copyLabel="Copy token"
      />

      <AdaptiveSheet
        testID="agent-revoke-sheet"
        open={toRevoke !== null}
        onClose={() => setToRevoke(null)}
        label="Disconnect assistant"
        title={`Disconnect ${toRevoke?.name ?? 'assistant'}?`}
        sub="It stops working straight away. You can connect it again later."
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
          <Button
            testID="btn-revoke-agent-confirm"
            label="Disconnect"
            variant="danger"
            size="lg"
            loading={revoke.isPending}
            onPress={() => void confirmRevoke()}
          />
        </View>
      </AdaptiveSheet>
    </>
  );
}

export default Agents;
