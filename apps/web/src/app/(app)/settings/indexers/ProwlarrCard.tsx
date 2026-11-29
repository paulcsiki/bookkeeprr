'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Link2, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CardBody,
  Conn,
  Row,
  Secret,
  SettingsCard,
  TestButton,
  TextIn,
  useConnCheck,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';

type Props = { initialUrl: string; hasKey: boolean };

type SyncSummary = { added: number; updated: number; disabled: number };

/** POST the Prowlarr test; blank fields fall back to the stored connection server-side. */
async function testProwlarr(body: { url?: string; apiKey?: string }): Promise<void> {
  const r = await apiFetch('/api/indexers/prowlarr/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((b as { error?: string }).error ?? `HTTP ${r.status}`);
}

export function ProwlarrCard({ initialUrl, hasKey }: Props): React.JSX.Element {
  const qc = useQueryClient();
  // What the server has stored (sync persists a URL + key pair).
  const [stored, setStored] = useState({ url: initialUrl, hasKey });
  const [url, setUrl] = useState(initialUrl);
  const [apiKey, setApiKey] = useState('');

  // Auto check the stored connection (an empty body uses the stored URL and key).
  const conn = useConnCheck(stored.url !== '' && stored.hasKey, () => testProwlarr({}), {
    auto: true,
  });

  const syncMutation = useMutation({
    mutationFn: async () => {
      const body = apiKey.length > 0 ? { url, apiKey } : {};
      const r = await apiFetch('/api/indexers/prowlarr/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((b as { error?: string }).error ?? `HTTP ${r.status}`);
      return b as SyncSummary;
    },
    onSuccess: (summary) => {
      toast.success(
        `Added ${summary.added} · updated ${summary.updated} · disabled ${summary.disabled}`,
      );
      // A typed key was saved together with the URL by the sync.
      if (apiKey.length > 0) setStored({ url, hasKey: true });
      setApiKey('');
      conn.onState('ok');
      void qc.invalidateQueries({ queryKey: ['indexers'] });
    },
    onError: (e: Error) => toast.error(`Sync failed: ${e.message}`),
  });

  const canTest = url.length > 0 && (apiKey.length > 0 || stored.hasKey);

  return (
    <SettingsCard
      title="Prowlarr"
      desc="Pull your indexers from Prowlarr and keep them in sync. Synced indexers are tagged via Prowlarr in the list below."
      icon={Link2}
      right={
        <>
          <Conn state={conn.state} word={conn.word} detail={conn.detail} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending}
          >
            {syncMutation.isPending ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <RefreshCw aria-hidden />
            )}
            {syncMutation.isPending ? 'Syncing...' : 'Sync now'}
          </Button>
        </>
      }
    >
      <Row label="Prowlarr URL" htmlFor="prowlarr-url">
        <TextIn
          id="prowlarr-url"
          mono
          value={url}
          onChange={setUrl}
          placeholder="http://prowlarr:9696"
        />
      </Row>
      <Row
        label="API key"
        help="Prowlarr, Settings, General, Security. A new key is saved with the URL when you sync."
      >
        <Secret
          id="prowlarr-apikey"
          label="API key"
          stored={stored.hasKey}
          value={apiKey}
          onChange={setApiKey}
        />
      </Row>
      <CardBody>
        <TestButton
          disabled={!canTest}
          onState={conn.onState}
          onTest={() => testProwlarr({ url, apiKey })}
        />
      </CardBody>
    </SettingsCard>
  );
}
