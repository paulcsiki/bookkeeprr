import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { Badge, Button, Card, SecretField, TestButton, TextField, toast } from '@/components/kit';
import type { TestStatus } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import { useProwlarrConfig, useSaveProwlarr, useSyncProwlarr, useTestProwlarr } from '@/api/hooks';
import { SECRET_MASK } from '@/api/schemas';
import { useOnlineGate } from '@/features/system/online';

/**
 * Prowlarr connection (URL + stored API key), with Save, Test and Sync now.
 * Not part of the page save bar: the connection must be stored before a sync,
 * and the indexer list is saved from its own pages. A blank key keeps the
 * stored one; Test and Sync use the typed values when there are any.
 */
export function ProwlarrCard() {
  const t = useTokens();
  const q = useProwlarrConfig();
  const save = useSaveProwlarr();
  const testMut = useTestProwlarr();
  const syncMut = useSyncProwlarr();
  const { gate, disabledProps } = useOnlineGate();

  const config = q.data;
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [seeded, setSeeded] = useState(false);
  const [test, setTest] = useState<TestStatus>('idle');
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  useEffect(() => {
    if (config && !seeded) {
      setUrl(config.url);
      setApiKey('');
      setSeeded(true);
    }
  }, [config, seeded]);

  if (config === undefined || !seeded) return null;

  const stored = config.apiKey === SECRET_MASK;
  const dirty = url !== config.url || apiKey.trim() !== '';
  const connection = () => {
    const u = url.trim();
    const k = apiKey.trim();
    return { ...(u ? { url: u } : {}), ...(k ? { apiKey: k } : {}) };
  };
  const reset = () => {
    setTest('idle');
    setSyncMsg(null);
  };

  function onSave() {
    save.mutate(
      { url: url.trim(), apiKey },
      {
        onSuccess: () => {
          // Keep what was saved; reseeding from the cache could race the
          // refetch and put the old URL back.
          setUrl(url.trim());
          setApiKey('');
          reset();
          toast({ message: 'Prowlarr saved', tone: 'ok' });
        },
        onError: (e) =>
          toast({ message: apiErrorMessage(e, 'Could not save Prowlarr.'), tone: 'err' }),
      },
    );
  }
  function onTest() {
    setTest('busy');
    testMut.mutate(connection(), {
      onSuccess: (r) => setTest(r.ok ? 'ok' : 'fail'),
      onError: () => setTest('fail'),
    });
  }
  function onSync() {
    setSyncMsg(null);
    const conn = connection();
    syncMut.mutate(conn, {
      onSuccess: (r) => {
        // Sync with a typed URL and key stores them as the connection.
        if (conn.url && conn.apiKey) {
          setUrl(conn.url);
          setApiKey('');
        }
        setSyncMsg(`Added ${r.added} · updated ${r.updated} · disabled ${r.disabled}`);
        toast({ message: 'Prowlarr synced', tone: 'ok' });
      },
      onError: (e) =>
        toast({ message: apiErrorMessage(e, 'Could not sync from Prowlarr.'), tone: 'err' }),
    });
  }

  const status =
    url.trim() === '' && !stored ? (
      <Badge tone="neutral" size="md">
        Not set
      </Badge>
    ) : test === 'ok' ? (
      <Badge tone="ok" size="md">
        Connected
      </Badge>
    ) : test === 'fail' ? (
      <Badge tone="err" size="md">
        Not reachable
      </Badge>
    ) : (
      <Badge tone="neutral" size="md">
        Not tested
      </Badge>
    );

  return (
    <Card
      testID="prowlarr-card"
      title="Prowlarr"
      desc="Pull your indexers from Prowlarr and keep them in sync."
      action={status}
    >
      <TextField
        testID="prowlarr-url"
        label="Prowlarr URL"
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          reset();
        }}
        placeholder="http://prowlarr:9696"
        keyboardType="url"
        mono
      />
      <SecretField
        testID="prowlarr-apikey"
        label="API key"
        stored={stored}
        value={apiKey}
        onChangeText={(v) => {
          setApiKey(v);
          reset();
        }}
        hint="Prowlarr: Settings, General, Security."
      />
      {dirty ? (
        <Button
          testID="prowlarr-save"
          label="Save"
          size="lg"
          loading={save.isPending}
          disabled={disabledProps.disabled}
          onPress={gate(onSave)}
        />
      ) : null}
      <Button
        testID="prowlarr-sync"
        label={syncMut.isPending ? 'Syncing' : 'Sync now'}
        icon={RefreshCw}
        variant="secondary"
        size="lg"
        loading={syncMut.isPending}
        disabled={disabledProps.disabled}
        onPress={gate(onSync)}
      />
      {syncMsg ? (
        <Text
          testID="prowlarr-result"
          style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.ok }}
        >
          {syncMsg}
        </Text>
      ) : null}
      <TestButton
        testID="prowlarr-test"
        label="Test connection"
        status={test}
        disabled={disabledProps.disabled}
        onPress={gate(onTest)}
        okMessage="Prowlarr answered"
        failMessage="Could not reach Prowlarr"
      />
    </Card>
  );
}
