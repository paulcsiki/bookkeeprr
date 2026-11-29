'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, Search, Trash2 } from 'lucide-react';
import { ContentTypePill } from '@bookkeeprr/ui';
import type { ContentType } from '@bookkeeprr/types';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { RelativeTime } from '@/components/RelativeTime';
import { SegEnd, StatusPill, Toggle } from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { cn } from '@/lib/utils';

export type IndexerView = {
  id: number;
  kind: string;
  name: string;
  baseUrl: string;
  enabled: boolean;
  configJson: string;
  /** Whether the kind's secret (API key, passkey, mam_id) is stored. */
  secretStored?: boolean;
  lastRssAt: string | null;
};

type Props = { initial: IndexerView[] };

type Filter = 'all' | 'on' | 'off';

const KIND_LABEL: Record<string, string> = {
  nyaa: 'Nyaa',
  filelist: 'FileList',
  torznab: 'Torznab',
  mam: 'MAM',
};

function pollMinutes(configJson: string): number {
  try {
    const v = JSON.parse(configJson) as { pollIntervalSeconds?: unknown };
    if (typeof v.pollIntervalSeconds === 'number') {
      return Math.round(v.pollIntervalSeconds / 60);
    }
  } catch {
    // ignore
  }
  return 15;
}

function parseCfg(ix: IndexerView): {
  kind: string;
  queryTemplate: string;
  contentTypes: ContentType[];
  viaProwlarr: boolean;
} {
  try {
    const obj = JSON.parse(ix.configJson) as Record<string, unknown>;
    const kind = (obj.kind as string) ?? ix.kind;
    return {
      kind,
      queryTemplate: (obj.queryTemplate as string) ?? '?',
      contentTypes: (obj.contentTypes as ContentType[]) ?? [],
      viaProwlarr: kind === 'torznab' && typeof obj.prowlarrIndexerId === 'number',
    };
  } catch {
    return { kind: ix.kind, queryTemplate: '?', contentTypes: [], viaProwlarr: false };
  }
}

export function IndexersList({ initial }: Props): React.JSX.Element {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const { data } = useQuery({
    queryKey: ['indexers'],
    queryFn: async () => {
      const r = await apiFetch('/api/indexers');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = (await r.json()) as { indexers: IndexerView[] };
      return body.indexers;
    },
    initialData: initial,
  });
  const toggleMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: number; enabled: boolean }) => {
      const r = await apiFetch(`/api/indexers/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['indexers'] });
      toast.success('Indexer updated');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function handleDelete(id: number): void {
    void apiFetch(`/api/indexers/${id}`, { method: 'DELETE' }).then((r) => {
      if (r.ok) {
        void qc.invalidateQueries({ queryKey: ['indexers'] });
        toast.success('Indexer deleted');
      } else {
        toast.error(`Delete failed (${r.status})`);
      }
    });
  }

  const needle = q.trim().toLowerCase();
  const shown = data
    .filter((r) => (filter === 'all' ? true : filter === 'on' ? r.enabled : !r.enabled))
    .filter(
      (r) =>
        needle === '' ||
        r.name.toLowerCase().includes(needle) ||
        r.baseUrl.toLowerCase().includes(needle),
    );
  const onCount = data.filter((r) => r.enabled).length;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3.5">
        <h2 className="text-[15.5px] font-semibold text-foreground">
          Indexers{' '}
          <span className="font-mono text-[13px] font-normal text-muted-foreground">
            {onCount} of {data.length} on
          </span>
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex h-9 w-[220px] max-w-full items-center gap-2 rounded-lg border border-input bg-sunken px-2.5 focus-within:border-primary">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter indexers"
              aria-label="Filter indexers"
              className="w-full min-w-0 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </label>
          <SegEnd<Filter>
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { v: 'all', l: 'All' },
              { v: 'on', l: 'Enabled' },
              { v: 'off', l: 'Disabled' },
            ]}
          />
        </div>
      </header>
      <ul>
        {data.length === 0 ? (
          <li className="p-10 text-center text-[14px] text-muted-foreground">
            No indexers configured. Add one, or sync them from Prowlarr.
          </li>
        ) : shown.length === 0 ? (
          <li className="p-10 text-center text-[14px] text-muted-foreground">No indexers match.</li>
        ) : null}
        {shown.map((ix) => {
          const cfg = parseCfg(ix);
          return (
            <li
              key={ix.id}
              className={cn(
                'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t border-border px-5 py-3.5 first:border-t-0 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.1fr)_170px_auto]',
                !ix.enabled && 'opacity-60',
              )}
            >
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      ix.enabled ? 'bg-ok' : 'bg-muted-foreground',
                    )}
                    aria-hidden
                  />
                  <span className="truncate text-[14.5px] font-semibold text-foreground">
                    {ix.name}
                  </span>
                  {cfg.viaProwlarr ? (
                    <StatusPill tone="muted">via Prowlarr</StatusPill>
                  ) : (
                    <StatusPill tone="primary">{KIND_LABEL[cfg.kind] ?? cfg.kind}</StatusPill>
                  )}
                </div>
                <div className="mt-0.5 truncate pl-4 font-mono text-[12px] text-muted-foreground">
                  {ix.baseUrl}
                </div>
                <div className="mt-0.5 truncate pl-4 text-[12px] text-muted-foreground">
                  Template <code className="font-mono text-foreground">{cfg.queryTemplate}</code>
                </div>
              </div>
              <div className="hidden min-w-0 lg:block">
                {cfg.contentTypes.length > 0 ? (
                  <span className="flex flex-wrap gap-1">
                    {cfg.contentTypes.map((t) => (
                      <ContentTypePill key={t} type={t} />
                    ))}
                  </span>
                ) : (
                  <span className="text-[12.5px] text-muted-foreground">No content types</span>
                )}
              </div>
              <div className="hidden font-mono text-[12px] text-muted-foreground lg:block">
                <div>
                  Polled {ix.lastRssAt ? <RelativeTime date={ix.lastRssAt} /> : <span>never</span>}
                </div>
                <div>every {pollMinutes(ix.configJson)} min</div>
              </div>
              <div className="flex items-center gap-1">
                <Toggle
                  label={`Enable ${ix.name}`}
                  on={ix.enabled}
                  disabled={toggleMutation.isPending}
                  onChange={(v) => toggleMutation.mutate({ id: ix.id, enabled: v })}
                />
                <Link
                  href={`/settings/indexers/${ix.id}`}
                  aria-label={`Edit ${ix.name}`}
                  className="ml-2 grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground"
                >
                  <Pencil className="size-4" aria-hidden />
                </Link>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Delete ${ix.name}`}
                      className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-err"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete indexer?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Delete the &quot;{ix.name}&quot; indexer? This also removes its releases.
                        This cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => handleDelete(ix.id)}>
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
