'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RefreshCw } from 'lucide-react';
import {
  CardBody,
  Conn,
  Row,
  SaveBar,
  Secret,
  SelectIn,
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
  apiToken: string | null;
  libraryId: string | null;
  contentTypes: ContentType[];
  enabled: boolean;
  configured: boolean;
};

type Library = { id: string; name: string; mediaType: 'book' };

const SETTINGS_KEY = ['library-sync-abs-settings'];

async function fetchLibraries(): Promise<Library[]> {
  const r = await apiFetch('/api/settings/library-sync/audiobookshelf/libraries');
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `HTTP ${r.status}`);
  }
  const body = (await r.json()) as { libraries: Library[] };
  return body.libraries;
}

export function AudiobookshelfCard(): React.JSX.Element {
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async (): Promise<Settings> => {
      const r = await apiFetch('/api/settings/library-sync/audiobookshelf');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
  });

  if (!settings.data) {
    return (
      <SettingsCard title="Audiobookshelf" icon={RefreshCw}>
        <CardBody className="text-[13.5px] text-muted-foreground">Loading...</CardBody>
      </SettingsCard>
    );
  }
  return <AudiobookshelfForm data={settings.data} />;
}

type Draft = {
  baseUrl: string;
  apiToken: string;
  tokenRemoved: boolean;
  libraryId: string;
  contentTypes: ContentType[];
  enabled: boolean;
};

function toDraft(data: Settings): Draft {
  return {
    baseUrl: data.baseUrl ?? '',
    apiToken: '',
    tokenRemoved: false,
    libraryId: data.libraryId ?? '',
    contentTypes: data.contentTypes,
    enabled: data.enabled,
  };
}

function AudiobookshelfForm({ data }: { data: Settings }): React.JSX.Element {
  const qc = useQueryClient();
  const d = useDraft<Draft>(toDraft(data));

  // URL, token and library saved: enough to list libraries and test, on or off.
  const connectionSaved =
    Boolean(data.baseUrl) && data.apiToken !== null && Boolean(data.libraryId);
  const canListLibraries = Boolean(data.baseUrl) && data.apiToken !== null;

  const libraries = useQuery({
    queryKey: ['library-sync-abs-libraries', canListLibraries],
    enabled: canListLibraries,
    queryFn: fetchLibraries,
  });

  // Status check: listing libraries is read-only, so it is safe to run on
  // every visit (the test below triggers a real library scan).
  const conn = useConnCheck(
    data.configured,
    async () => {
      const libs = await qc.fetchQuery({
        queryKey: ['library-sync-abs-libraries', canListLibraries],
        queryFn: fetchLibraries,
      });
      return `${libs.length} ${libs.length === 1 ? 'library' : 'libraries'}`;
    },
    { auto: true },
  );

  const save = useMutation({
    mutationFn: async () => {
      const r = await apiFetch('/api/settings/library-sync/audiobookshelf', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          baseUrl: d.v.baseUrl,
          // "" keeps the stored token; null clears it.
          apiToken: d.v.tokenRemoved ? null : d.v.apiToken,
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
      void qc.invalidateQueries({ queryKey: ['library-sync-abs-libraries'] });
      // Re-baseline from the server's view (an empty field means "keep", so the
      // stored value may differ from the draft); this also clears the token draft.
      await qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      const fresh = qc.getQueryData<Settings>(SETTINGS_KEY);
      d.commit(fresh ? toDraft(fresh) : { ...d.v, apiToken: '', tokenRemoved: false });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  async function runTest(): Promise<string> {
    let result: { ok?: boolean; error?: string };
    try {
      const r = await apiFetch('/api/settings/library-sync/audiobookshelf/test', {
        method: 'POST',
      });
      result = (await readJson<{ ok?: boolean; error?: string }>(r)) ?? {
        ok: false,
        error: `HTTP ${r.status}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg);
      throw new Error(msg, { cause: err });
    }
    if (result.ok) {
      toast.success('Audiobookshelf: scan triggered');
      return 'Scan triggered';
    }
    toast.error(`Audiobookshelf: ${result.error ?? 'failed'}`);
    throw new Error(result.error ?? 'failed');
  }

  const libs = libraries.data ?? [];
  const tokenStored = data.apiToken !== null;

  return (
    <>
      <SettingsCard
        title="Audiobookshelf"
        desc="Trigger a library scan in Audiobookshelf when matching content is imported."
        icon={RefreshCw}
        right={
          <>
            <Conn state={conn.state} word={conn.word} detail={conn.detail} />
            <Toggle
              id="abs-enabled"
              label="Enable Audiobookshelf"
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
        <Row label="Server URL" htmlFor="abs-url">
          <TextIn
            id="abs-url"
            mono
            value={d.v.baseUrl}
            onChange={(baseUrl) => d.patch({ baseUrl })}
            placeholder="http://audiobookshelf.local:13378"
          />
        </Row>
        <Row label="API token" help="Audiobookshelf: Settings, Users, your user, API token.">
          <Secret
            id="abs-token"
            label="API token"
            stored={tokenStored}
            value={d.v.apiToken}
            onChange={(apiToken) => d.patch({ apiToken })}
            removed={d.v.tokenRemoved}
            onRemove={(tokenRemoved) => d.patch({ tokenRemoved, apiToken: '' })}
          />
        </Row>
        <Row
          label="Library"
          htmlFor="abs-library"
          help={
            libs.length > 0
              ? `${libs.length} ${libs.length === 1 ? 'library' : 'libraries'} found`
              : 'Save the URL and token to load your libraries, or enter a library id.'
          }
        >
          {libs.length > 0 ? (
            <SelectIn
              id="abs-library"
              label="Library"
              value={d.v.libraryId}
              onChange={(libraryId) => d.patch({ libraryId })}
              options={[
                ...(libs.some((l) => l.id === d.v.libraryId)
                  ? []
                  : [{ v: d.v.libraryId, l: d.v.libraryId ? d.v.libraryId : '(select)' }]),
                ...libs.map((l) => ({ v: l.id, l: l.name })),
              ]}
            />
          ) : (
            <TextIn
              id="abs-library"
              mono
              value={d.v.libraryId}
              onChange={(libraryId) => d.patch({ libraryId })}
              placeholder="library id"
            />
          )}
        </Row>
        <Row label="Rescan after importing">
          <TypeToggles
            label="Rescan after importing"
            value={d.v.contentTypes}
            onChange={(contentTypes) => d.patch({ contentTypes })}
          />
        </Row>
        <CardBody className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <TestButton
            label="Send test scan"
            okText="Scan triggered"
            onTest={runTest}
            onState={conn.onState}
          />
          <span className="text-[12px] text-muted-foreground">
            {connectionSaved
              ? 'Uses the saved settings.'
              : 'Save a URL, token and library to test.'}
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
