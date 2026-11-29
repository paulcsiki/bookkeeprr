'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Inbox, Pause, Play, RefreshCw, Trash2, X } from 'lucide-react';
import { EmptyState } from '@bookkeeprr/ui';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAddDialog } from '@/components/add/AddDialogProvider';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import { ActivityRowCard, type ActivityRow } from './ActivityRowCard';
import { FailureBanner } from './FailureBanner';
import { FailureGroups } from './FailureGroups';
import { useRetry } from './useRetry';

type Filter = 'all' | 'active' | 'done' | 'failed';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'done', label: 'Done' },
  { id: 'failed', label: 'Failed' },
];

const NO_HASH_YET = 'No torrent hash yet - try again in a moment';
const TABPANEL_ID = 'activity-tabpanel';
const tabId = (f: Filter): string => `activity-tab-${f}`;

const ACTIVE: ReadonlySet<string> = new Set(['queued', 'downloading', 'importing']);
const DONE: ReadonlySet<string> = new Set(['completed', 'superseded', 'imported']);

function ControlButtons({
  row,
  onPause,
  onResume,
  onCancel,
  isPausing,
  isResuming,
  isCancelling,
}: {
  row: ActivityRow;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  isPausing: boolean;
  isResuming: boolean;
  isCancelling: boolean;
}): React.JSX.Element | null {
  if (row.status !== 'downloading' && row.status !== 'queued') return null;
  // Paused is a live qBittorrent state on a still-`downloading` row.
  const isPaused = row.paused === true;
  const isSuwayomi = row.client === 'suwayomi';
  return (
    <div className="flex items-center gap-1">
      {isSuwayomi ? null : !isPaused ? (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled={isPausing}
          onClick={onPause}
          title="Pause"
          aria-label="Pause"
        >
          <Pause className="h-3.5 w-3.5" />
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled={isResuming}
          onClick={onResume}
          title="Resume"
          aria-label="Resume"
        >
          <Play className="h-3.5 w-3.5" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 text-destructive hover:text-destructive"
        disabled={isCancelling}
        onClick={onCancel}
        title={isSuwayomi ? "Remove from Suwayomi's queue" : 'Cancel'}
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

export function ActivityList({
  canManage = true,
}: {
  /** Admins only: pause / resume / cancel / retry / clear. Members just watch. */
  canManage?: boolean;
} = {}): React.JSX.Element {
  const [filter, setFilter] = useState<Filter>('all');
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const seriesParam = searchParams?.get('series') || null;
  // `?series=007` names series 7: compare rows against the canonical id.
  const seriesKey = seriesParam !== null ? String(Number(seriesParam)) : null;
  const addDialog = useAddDialog();
  const { retryOne, retryAll } = useRetry();
  const tabRefs = useRef<Partial<Record<Filter, HTMLButtonElement | null>>>({});

  // Arrow keys move between tabs (and select them), Home/End jump to the ends.
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const i = FILTERS.findIndex((f) => f.id === filter);
    let next: number;
    if (e.key === 'ArrowRight') next = (i + 1) % FILTERS.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + FILTERS.length) % FILTERS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = FILTERS.length - 1;
    else return;
    e.preventDefault();
    const id = FILTERS[next]!.id;
    setFilter(id);
    tabRefs.current[id]?.focus();
  };

  // A series view asks the server for that series (filtered before its row
  // cap) under its own cache key; mutations invalidate the ['downloads'] prefix.
  const seriesId = seriesParam !== null && /^\d+$/.test(seriesParam) ? seriesParam : null;
  const { data, isLoading, isError } = useQuery<{ downloads: ActivityRow[] }>({
    queryKey: seriesId !== null ? ['downloads', Number(seriesId)] : ['downloads'],
    queryFn: async () => {
      const r = await apiFetch(
        seriesId !== null ? `/api/downloads?seriesId=${seriesId}` : '/api/downloads',
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<{ downloads: ActivityRow[] }>;
    },
    refetchInterval: 10_000,
  });

  const pauseMutation = useMutation({
    mutationFn: async (hash: string) => {
      const r = await apiFetch(`/api/downloads/${encodeURIComponent(hash)}/pause`, {
        method: 'POST',
      });
      if (!r.ok) throw new Error(await errorMessage(r, 'Pause failed'));
    },
    onSuccess: () => {
      toast.success('Paused');
      void queryClient.invalidateQueries({ queryKey: ['downloads'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const resumeMutation = useMutation({
    mutationFn: async (hash: string) => {
      const r = await apiFetch(`/api/downloads/${encodeURIComponent(hash)}/resume`, {
        method: 'POST',
      });
      if (!r.ok) throw new Error(await errorMessage(r, 'Resume failed'));
    },
    onSuccess: () => {
      toast.success('Resumed');
      void queryClient.invalidateQueries({ queryKey: ['downloads'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const cancelMutation = useMutation({
    mutationFn: async (hash: string) => {
      const r = await apiFetch(`/api/downloads/${encodeURIComponent(hash)}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(await errorMessage(r, 'Cancel failed'));
    },
    onSuccess: () => {
      toast.success('Download canceled');
      void queryClient.invalidateQueries({ queryKey: ['downloads'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Clear a terminal (failed / superseded) row from the activity feed. Same
  // endpoint as cancel (removes the torrent + the download row), just worded as
  // a dismissal since nothing is in flight.
  const clearMutation = useMutation({
    mutationFn: async (hash: string) => {
      const r = await apiFetch(`/api/downloads/${encodeURIComponent(hash)}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(await errorMessage(r, 'Clear failed'));
    },
    onSuccess: () => {
      toast.success('Cleared');
      void queryClient.invalidateQueries({ queryKey: ['downloads'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Bulk-clear every failed row in one click. Best-effort per item; reports how
  // many couldn't be cleared and still refreshes so the cleared ones disappear.
  const bulkClearMutation = useMutation({
    mutationFn: async (hashes: string[]) => {
      const results = await Promise.allSettled(
        hashes.map((h) =>
          apiFetch(`/api/downloads/${encodeURIComponent(h)}`, { method: 'DELETE' }),
        ),
      );
      const failures = results.filter(
        (res) => res.status === 'rejected' || (res.status === 'fulfilled' && !res.value.ok),
      ).length;
      if (failures > 0) throw new Error(`${failures} of ${hashes.length} could not be cleared`);
    },
    onSuccess: () => {
      toast.success('Cleared failed items');
      void queryClient.invalidateQueries({ queryKey: ['downloads'] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
      void queryClient.invalidateQueries({ queryKey: ['downloads'] });
    },
  });

  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (isError || !data) return <p className="text-destructive">Failed to load downloads.</p>;

  // Imported rows stay in the feed: they show under Done and All (never Active).
  // `?series=<id>` narrows everything to one series.
  const visible = data.downloads.filter(
    (r) => seriesKey === null || (r.series != null && String(r.series.id) === seriesKey),
  );
  const seriesTitle = (seriesParam !== null ? visible[0]?.series?.title : null) ?? 'This series';

  const seriesChip =
    seriesParam !== null ? (
      <div>
        <Link
          href="/activity"
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-sm text-foreground hover:bg-card"
          aria-label={`${seriesTitle} - clear series filter`}
        >
          {seriesTitle}
          <X className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
    ) : null;

  if (visible.length === 0) {
    return (
      <div className="space-y-4">
        {seriesChip}
        <EmptyState
          variant="ok"
          icon={<CheckCircle2 />}
          title={seriesParam !== null ? 'No downloads for this series' : 'All caught up'}
          body={
            seriesParam !== null
              ? 'Nothing has been grabbed for this series yet.'
              : 'Nothing is downloading and nothing has failed.'
          }
        />
      </div>
    );
  }

  const filtered = visible.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'active') return ACTIVE.has(r.status);
    if (filter === 'done') return DONE.has(r.status);
    return r.status === 'failed';
  });

  const counts: Record<Filter, number> = {
    all: visible.length,
    active: visible.filter((r) => ACTIVE.has(r.status)).length,
    done: visible.filter((r) => DONE.has(r.status)).length,
    failed: visible.filter((r) => r.status === 'failed').length,
  };

  // Failed rows that can be cleared in bulk (every download row carries a hash).
  const failedHashes = visible
    .filter((r) => r.status === 'failed' && r.clientRef)
    .map((r) => r.clientRef);

  const renderActions = (r: ActivityRow): React.JSX.Element | null =>
    canManage ? renderAdminActions(r) : null;

  const renderAdminActions = (r: ActivityRow): React.JSX.Element => (
    <div className="flex items-center gap-1">
      <ControlButtons
        row={r}
        onPause={() => (r.clientRef ? pauseMutation.mutate(r.clientRef) : toast.error(NO_HASH_YET))}
        onResume={() =>
          r.clientRef ? resumeMutation.mutate(r.clientRef) : toast.error(NO_HASH_YET)
        }
        onCancel={() =>
          r.clientRef ? cancelMutation.mutate(r.clientRef) : toast.error(NO_HASH_YET)
        }
        isPausing={pauseMutation.isPending && pauseMutation.variables === r.clientRef}
        isResuming={resumeMutation.isPending && resumeMutation.variables === r.clientRef}
        isCancelling={cancelMutation.isPending && cancelMutation.variables === r.clientRef}
      />
      {r.status === 'failed' && (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          aria-label="Re-search"
          disabled={retryOne.isPending && retryOne.variables?.id === r.id}
          onClick={() => (r.clientRef ? retryOne.mutate(r) : toast.error(NO_HASH_YET))}
          title="Retry and re-search"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
      )}
      {/* Not on `completed`: that row is still waiting for its import. */}
      {(r.status === 'failed' || r.status === 'superseded') && (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-muted-foreground hover:text-destructive"
          disabled={clearMutation.isPending && clearMutation.variables === r.clientRef}
          onClick={() =>
            r.clientRef ? clearMutation.mutate(r.clientRef) : toast.error('Nothing to clear')
          }
          title={
            r.client === 'suwayomi'
              ? "Remove from Suwayomi's queue and clear from activity"
              : 'Remove from the torrent client and clear from activity'
          }
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <FailureBanner rows={visible} />
      {seriesChip}
      <div className="flex items-center gap-2">
        <div
          role="tablist"
          aria-label="Activity filter"
          className="flex gap-2"
          onKeyDown={onTabKeyDown}
        >
          {FILTERS.map((f) => (
            <button
              key={f.id}
              ref={(el) => {
                tabRefs.current[f.id] = el;
              }}
              id={tabId(f.id)}
              role="tab"
              aria-selected={filter === f.id}
              aria-controls={TABPANEL_ID}
              tabIndex={filter === f.id ? 0 : -1}
              onClick={() => setFilter(f.id)}
              className={`flex items-center gap-1.5 rounded border px-3 py-1 text-sm ${filter === f.id ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'}`}
            >
              {f.label}
              <span
                className={`font-mono text-xs tabular-nums ${f.id === 'failed' && counts.failed > 0 ? 'text-destructive' : 'text-muted-foreground'}`}
              >
                {counts[f.id]}
              </span>
            </button>
          ))}
        </div>
        {canManage && failedHashes.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            disabled={retryAll.isPending}
            onClick={() => retryAll.mutate(undefined)}
            title="Re-search every failed download"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Retry all failed
          </Button>
        )}
        {canManage && failedHashes.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={bulkClearMutation.isPending}
            onClick={() => bulkClearMutation.mutate(failedHashes)}
            title="Remove all failed items from their download client and the activity feed"
          >
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            Clear failed ({failedHashes.length})
          </Button>
        )}
      </div>

      <div role="tabpanel" id={TABPANEL_ID} aria-labelledby={tabId(filter)}>
        {filtered.length === 0 && filter === 'active' ? (
          <EmptyState
            variant="muted"
            icon={<Inbox />}
            title="No active downloads"
            body="Add a series or run an interactive search to queue a grab."
            actions={
              <div className="flex gap-2">
                <Button size="sm" onClick={() => addDialog.open()}>
                  Add a series
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/discover">Discover</Link>
                </Button>
              </div>
            }
          />
        ) : filtered.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">Nothing here yet.</p>
        ) : filter === 'failed' ? (
          <FailureGroups
            rows={filtered}
            onRetryKind={canManage ? (kind) => retryAll.mutate(kind) : undefined}
            retryPending={retryAll.isPending}
            renderActions={renderActions}
          />
        ) : (
          <Card className="px-4 py-1">
            <ul className="divide-y divide-border">
              {filtered.map((r) => (
                <ActivityRowCard key={r.id} row={r} actions={renderActions(r)} />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
