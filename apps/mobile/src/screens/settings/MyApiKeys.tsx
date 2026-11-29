import { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { KeyRound, Plus } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Button,
  Lead,
  ListGroup,
  ListRow,
  OfflineBanner,
  RowAction,
  Screen,
  TextField,
  toast,
  useSheetHandoff,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { accountErrorMessage } from '@/api/hooks/useAccount';
import { useCreatePersonalApiKey, usePersonalApiKeys, useRevokePersonalApiKey } from '@/api/hooks';
import type { PersonalApiKey } from '@/api/schemas';
import { RevealSheet } from '@/features/settings/personal/RevealSheet';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { maskedKey, usedLabel } from '@/features/settings/personal/format';
import { useIsOnline } from '@/features/system/online';

/** Settings > API keys: your personal keys for scripts and tools. */
export function MyApiKeys() {
  const t = useTokens();
  const navigation = useNavigation();
  const online = useIsOnline();
  const keys = usePersonalApiKeys();
  const create = useCreatePersonalApiKey();
  const revoke = useRevokePersonalApiKey();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const handoff = useSheetHandoff();
  const [toRevoke, setToRevoke] = useState<PersonalApiKey | null>(null);

  function openCreate() {
    setName('');
    setCreateError(null);
    setCreateOpen(true);
  }
  async function submitCreate() {
    setCreateError(null);
    try {
      const made = await create.mutateAsync(name.trim());
      setCreateOpen(false);
      // The new value shows once the form sheet has gone (iOS).
      handoff(() => setRevealed(made.plaintext));
    } catch (e) {
      setCreateError(accountErrorMessage(e, 'Could not create the key.'));
    }
  }
  async function confirmRevoke() {
    if (!toRevoke) return;
    const target = toRevoke;
    try {
      await revoke.mutateAsync(target.id);
      setToRevoke(null);
      toast({ message: 'Key revoked' });
    } catch (e) {
      setToRevoke(null);
      toast({ message: accountErrorMessage(e, 'Could not revoke the key.'), tone: 'err' });
    }
  }

  const list = keys.data ?? [];
  return (
    <>
      <Screen
        testID="screen-my-api-keys"
        title="API keys"
        back={{ label: 'Settings', onPress: () => navigation.goBack() }}
        banner={
          online ? undefined : <OfflineBanner message="Your keys open again when you reconnect." />
        }
      >
        <Lead>Personal keys for scripts and tools that act as you. Treat them like passwords.</Lead>
        <View style={{ marginTop: 16 }}>
          <Button
            testID="btn-new-api-key"
            label="New API key"
            icon={Plus}
            size="lg"
            disabled={!online}
            onPress={openCreate}
          />
        </View>
        <SettingsQueryState
          testID="api-keys"
          online={online}
          isLoading={keys.isLoading}
          isError={keys.isError}
          hasData={keys.data !== undefined}
          onRetry={() => void keys.refetch()}
          errorTitle="Couldn't load your keys"
        >
          {list.length === 0 ? (
            <Text
              testID="api-keys-empty"
              style={[text.body, { marginTop: 32, textAlign: 'center', color: t.textMuted }]}
            >
              No API keys yet.
            </Text>
          ) : (
            <ListGroup title="Your keys" testID="api-keys-list">
              {list.map((k) => (
                <ListRow
                  key={k.id}
                  testID={`api-key-${k.id}`}
                  icon={KeyRound}
                  label={k.name}
                  sub={`${maskedKey(k.keyPrefix)} · ${usedLabel(k.lastUsedAt)}`}
                  trailing={
                    <RowAction
                      testID={`btn-revoke-key-${k.id}`}
                      label="Revoke"
                      disabled={!online}
                      onPress={() => setToRevoke(k)}
                    />
                  }
                />
              ))}
            </ListGroup>
          )}
        </SettingsQueryState>
      </Screen>

      <AdaptiveSheet
        testID="api-key-create-sheet"
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        label="New API key"
        avoidKeyboard
        title="New API key"
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
          <TextField
            label="Name"
            value={name}
            onChangeText={setName}
            helper="So you remember what uses it."
            placeholder="e.g. Home Assistant"
            autoCapitalize="sentences"
            maxLength={100}
            error={createError ?? undefined}
            testID="api-key-name"
          />
          <Button
            testID="btn-create-api-key"
            label="Create key"
            size="lg"
            disabled={name.trim() === '' || !online}
            loading={create.isPending}
            onPress={() => void submitCreate()}
          />
        </View>
      </AdaptiveSheet>

      <RevealSheet
        testID="api-key-reveal"
        open={revealed !== null}
        onClose={() => setRevealed(null)}
        title="Copy your key now"
        sub="You won't see it again. Store it somewhere safe."
        value={revealed ?? ''}
        copyLabel="Copy key"
      />

      <AdaptiveSheet
        testID="api-key-revoke-sheet"
        open={toRevoke !== null}
        onClose={() => setToRevoke(null)}
        label="Revoke key"
        title={`Revoke ${toRevoke?.name ?? 'key'}?`}
        sub="Anything using this key stops working straight away."
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
          <Button
            testID="btn-revoke-key-confirm"
            label="Revoke key"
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

export default MyApiKeys;
