'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { ArrowLeft, KeyRound, Loader2, Search, Server, Zap } from 'lucide-react';
import { CONTENT_TYPE_LABEL, CONTENT_TYPE_VAR } from '@bookkeeprr/ui';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CardBody,
  Cards,
  NumIn,
  PageHead,
  Row,
  Secret,
  SelectIn,
  SettingsCard,
  TextIn,
} from '@/components/settings/ui';
import { cn } from '@/lib/utils';
import type { IndexerView } from './IndexersList';
import { CONTENT_TYPES, type ContentType } from '@/server/content-type';

type Props = { mode: 'create' } | { mode: 'edit'; id: number };

type NyaaConfigForm = {
  kind: 'nyaa';
  queryTemplate: string;
  contentTypes: ContentType[];
  categoryByContentType: Partial<Record<ContentType, '3_1' | '3_3'>>;
  pollIntervalSeconds: number;
};

type FilelistConfigForm = {
  kind: 'filelist';
  queryTemplate: string;
  contentTypes: ContentType[];
  categoryByContentType: Partial<Record<ContentType, number>>;
  username: string;
  passkey: string;
  pollIntervalSeconds: number;
};

type TorznabConfigForm = {
  kind: 'torznab';
  queryTemplate: string;
  contentTypes: ContentType[];
  categoryByContentType: Partial<Record<ContentType, string>>;
  apiKey: string;
  pollIntervalSeconds: number;
  prowlarrIndexerId?: number;
};

type MamConfigForm = {
  kind: 'mam';
  queryTemplate: string;
  contentTypes: ContentType[];
  categoryByContentType: Partial<Record<ContentType, number>>;
  mamId: string;
  proxyUrl: string;
  searchIn: string[];
  pollIntervalSeconds: number;
};

type ConfigForm = NyaaConfigForm | FilelistConfigForm | TorznabConfigForm | MamConfigForm;

const TORZNAB_DEFAULT_CATEGORIES: Record<ContentType, string> = {
  manga: '7030',
  comic: '7030',
  light_novel: '7020',
  ebook: '7020',
  audiobook: '3030',
};

function defaultNyaa(): NyaaConfigForm {
  return {
    kind: 'nyaa',
    queryTemplate: '{title} {extra}',
    contentTypes: ['manga', 'comic'],
    categoryByContentType: { manga: '3_1', comic: '3_1' },
    pollIntervalSeconds: 900,
  };
}

function defaultFilelist(): FilelistConfigForm {
  return {
    kind: 'filelist',
    queryTemplate: '{title} {extra}',
    contentTypes: [],
    categoryByContentType: {},
    username: '',
    passkey: '',
    pollIntervalSeconds: 900,
  };
}

function defaultTorznab(): TorznabConfigForm {
  return {
    kind: 'torznab',
    queryTemplate: '{title} {extra}',
    contentTypes: [],
    categoryByContentType: {},
    apiKey: '',
    pollIntervalSeconds: 900,
  };
}

function defaultMam(): MamConfigForm {
  return {
    kind: 'mam',
    queryTemplate: '{title}',
    contentTypes: ['ebook', 'audiobook'],
    categoryByContentType: { ebook: 14, audiobook: 13 },
    mamId: '',
    proxyUrl: '',
    searchIn: ['title'],
    pollIntervalSeconds: 900,
  };
}

function parseCfg(raw: string, kind: string): ConfigForm {
  let obj: Record<string, unknown> = {};
  try {
    obj = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // empty
  }
  if (kind === 'torznab') {
    return {
      kind: 'torznab',
      queryTemplate: (obj.queryTemplate as string) ?? '{title} {extra}',
      contentTypes: (obj.contentTypes as ContentType[]) ?? [],
      categoryByContentType:
        (obj.categoryByContentType as Partial<Record<ContentType, string>>) ?? {},
      apiKey: '',
      pollIntervalSeconds: (obj.pollIntervalSeconds as number) ?? 900,
      ...(typeof obj.prowlarrIndexerId === 'number'
        ? { prowlarrIndexerId: obj.prowlarrIndexerId }
        : {}),
    };
  }
  if (kind === 'filelist') {
    return {
      kind: 'filelist',
      queryTemplate: (obj.queryTemplate as string) ?? '{title} {extra}',
      contentTypes: (obj.contentTypes as ContentType[]) ?? [],
      categoryByContentType:
        (obj.categoryByContentType as Partial<Record<ContentType, number>>) ?? {},
      username: (obj.username as string) ?? '',
      passkey: '',
      pollIntervalSeconds: (obj.pollIntervalSeconds as number) ?? 900,
    };
  }
  if (kind === 'mam') {
    return {
      kind: 'mam',
      queryTemplate: (obj.queryTemplate as string) ?? '{title}',
      contentTypes: (obj.contentTypes as ContentType[]) ?? [],
      categoryByContentType:
        (obj.categoryByContentType as Partial<Record<ContentType, number>>) ?? {},
      mamId: '',
      proxyUrl: (obj.proxyUrl as string) ?? '',
      searchIn: (obj.searchIn as string[]) ?? ['title'],
      pollIntervalSeconds: (obj.pollIntervalSeconds as number) ?? 900,
    };
  }
  return {
    kind: 'nyaa',
    queryTemplate: (obj.queryTemplate as string) ?? '{title} {extra}',
    contentTypes: (obj.contentTypes as ContentType[]) ?? ['manga', 'comic'],
    categoryByContentType: (obj.categoryByContentType as Partial<
      Record<ContentType, '3_1' | '3_3'>
    >) ?? { manga: '3_1', comic: '3_1' },
    pollIntervalSeconds: (obj.pollIntervalSeconds as number) ?? 900,
  };
}

