'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Database } from 'lucide-react';
import {
  CardBody,
  Conn,
  Row,
  SaveBar,
  Secret,
  SettingsCard,
  TestButton,
  TextIn,
  Toggle,
  useConnCheck,
  useDraft,
} from '@/components/settings/ui';
import type { ContentType } from '@/server/content-type';
import { apiFetch } from '@/lib/api-fetch';
import { readJson } from '@/lib/api-error';
import { TypeToggles } from './TypeToggles';

type Settings = {
  baseUrl: string | null;
  username: string | null;
  password: string | null;
  libraryId: string;
  contentTypes: ContentType[];
  enabled: boolean;
  configured: boolean;
};

const SETTINGS_KEY = ['library-sync-calibre-settings'];

/** Runs the saved-settings refresh test; resolves on success, throws the server's error. */
async function callTest(): Promise<void> {
  const r = await apiFetch('/api/settings/library-sync/calibre/test', { method: 'POST' });
  const result = (await readJson<{ ok?: boolean; error?: string }>(r)) ?? {
    ok: false,
    error: `HTTP ${r.status}`,
  };
  if (!result.ok) throw new Error(result.error ?? 'failed');
}

export function CalibreCard(): React.JSX.Element {
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async (): Promise<Settings> => {
      const r = await apiFetch('/api/settings/library-sync/calibre');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
  });

  if (!settings.data) {
    return (
      <SettingsCard title="Calibre Content Server" icon={Database}>
        <CardBody className="text-[13.5px] text-muted-foreground">Loading...</CardBody>
      </SettingsCard>
    );
  }
  return <CalibreForm data={settings.data} />;
}

type Draft = {
  baseUrl: string;
  username: string;
  password: string;
  passwordRemoved: boolean;
  libraryId: string;
  contentTypes: ContentType[];
  enabled: boolean;
};

function toDraft(data: Settings): Draft {
  return {
    baseUrl: data.baseUrl ?? '',
    username: data.username ?? '',
    password: '',
    passwordRemoved: false,
    libraryId: data.libraryId,
    contentTypes: data.contentTypes,
    enabled: data.enabled,
  };
}

function CalibreForm({ data }: { data: Settings }): React.JSX.Element {
  const qc = useQueryClient();
  const d = useDraft<Draft>(toDraft(data));

  const conn = useConnCheck(
    data.configured,
    async () => {
      await callTest();
      return 'Library refreshed';
    },
    { auto: false },
  );

  const save = useMutation({
    mutationFn: async () => {
      const r = await apiFetch('/api/settings/library-sync/calibre', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          baseUrl: d.v.baseUrl,
          username: d.v.username || null,
          // "" keeps the stored password; null clears it.
          password: d.v.passwordRemoved ? null : d.v.password,
          libraryId: d.v.libraryId,
          contentTypes: d.v.contentTypes,
          enabled: d.v.enabled,
        }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: async () => {
      toast.success('Saved');
      // Re-baseline from the server's view (an empty field means "keep", so the
      // stored value may differ from the draft); this also clears the password draft.
      await qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      const fresh = qc.getQueryData<Settings>(SETTINGS_KEY);
      d.commit(fresh ? toDraft(fresh) : { ...d.v, password: '', passwordRemoved: false });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  async function runTest(): Promise<string> {
    try {
      await callTest();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Calibre: ${msg}`);
      throw new Error(msg, { cause: err });
    }
    toast.success('Calibre: refresh triggered');
    return 'Refresh triggered';
  }

  const passwordStored = data.password !== null;

  return (
    <>
      <SettingsCard
        title="Calibre Content Server"
        desc="Trigger a library refresh in your Calibre Content Server when matching content is imported."
        icon={Database}
        right={
          <>
            <Conn state={conn.state} word={conn.word} detail={conn.detail} />
            <Toggle
              id="cb-enabled"
              label="Enable Calibre"
              on={d.v.enabled}
              onChange={(enabled) => d.patch({ enabled })}
            />
          </>
        }
      >
        {!d.v.enabled && (
          <CardBody className="text-[13.5px] text-muted-foreground">
            Off: these settings are saved but not used until you turn it on. You can still test the
            connection.
          </CardBody>
        )}
        <Row label="Server URL" htmlFor="cb-url">
          <TextIn
            id="cb-url"
            mono
            value={d.v.baseUrl}
            onChange={(baseUrl) => d.patch({ baseUrl })}
            placeholder="http://calibre.local:8080"
          />
        </Row>
        <Row label="Username" htmlFor="cb-username" help="Leave empty if Calibre has no login.">
          <TextIn
            id="cb-username"
            value={d.v.username}
            onChange={(username) => d.patch({ username })}
            autoComplete="off"
          />
        </Row>
        <Row label="Password">
          <Secret
            id="cb-password"
            label="Password"
            stored={passwordStored}
            value={d.v.password}
            onChange={(password) => d.patch({ password })}
            removed={d.v.passwordRemoved}
            onRemove={(passwordRemoved) => d.patch({ passwordRemoved, password: '' })}
          />
        </Row>
        <Row label="Library ID" htmlFor="cb-library" help="0 is the default Calibre library.">
          <TextIn
            id="cb-library"
            mono
            value={d.v.libraryId}
            onChange={(libraryId) => d.patch({ libraryId })}
            placeholder="0"
          />
        </Row>
        <Row label="Refresh after importing">
          <TypeToggles
            label="Refresh after importing"
            value={d.v.contentTypes}
            onChange={(contentTypes) => d.patch({ contentTypes })}
          />
        </Row>
        <CardBody className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <TestButton
            label="Send test refresh"
            okText="Refresh triggered"
            onTest={runTest}
            onState={conn.onState}
          />
          <span className="text-[12px] text-muted-foreground">
            {data.baseUrl ? 'Uses the saved settings.' : 'Save a server URL to test.'}
          </span>
        </CardBody>
      </SettingsCard>
      <SaveBar
        dirty={d.dirty}
        saving={save.isPending}
        onDiscard={d.reset}
        onSave={() => save.mutate()}
      />
    </>
  );
}