/**
 * Multi-select for Torznab categories: shows the chosen categories as removable
 * chips and a dropdown to add from the indexer's discovered categories. Stores
 * the selection as a comma-separated id list (the torznab config format).
 */
function TorznabCategoryPicker({
  value,
  options,
  onChange,
}: {
  value: string;
  options: { id: string; label: string }[];
  onChange: (csv: string) => void;
}): React.JSX.Element {
  const selected = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const labelById = new Map(options.map((o) => [o.id, o.label]));
  const available = options.filter((o) => !selected.includes(o.id));
  const add = (id: string): void => {
    if (!selected.includes(id)) onChange([...selected, id].join(','));
  };
  const remove = (id: string): void => onChange(selected.filter((s) => s !== id).join(','));

  return (
    <div className="w-full min-w-0 space-y-1.5">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((id) => (
            <span
              key={id}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card pl-2 pr-1 text-[12.5px]"
            >
              <span className="font-mono">{id}</span>
              {labelById.get(id) && (
                <span className="text-muted-foreground">{labelById.get(id)}</span>
              )}
              <button
                type="button"
                onClick={() => remove(id)}
                aria-label={`Remove category ${id}`}
                className="ml-0.5 text-muted-foreground hover:text-foreground"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <Select value="" onValueChange={add}>
        <SelectTrigger>
          <SelectValue
            placeholder={selected.length ? 'Add another category…' : 'Select categories…'}
          />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {available.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-muted-foreground">All categories added</div>
          ) : (
            available.map((o) => (
              <SelectItem key={o.id} value={o.id}>
                <span className="font-mono">{o.id}</span> - {o.label}
              </SelectItem>
            ))
          )}
        </SelectContent>
      </Select>
    </div>
  );
}

export function IndexerForm(props: Props): React.JSX.Element {
  const router = useRouter();
  const qc = useQueryClient();
  const isCreate = props.mode === 'create';

  // Edit mode: source the indexer from the same query IndexersList uses.
  // Mirror IndexersList's queryKey AND fetcher exactly: queryKey ['indexers'],
  // GET /api/indexers, returning the unwrapped IndexerView[] (not the
  // { indexers } envelope) so a warm cache populated by IndexersList — the
  // common list→edit navigation path — has the shape this read expects.
  const listQ = useQuery<IndexerView[]>({
    queryKey: ['indexers'],
    queryFn: async () => {
      const r = await apiFetch('/api/indexers');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = (await r.json()) as { indexers: IndexerView[] };
      return body.indexers;
    },
    enabled: !isCreate,
  });
  const indexer = isCreate ? null : (listQ.data?.find((i) => i.id === props.id) ?? null);

  if (!isCreate && listQ.isLoading)
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  // Distinguish a failed fetch from a genuinely-missing indexer (parity with
  // the mobile EditIndexer screen): a network error must not read as "not found".
  if (!isCreate && listQ.isError && indexer === null)
    return <p className="text-sm text-muted-foreground">Could not load indexers.</p>;
  if (!isCreate && indexer === null)
    return <p className="text-sm text-muted-foreground">Indexer not found.</p>;

  // Mount the field state (which is seeded from `indexer`) only once the
  // indexer is resolved (or in create mode), so the lazy useState initializer
  // sees the real config.
  return <IndexerFormBody isCreate={isCreate} indexer={indexer} router={router} qc={qc} />;
}

function IndexerFormBody({
  isCreate,
  indexer,
  router,
  qc,
}: {
  isCreate: boolean;
  indexer: IndexerView | null;
  router: ReturnType<typeof useRouter>;
  qc: ReturnType<typeof useQueryClient>;
}): React.JSX.Element {
  function done(): void {
    void qc.invalidateQueries({ queryKey: ['indexers'] });
    router.push('/settings/indexers');
  }

  // Create-mode state
  const [createKind, setCreateKind] = useState<'nyaa' | 'filelist' | 'torznab' | 'mam'>('nyaa');
  const [createName, setCreateName] = useState('');
  const [createBaseUrl, setCreateBaseUrl] = useState('');

  // Config form — initialized from existing indexer or defaults
  const [form, setForm] = useState<ConfigForm>(() => {
    if (indexer !== null) return parseCfg(indexer.configJson, indexer.kind);
    return defaultNyaa();
  });

  const [torznabCaps, setTorznabCaps] = useState<
    { id: string; name: string; subcats: { id: string; name: string }[] }[] | null
  >(null);

  // Flattened discovered categories (parents + subcats) for the picker dropdown.
  const torznabCapOptions: { id: string; label: string }[] = (torznabCaps ?? []).flatMap((c) => [
    { id: c.id, label: c.name },
    ...c.subcats.map((s) => ({ id: s.id, label: `${c.name} / ${s.name}` })),
  ]);

  // When kind picker changes in create mode, reset form to matching defaults
  function handleKindChange(newKind: 'nyaa' | 'filelist' | 'torznab' | 'mam'): void {
    setCreateKind(newKind);
    setTorznabCaps(null);
    if (newKind === 'mam') {
      // MAM is a single host; the client targets it and the row stores it for provenance.
      setCreateBaseUrl('https://www.myanonamouse.net');
    }
    setForm(
      newKind === 'torznab'
        ? defaultTorznab()
        : newKind === 'filelist'
          ? defaultFilelist()
          : newKind === 'mam'
            ? defaultMam()
            : defaultNyaa(),
    );
  }

  function toggleType(ct: ContentType): void {
    setForm((prev) => {
      const next = { ...prev };
      if (next.contentTypes.includes(ct)) {
        next.contentTypes = next.contentTypes.filter((x) => x !== ct);
      } else {
        next.contentTypes = [...next.contentTypes, ct];
      }
      return next;
    });
  }

  function setCategory(ct: ContentType, value: string): void {
    setForm((prev) => {
      if (prev.kind === 'nyaa') {
        const cat = value === '3_3' ? '3_3' : '3_1';
        return { ...prev, categoryByContentType: { ...prev.categoryByContentType, [ct]: cat } };
      }
      if (prev.kind === 'torznab') {
        return { ...prev, categoryByContentType: { ...prev.categoryByContentType, [ct]: value } };
      }
      const n = Number(value);
      if (!Number.isFinite(n)) return prev;
      return { ...prev, categoryByContentType: { ...prev.categoryByContentType, [ct]: n } };
    });
  }

  const baseUrl = isCreate ? createBaseUrl : indexer!.baseUrl;
  const secretStored = indexer?.secretStored === true;

  const capsMutation = useMutation({
    mutationFn: async () => {
      if (form.kind !== 'torznab') throw new Error('Not a Torznab indexer');
      const r = await apiFetch('/api/indexers/torznab/caps', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // On edit the API key is masked (blank); pass the row id so the server
        // falls back to the stored key when the field wasn't re-entered.
        body: JSON.stringify({
          url: baseUrl,
          apiKey: form.apiKey,
          ...(indexer !== null ? { indexerId: indexer.id } : {}),
        }),
      });
      const body = (await r.json().catch(() => ({}))) as {
        categories?: { id: string; name: string; subcats: { id: string; name: string }[] }[];
        error?: string;
      };
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      return body.categories ?? [];
    },
    onSuccess: (categories) => {
      setTorznabCaps(categories);
      // Pre-fill empty mappings with defaults for the selected content types.
      setForm((prev) => {
        if (prev.kind !== 'torznab') return prev;
        const next = { ...prev.categoryByContentType };
        for (const ct of prev.contentTypes) {
          if (!next[ct]) next[ct] = TORZNAB_DEFAULT_CATEGORIES[ct];
        }
        return { ...prev, categoryByContentType: next };
      });
      toast.success(`Connected: ${categories.length} categories`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (isCreate) {
        const r = await apiFetch('/api/indexers', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            kind: createKind,
            name: createName,
            baseUrl: createBaseUrl,
            enabled: false,
            configJson: form,
          }),
        });
        if (!r.ok) {
          const body = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `HTTP ${r.status}`);
        }
      } else {
        const r = await apiFetch(`/api/indexers/${indexer!.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ configJson: form }),
        });
        if (!r.ok) {
          const body = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `HTTP ${r.status}`);
        }
      }
    },
    onSuccess: () => {
      toast.success(isCreate ? 'Indexer created' : 'Saved');
      done();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const title = isCreate ? 'Add indexer' : `Edit ${indexer!.name}`;
  const kind = isCreate ? createKind : form.kind;
  const managed = form.kind === 'torznab' && form.prowlarrIndexerId !== undefined;

  return (
    <>
      <PageHead
        title={title}
        desc={
          managed
            ? 'Managed by Prowlarr: its name and URL follow Prowlarr on each sync. Your changes to content types, categories, the query template, the poll interval and on/off are kept.'
            : isCreate
              ? 'New indexers start disabled. Turn them on from the indexer list once they are set up.'
              : undefined
        }
        actions={
          <Button variant="ghost" onClick={() => router.push('/settings/indexers')}>
            <ArrowLeft aria-hidden />
            Back to indexers
          </Button>
        }
      />
      <Cards>
        {isCreate && (
          <SettingsCard title="Indexer" icon={Server}>
            <Row label="Kind" htmlFor="kind">
              <SelectIn
                id="kind"
                label="Kind"
                value={createKind}
                onChange={(v) => handleKindChange(v as 'nyaa' | 'filelist' | 'torznab' | 'mam')}
                options={[
                  { v: 'nyaa', l: 'Nyaa' },
                  { v: 'filelist', l: 'FileList' },
                  { v: 'torznab', l: 'Torznab (Prowlarr/Jackett)' },
                  { v: 'mam', l: 'MyAnonaMouse' },
                ]}
              />
            </Row>
            <Row label="Name" htmlFor="name">
              <TextIn
                id="name"
                value={createName}
                onChange={setCreateName}
                placeholder="e.g. Nyaa"
              />
            </Row>
            <Row
              label={createKind === 'torznab' ? 'Torznab URL' : 'Base URL'}
              htmlFor="baseUrl"
              help={
                createKind === 'torznab' ? (
                  <>
                    The Torznab endpoint of a single Prowlarr/Jackett indexer, e.g.{' '}
                    <code className="font-mono">http://prowlarr:9696/1/api</code>.
                  </>
                ) : undefined
              }
            >
              <TextIn
                id="baseUrl"
                mono
                value={createBaseUrl}
                onChange={setCreateBaseUrl}
                placeholder={
                  createKind === 'torznab'
                    ? 'e.g. http://prowlarr:9696/1/api'
                    : 'e.g. https://nyaa.si'
                }
              />
            </Row>
          </SettingsCard>
        )}

        {(kind === 'torznab' || kind === 'filelist' || kind === 'mam') && (
          <SettingsCard title="Credentials" icon={KeyRound}>
            {form.kind === 'torznab' && (
              <>
                <Row label="API key">
                  <Secret
                    id="apiKey"
                    label="API key"
                    stored={secretStored}
                    value={form.apiKey}
                    onChange={(v) => setForm((prev) => ({ ...prev, apiKey: v }))}
                    placeholder="Torznab API key"
                  />
                </Row>
                <CardBody className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    onClick={() => capsMutation.mutate()}
                    disabled={capsMutation.isPending || !baseUrl}
                  >
                    {capsMutation.isPending ? (
                      <Loader2 className="animate-spin" aria-hidden />
                    ) : (
                      <Zap aria-hidden />
                    )}
                    {capsMutation.isPending ? 'Connecting...' : 'Fetch capabilities'}
                  </Button>
                  <span className="text-[12.5px] text-muted-foreground">
                    Tests the connection and discovers Newznab categories.
                  </span>
                </CardBody>
              </>
            )}
            {form.kind === 'filelist' && (
              <>
                <Row label="Username" htmlFor="username">
                  <TextIn
                    id="username"
                    value={form.username}
                    onChange={(v) => setForm((prev) => ({ ...prev, username: v }))}
                    autoComplete="off"
                  />
                </Row>
                <Row label="Passkey">
                  <Secret
                    id="passkey"
                    label="Passkey"
                    stored={secretStored}
                    value={form.passkey}
                    onChange={(v) => setForm((prev) => ({ ...prev, passkey: v }))}
                  />
                </Row>
              </>
            )}
            {form.kind === 'mam' && (
              <>
                <Row
                  label="mam_id session"
                  help="The session is IP/ASN-locked. Create a dedicated session in MAM's security settings."
                >
                  <Secret
                    id="mamId"
                    label="mam_id session"
                    stored={secretStored}
                    value={form.mamId}
                    onChange={(v) => setForm((prev) => ({ ...prev, mamId: v }))}
                    placeholder="mam_id cookie value"
                  />
                </Row>
                <Row
                  label="gluetun HTTP proxy URL"
                  htmlFor="proxyUrl"
                  help="Search and .torrent downloads egress through this proxy so MAM sees the same IP as qBittorrent's announce. Leave empty to egress directly (dev only)."
                >
                  <TextIn
                    id="proxyUrl"
                    mono
                    value={form.proxyUrl}
                    onChange={(v) => setForm((prev) => ({ ...prev, proxyUrl: v }))}
                    placeholder="http://gluetun-httpproxy.media.svc.cluster.local:8888"
                  />
                </Row>
              </>
            )}
          </SettingsCard>
        )}

        <SettingsCard title="Searching" icon={Search}>
          <Row
            label="Query template"
            htmlFor="template"
            help={
              <>
                Tokens: <code className="font-mono">{'{title}'}</code>,{' '}
                <code className="font-mono">{'{extra}'}</code>.
              </>
            }
          >
            <TextIn
              id="template"
              mono
              value={form.queryTemplate}
              onChange={(v) => setForm((prev) => ({ ...prev, queryTemplate: v }))}
            />
          </Row>
          <Row label="Search for" help="Content types this indexer is used for." stack>
            <div className="flex flex-wrap gap-1.5">
              {CONTENT_TYPES.map((ct) => {
                const on = form.contentTypes.includes(ct);
                return (
                  <button
                    key={ct}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleType(ct)}
                    className={cn(
                      'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition-colors',
                      on
                        ? 'bg-elevated text-foreground'
                        : 'border-border text-muted-foreground hover:text-foreground',
                    )}
                    style={on ? { borderColor: `var(${CONTENT_TYPE_VAR[ct]})` } : undefined}
                  >
                    <span
                      className="size-2 rounded-[2px]"
                      style={{ background: `var(${CONTENT_TYPE_VAR[ct]})` }}
                      aria-hidden
                    />
                    {CONTENT_TYPE_LABEL[ct]}
                  </button>
                );
              })}
            </div>
          </Row>
          {form.contentTypes.map((ct) => (
            <Row key={ct} label={`${CONTENT_TYPE_LABEL[ct]} category`}>
              {form.kind === 'nyaa' ? (
                <SelectIn
                  label={`${CONTENT_TYPE_LABEL[ct]} category`}
                  value={form.categoryByContentType[ct] ?? '3_1'}
                  onChange={(v) => setCategory(ct, v)}
                  options={[
                    { v: '3_1', l: '3_1 - Literature (English-translated)' },
                    { v: '3_3', l: '3_3 - Literature (Raw)' },
                  ]}
                />
              ) : form.kind === 'torznab' ? (
                torznabCapOptions.length > 0 ? (
                  <TorznabCategoryPicker
                    value={form.categoryByContentType[ct] ?? ''}
                    options={torznabCapOptions}
                    onChange={(csv) => setCategory(ct, csv)}
                  />
                ) : (
                  <TextIn
                    mono
                    label={`${CONTENT_TYPE_LABEL[ct]} category`}
                    value={form.categoryByContentType[ct] ?? ''}
                    onChange={(v) => setCategory(ct, v)}
                    placeholder="Fetch capabilities to pick categories, or enter ids"
                  />
                )
              ) : (
                <TextIn
                  mono
                  type="number"
                  label={`${CONTENT_TYPE_LABEL[ct]} category`}
                  value={String(form.categoryByContentType[ct] ?? '')}
                  onChange={(v) => setCategory(ct, v)}
                  placeholder="numeric category id"
                />
              )}
            </Row>
          ))}
          <Row
            label="Poll every"
            help={`60 to 86400 seconds (${Math.round(form.pollIntervalSeconds / 60)} min).`}
          >
            <NumIn
              id="pollInterval"
              label="Poll every (seconds)"
              unit="s"
              min={60}
              max={86400}
              step={60}
              value={form.pollIntervalSeconds}
              onChange={(n) => setForm((prev) => ({ ...prev, pollIntervalSeconds: n }))}
            />
          </Row>
        </SettingsCard>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => router.push('/settings/indexers')}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="rounded-lg px-4 font-semibold"
          >
            {mutation.isPending && <Loader2 className="animate-spin" aria-hidden />}
            {mutation.isPending ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </Cards>
    </>
  );
}
