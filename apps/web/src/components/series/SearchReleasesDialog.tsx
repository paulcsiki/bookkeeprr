'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  RotateCw,
  Search,
  Zap,
} from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import { formatBytes } from '@/lib/format';
import { VirtualList } from '@/components/ui/virtual-list';
import { seriesReleasesKey } from '@/components/suwayomi/api';
import { unitLabel } from '@/app/(app)/library/[id]/view-model';
import { DialogShell } from './DialogShell';
import { EYEBROW, SolidBadge } from './atoms';

/* ---------- wire shapes ---------- */

type TargetKind = 'volume' | 'chapter' | 'batch';
type Ownership = 'none' | 'in-library' | 'downloading';

/** `GET /api/series/[id]/releases` row (releases seen by automatic searches). */
export type CachedRelease = {
  id: number;
  title: string;
  link: string;
  groupName: string | null;
  language: string | null;
  targetKind: TargetKind;
  targetLow: number | null;
  targetHigh: number | null;
  sizeBytes: number;
  seeders: number;
  publishedAt: string;
  score: number | null;
  ownership: Ownership;
  indexerName: string | null;
  indexerKind: string | null;
  suwayomiStale?: boolean;
  /** Set when the release was permanently rejected (stalled, bad files). */
  rejectedAt?: string | null;
};

/** `POST /api/search/interactive` result. */
export type LiveResult = {
  item: {
    guid: string;
    title: string;
    link: string;
    seeders: number;
    leechers: number;
    sizeBytes: number;
    publishedAt: string;
    indexerId: number;
    indexerName: string;
    indexerKind: string;
    infoUrl: string | null;
    freeleech?: boolean;
    vip?: boolean;
  };
  parsed: {
    targetKind: TargetKind;
    targetLow: number | null;
    targetHigh: number | null;
    group: string | null;
    language: 'en' | 'jp';
    isBatch: boolean;
  };
  matchResult: { matches: true; score: number } | { matches: false; reason: string };
  ownership: Ownership;
  releaseId: number | null;
};

/* ---------- merged row ---------- */

export type ReleaseRow = {
  key: string;
  title: string;
  infoUrl: string | null;
  torrentUrl: string | null;
  indexer: string | null;
  /** The release group (scene / scanlation group), when known. */
  group: string | null;
  manual: boolean;
  targetKind: TargetKind;
  targetLow: number | null;
  targetHigh: number | null;
  sizeBytes: number;
  seeders: number;
  publishedAt: string;
  score: number | null;
  reason: string | null;
  free: boolean;
  vip: boolean;
  ownership: Ownership;
  stale: boolean;
  source: { kind: 'cached'; releaseId: number } | { kind: 'live'; result: LiveResult };
};

// Plain-language explanations for why a release didn't auto-match.
const REASON_HELP: Record<string, string> = {
  'granularity-mismatch':
    'The release is grouped differently than how this series is tracked (per chapter vs per volume), so it cannot be auto-matched. You can still force grab it.',
  'title-mismatch': "The release title doesn't look like this series.",
  'content-type-mismatch':
    'This release is a different content type than this series. You can still force grab it.',
  language: "The release language isn't allowed by this series' quality profile.",
  size: "The release size is outside this quality profile's allowed range.",
  'adult-filter': 'Blocked by your adult-content filter.',
};
const REASON_LABEL: Record<string, string> = {
  'granularity-mismatch': 'Granularity',
  'title-mismatch': 'Title',
  'content-type-mismatch': 'Content type',
  language: 'Language',
  size: 'Size',
  'adult-filter': 'Adult filter',
  rejected: 'Rejected',
};

export const STALE_TITLE = 'From a manga this series is no longer linked to';

/** "Vol. 3", "Vol. 1-11", "Ch. 198", "#4", or "-" when unknown. */
export function formatTarget(
  contentType: ContentType,
  kind: TargetKind,
  low: number | null,
  high: number | null,
): string {
  if (low === null) return kind === 'batch' ? 'Batch' : '-';
  const range = high !== null && high !== low ? `${low}-${high}` : `${low}`;
  if (kind === 'chapter') return `Ch. ${range}`;
  return unitLabel(contentType, range);
}

/**
 * Merge releases seen by automatic searches with a live search. A live result
 * that maps to a known release replaces the cached row; matches sort first,
 * then by score and seeders.
 */
export function mergeReleases(
  cached: readonly CachedRelease[],
  live: readonly LiveResult[] | null,
): ReleaseRow[] {
  const liveIds = new Set((live ?? []).map((r) => r.releaseId).filter((x) => x != null));
  const rows: ReleaseRow[] = [];
  for (const r of live ?? []) {
    rows.push({
      key: `live:${r.item.indexerId}:${r.item.guid}`,
      title: r.item.title,
      infoUrl: r.item.infoUrl,
      torrentUrl: r.item.link || null,
      indexer: r.item.indexerName,
      group: r.parsed.group,
      manual: false,
      targetKind: r.parsed.targetKind,
      targetLow: r.parsed.targetLow,
      targetHigh: r.parsed.targetHigh,
      sizeBytes: r.item.sizeBytes,
      seeders: r.item.seeders,
      publishedAt: r.item.publishedAt,
      score: r.matchResult.matches ? r.matchResult.score : null,
      reason: r.matchResult.matches ? null : r.matchResult.reason,
      free: r.item.freeleech === true,
      vip: r.item.vip === true,
      ownership: r.ownership,
      stale: false,
      source: { kind: 'live', result: r },
    });
  }
  for (const r of cached) {
    if (liveIds.has(r.id)) continue;
    rows.push({
      key: `cached:${r.id}`,
      title: r.title,
      infoUrl: r.link || null,
      torrentUrl: null,
      indexer:
        r.indexerKind === 'manual'
          ? 'Added manually'
          : r.indexerKind === 'suwayomi'
            ? 'Suwayomi'
            : r.indexerName,
      group: r.groupName,
      manual: r.indexerKind === 'manual',
      targetKind: r.targetKind,
      targetLow: r.targetLow,
      targetHigh: r.targetHigh,
      sizeBytes: r.sizeBytes,
      seeders: r.seeders,
      publishedAt: r.publishedAt,
      score: r.score,
      reason: r.rejectedAt ? 'rejected' : null,
      free: false,
      vip: false,
      ownership: r.ownership,
      stale: r.indexerKind === 'suwayomi' && r.suwayomiStale === true,
      source: { kind: 'cached', releaseId: r.id },
    });
  }
  return rows.sort((a, b) => {
    const am = a.reason === null ? 0 : 1;
    const bm = b.reason === null ? 0 : 1;
    if (am !== bm) return am - bm;
    const sd = (b.score ?? -1) - (a.score ?? -1);
    if (sd !== 0) return sd;
    return b.seeders - a.seeders;
  });
}

/** Compact age: "2h ago", "3d ago", "2w ago", or a day. */
function age(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '-';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 14) return `${Math.round(s / 86400)}d ago`;
  if (s < 86400 * 60) return `${Math.round(s / (86400 * 7))}w ago`;
  return new Date(t).toISOString().slice(0, 10);
}

/** Plural content-type nouns for "No indexer is set up for ...". */
const TYPE_NOUN: Record<ContentType, string> = {
  manga: 'manga',
  comic: 'comics',
  light_novel: 'light novels',
  ebook: 'ebooks',
  audiobook: 'audiobooks',
};

type IndexerError = { indexerId: number; indexerName?: string; message: string };

/** One line per failing indexer: "Name: first message (+n more)". */
function groupIndexerErrors(errors: IndexerError[]): { name: string; text: string }[] {
  const by = new Map<string, string[]>();
  for (const e of errors) {
    const name = e.indexerName ?? `Indexer ${e.indexerId}`;
    by.set(name, [...(by.get(name) ?? []), e.message]);
  }
  return [...by].map(([name, msgs]) => ({
    name,
    text: msgs.length > 1 ? `${msgs[0]} (+${msgs.length - 1} more)` : msgs[0]!,
  }));
}

async function grabErrorFrom(r: Response): Promise<GrabError> {
  const body = (await r
    .clone()
    .json()
    .catch(() => null)) as { code?: string; hint?: string; downloadId?: number } | null;
  return new GrabError(
    await errorMessage(r, 'Grab failed'),
    r.status,
    body?.code,
    body?.hint,
    body?.downloadId,
  );
}

class GrabError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly hint?: string,
    readonly downloadId?: number,
  ) {
    super(message);
  }
}

// One grid template for the header and every row so the columns line up.
const COLS =
  'grid grid-cols-[minmax(0,1fr)_88px_120px] sm:grid-cols-[minmax(0,1fr)_112px_96px_84px_64px_104px_128px] items-center gap-3';

/** Above this many rows, the release list is virtualized. */
const VIRTUALIZE_OVER = 150;

export type SearchFocus = {
  /** Shown in the subtitle: "Vol. 3", "3 missing", "everything". */
  label: string;
  /** Query override for the live search; omitted searches every known title. */
  query?: string;
};

export function SearchReleasesDialog({
  seriesId,
  contentType,
  open,
  onOpenChange,
  focus,
}: {
  seriesId: number;
  contentType: ContentType;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  focus: SearchFocus;
}): React.JSX.Element {
  const qc = useQueryClient();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(focus.query ?? '');
  // Non-matching releases show (with their reason and Force grab) unless hidden.
  const [matchesOnly, setMatchesOnly] = useState(false);
  const [live, setLive] = useState<LiveResult[] | null>(null);
  // From the last live search: indexers queried (null when the server did not
  // say) and per-query failures.
  const [searched, setSearched] = useState<string[] | null>(null);
  const [liveErrors, setLiveErrors] = useState<IndexerError[]>([]);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [grabbed, setGrabbed] = useState<Set<string>>(new Set());

  const cached = useQuery<{ releases: CachedRelease[] }>({
    queryKey: seriesReleasesKey(seriesId),
    queryFn: async () => {
      const r = await apiFetch(`/api/series/${seriesId}/releases`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    enabled: open,
  });

  const search = useMutation({
    mutationFn: async (queryOverride?: string) => {
      const r = await apiFetch('/api/search/interactive', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ seriesId, queryOverride }),
      });
      if (!r.ok) throw new Error(await errorMessage(r, 'Search failed'));
      return r.json() as Promise<{
        results: LiveResult[];
        errors?: IndexerError[];
        searchedIndexers?: string[];
      }>;
    },
    onSuccess: (data) => {
      setLive(data.results);
      setSearched(data.searchedIndexers ?? null);
      setLiveErrors(data.errors ?? []);
      setConfirmKey(null);
    },
  });

  // Opening shows the stored releases only; asking the indexers costs quota,
  // so a live search runs only on an explicit "Search indexers now".
  const runSearch = search.mutate;
  const resetSearch = search.reset;
  useEffect(() => {
    if (open) {
      setQuery(focus.query ?? '');
      setLive(null);
      setSearched(null);
      setLiveErrors([]);
      resetSearch();
    } else {
      setPendingKey(null);
      setConfirmKey(null);
      setGrabbed(new Set());
    }
  }, [open, focus.query, resetSearch]);

  const grab = useMutation({
    mutationFn: async (row: ReleaseRow) => {
      setPendingKey(row.key);
      if (row.source.kind === 'cached') {
        // A flagged release is only grabbed after the explicit "Force grab"
        // confirm; `force` lets the server revive its own failed download.
        const r = await apiFetch(`/api/releases/${row.source.releaseId}/grab`, {
          method: 'POST',
          ...(row.reason !== null
            ? {
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ force: true }),
              }
            : {}),
        });
        if (!r.ok) throw await grabErrorFrom(r);
        return row.key;
      }
      const res = row.source.result;
      const r = await apiFetch('/api/search/interactive/grab', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          item: {
            guid: res.item.guid,
            title: res.item.title,
            link: res.item.link,
            seeders: res.item.seeders,
            leechers: res.item.leechers,
            sizeBytes: res.item.sizeBytes,
            publishedAt: res.item.publishedAt,
            indexerId: res.item.indexerId,
          },
          parsed: res.parsed,
          score: res.matchResult.matches ? res.matchResult.score : null,
          ...(row.reason !== null ? { force: true } : {}),
        }),
      });
      if (!r.ok) throw await grabErrorFrom(r);
      return row.key;
    },
    onSuccess: (key) => {
      toast.success('Grabbed');
      setGrabbed((s) => new Set(s).add(key));
      void qc.invalidateQueries({ queryKey: seriesReleasesKey(seriesId) });
      void qc.invalidateQueries({ queryKey: ['downloads'] });
      // The series page tiles poll this; refetch now instead of at the idle interval.
      void qc.invalidateQueries({ queryKey: ['series-acquisition', seriesId] });
      router.refresh();
    },
    onError: (err: Error, row: ReleaseRow) => {
      const e = err instanceof GrabError ? err : null;
      if (e?.code === 'duplicate-grab' && row.reason !== null && e.downloadId !== undefined) {
        // A forced grab revives the release's own failed download, so a
        // conflict here means another release holds this torrent.
        toast.error('A download of another release already holds this torrent', {
          action: {
            label: 'View download',
            onClick: () => router.push(`/activity?series=${seriesId}`),
          },
        });
      } else if (e?.code === 'already-grabbed' || e?.code === 'duplicate-grab') {
        if (e.downloadId !== undefined) {
          toast.error('Already downloading or downloaded', {
            action: {
              label: 'View download',
              onClick: () => router.push(`/activity?series=${seriesId}`),
            },
          });
        } else {
          toast.error('Already downloading or downloaded');
        }
      } else if (e?.code === 'suwayomi-not-linked') {
        toast.error('This release is from a manga the series is no longer linked to');
        void qc.invalidateQueries({ queryKey: seriesReleasesKey(seriesId) });
      } else if (e?.status === 503 && e.hint?.includes('/settings/suwayomi')) {
        toast.error('Suwayomi is not set up', {
          action: { label: 'Open settings', onClick: () => router.push('/settings/suwayomi') },
        });
      } else if (e?.status === 503 && e.hint?.includes('/settings/download-clients')) {
        toast.error('No torrent client is set up', {
          action: {
            label: 'Open settings',
            onClick: () => router.push('/settings/download-clients'),
          },
        });
      } else {
        toast.error(err.message);
      }
    },
    onSettled: () => {
      setPendingKey(null);
      setConfirmKey(null);
    },
  });

  const all = useMemo(() => mergeReleases(cached.data?.releases ?? [], live), [cached.data, live]);
  const rows = matchesOnly ? all.filter((r) => r.reason === null) : all;
  const hidden = all.length - rows.length;
  const searching = search.isPending;
  const liveError = search.isError ? search.error.message : null;
  const cachedLoading = cached.isLoading;

  function doSearch(): void {
    setConfirmKey(null);
    runSearch(query.trim() || undefined);
  }

  function line(r: ReleaseRow): React.JSX.Element {
    return (
      <ReleaseLine
        r={r}
        contentType={contentType}
        pending={pendingKey === r.key}
        armed={confirmKey === r.key}
        grabbed={grabbed.has(r.key)}
        onGrab={() => onGrab(r)}
        onDisarm={() => {
          if (confirmKey === r.key && pendingKey !== r.key) setConfirmKey(null);
        }}
      />
    );
  }

  function onGrab(row: ReleaseRow): void {
    if (row.reason !== null && confirmKey !== row.key) {
      setConfirmKey(row.key);
      return;
    }
    grab.mutate(row);
  }

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Search}
      title="Search releases"
      width={1040}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        inputRef.current?.focus();
      }}
      sub={
        <>
          A release is a download an indexer offers; the{' '}
          <span className="text-foreground">For</span> column shows which{' '}
          {contentType === 'comic' ? 'issues' : 'volumes'} or chapters it fills. Scored against your
          quality profile. Looking for{' '}
          <span className="font-medium text-foreground">{focus.label}</span>.
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
        <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-input bg-sunken px-3 focus-within:border-primary">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !searching) doSearch();
            }}
            placeholder="Every known title for this series"
            className="w-full bg-transparent text-[14.5px] text-foreground outline-none placeholder:text-muted-foreground"
            aria-label="Search query"
          />
        </label>
        <button
          type="button"
          onClick={doSearch}
          disabled={searching}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-60"
        >
          {searching ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Search className="size-4" aria-hidden />
          )}
          Search indexers now
        </button>
        <label className="ml-1 flex cursor-pointer items-center gap-2 text-[13.5px] text-muted-foreground">
          <input
            type="checkbox"
            checked={matchesOnly}
            onChange={(e) => setMatchesOnly(e.target.checked)}
            className="size-4 accent-[var(--color-primary)]"
          />
          Hide non-matching
        </label>
      </div>

      <div className="min-h-[360px] flex-1 overflow-y-auto">
        {searching && (
          <div
            className="flex items-center gap-2 border-b border-border px-5 py-2.5 text-[13px] text-muted-foreground"
            role="status"
          >
            <Loader2 className="size-4 animate-spin" aria-hidden /> Asking your indexers...
          </div>
        )}
        {liveErrors.length > 0 && (
          <div
            role="status"
            aria-label="Indexer errors"
            className="flex items-start gap-2 border-b border-border px-5 py-2.5 text-[13px]"
          >
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]"
              aria-hidden
            />
            <ul className="min-w-0 flex-1 space-y-0.5">
              {groupIndexerErrors(liveErrors).map((g) => (
                <li key={g.name} className="truncate">
                  <span className="font-medium text-foreground">{g.name}</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="font-mono text-[12.5px] text-muted-foreground">{g.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {liveError && all.length > 0 && (
          <div className="flex items-center gap-2 border-b border-border px-5 py-2.5 text-[13px]">
            <AlertTriangle className="size-4 text-[var(--color-err)]" aria-hidden />
            <span className="flex-1 text-foreground">Live search failed: {liveError}</span>
            <button
              type="button"
              onClick={doSearch}
              className="text-[13px] font-medium text-primary"
            >
              Try again
            </button>
          </div>
        )}

        {all.length === 0 && (searching || cachedLoading) ? (
          <div className="px-5 py-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center gap-4 border-b border-border py-3.5 last:border-b-0"
              >
                <div className="skel h-4 flex-1 rounded" />
                <div className="skel h-4 w-16 rounded" />
                <div className="skel h-4 w-14 rounded" />
                <div className="skel h-8 w-20 rounded-lg" />
              </div>
            ))}
          </div>
        ) : all.length === 0 && liveError ? (
          <div className="grid min-h-[340px] place-items-center p-6 text-center">
            <div>
              <span
                className="mx-auto mb-3 grid size-12 place-items-center rounded-xl"
                style={{ background: 'var(--color-err)', color: 'var(--color-status-foreground)' }}
              >
                <AlertTriangle className="size-5" aria-hidden />
              </span>
              <div className="font-display text-[16px] font-semibold">No indexer answered</div>
              <p className="mt-1 max-w-[440px] font-mono text-[12.5px] text-muted-foreground">
                {liveError}
              </p>
              <button
                type="button"
                onClick={doSearch}
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 text-[13.5px] font-medium hover:bg-hover"
              >
                <RotateCw className="size-3.5" aria-hidden /> Try again
              </button>
            </div>
          </div>
        ) : all.length === 0 && live === null ? (
          <div className="grid min-h-[340px] place-items-center p-6 text-center">
            <div className="max-w-[380px]">
              <div className="font-display text-[16px] font-semibold">No stored releases yet</div>
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                Automatic searches have not seen a release for this series. Search your indexers now
                to ask them directly.
              </p>
            </div>
          </div>
        ) : all.length === 0 && searched !== null && searched.length === 0 ? (
          <div className="grid min-h-[340px] place-items-center p-6 text-center">
            <div className="max-w-[380px]">
              <div className="font-display text-[16px] font-semibold">
                No indexer is set up for {TYPE_NOUN[contentType]}
              </div>
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                No enabled indexer covers this content type, so nothing was searched.
              </p>
              <Link
                href="/settings/indexers"
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 text-[13.5px] font-medium hover:bg-hover"
              >
                Indexer settings
              </Link>
            </div>
          </div>
        ) : all.length === 0 ? (
          <div className="grid min-h-[340px] place-items-center p-6 text-center">
            <div className="max-w-[360px]">
              <div className="font-display text-[16px] font-semibold">No releases found</div>
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                Try a shorter query, or add an alternate name under Settings, Search.
              </p>
            </div>
          </div>
        ) : (
          <div role="table" aria-label="Releases">
            <div
              role="row"
              className={`${COLS} sticky top-0 z-10 h-10 border-b border-border bg-elevated px-5`}
            >
              {['Release', 'Group', 'For', 'Size', 'Seeds', 'Match', ''].map((h, i) => (
                <span
                  key={h || 'action'}
                  role="columnheader"
                  className={`${EYEBROW} ${i === 1 || (i >= 3 && i <= 5) ? 'hidden sm:block' : ''} ${i === 6 ? 'text-right' : ''}`}
                >
                  {h}
                </span>
              ))}
            </div>
            {rows.length === 0 && (
              <div className="p-10 text-center text-[14px] text-muted-foreground">
                Nothing matches. Untick Hide non-matching to see the rest.
              </div>
            )}
            {rows.length > VIRTUALIZE_OVER ? (
              <div data-testid="releases-virtual">
                <VirtualList
                  items={rows}
                  estimateSize={() => 72}
                  keyExtractor={(r) => r.key}
                  className="h-[min(60vh,640px)]"
                  dynamicHeight
                  renderItem={(r) => line(r)}
                />
              </div>
            ) : (
              rows.map((r) => <Fragment key={r.key}>{line(r)}</Fragment>)
            )}
          </div>
        )}
      </div>

      {all.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-elevated px-5 py-3 text-[12.5px] text-muted-foreground">
          <span className="font-mono">
            {rows.length} releases
            {hidden > 0 && matchesOnly ? ` · ${hidden} that don't match are hidden` : ''}
          </span>
          <span className="ml-auto">
            {live === null
              ? 'Stored releases seen by automatic searches. Search indexers now for fresh results.'
              : 'Includes releases seen by automatic searches.'}
          </span>
        </div>
      )}
    </DialogShell>
  );
}

function ReleaseLine({
  r,
  contentType,
  pending,
  armed,
  grabbed,
  onGrab,
  onDisarm,
}: {
  r: ReleaseRow;
  contentType: ContentType;
  pending: boolean;
  armed: boolean;
  grabbed: boolean;
  onGrab: () => void;
  onDisarm: () => void;
}): React.JSX.Element {
  const bad = r.reason !== null;
  return (
    <div
      role="row"
      className={`${COLS} border-b border-border px-5 py-3 ${bad ? 'opacity-75' : ''}`}
    >
      <div role="cell" className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          {r.infoUrl ? (
            <a
              href={r.infoUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={r.title}
              className="truncate text-[14px] font-medium text-foreground hover:underline"
            >
              {r.title}
            </a>
          ) : (
            <span className="truncate text-[14px] font-medium text-foreground" title={r.title}>
              {r.title}
            </span>
          )}
          {r.torrentUrl && (
            <a
              href={r.torrentUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Download .torrent"
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <Download className="size-3.5" aria-hidden />
              <span className="sr-only">Download .torrent</span>
            </a>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11.5px] text-muted-foreground">
          {r.manual ? (
            <SolidBadge tone="neutral">MANUAL</SolidBadge>
          ) : (
            <span>{r.indexer ?? '-'}</span>
          )}
          {r.free && <SolidBadge tone="ok">FREE</SolidBadge>}
          {r.vip && <SolidBadge tone="info">VIP</SolidBadge>}
          {r.stale && (
            <SolidBadge tone="neutral" title={STALE_TITLE}>
              Old link
            </SolidBadge>
          )}
          <span>· seen {age(r.publishedAt)}</span>
          <span className="sm:hidden">
            · {formatBytes(r.sizeBytes)} · {r.seeders} seeds
          </span>
        </div>
      </div>
      <span
        role="cell"
        className="hidden truncate font-mono text-[12.5px] text-muted-foreground sm:block"
        title={r.group ?? undefined}
      >
        {r.group ?? '-'}
      </span>
      <span role="cell" className="font-mono text-[13px] text-foreground">
        {formatTarget(contentType, r.targetKind, r.targetLow, r.targetHigh)}
      </span>
      <span
        role="cell"
        className="hidden font-mono text-[13px] tabular-nums text-muted-foreground sm:block"
      >
        {formatBytes(r.sizeBytes)}
      </span>
      <span
        role="cell"
        className="hidden font-mono text-[13px] tabular-nums text-muted-foreground sm:block"
      >
        {r.seeders}
      </span>
      <span role="cell" className="hidden sm:block">
        {bad ? (
          <SolidBadge tone="neutral" icon={Info} title={REASON_HELP[r.reason!] ?? r.reason!}>
            {REASON_LABEL[r.reason!] ?? r.reason}
          </SolidBadge>
        ) : (
          <span className="font-mono text-[13px] tabular-nums text-foreground">
            {r.score != null ? r.score.toFixed(0) : '-'}
          </span>
        )}
      </span>
      <span role="cell" className="flex justify-end" title={r.stale ? STALE_TITLE : undefined}>
        {r.ownership === 'in-library' ? (
          <SolidBadge tone="ok" icon={CheckCircle2}>
            On disk
          </SolidBadge>
        ) : r.ownership === 'downloading' ? (
          <SolidBadge tone="info" icon={Download}>
            Downloading
          </SolidBadge>
        ) : grabbed ? (
          <SolidBadge tone="ok" icon={Check}>
            Grabbed
          </SolidBadge>
        ) : bad ? (
          <button
            type="button"
            disabled={pending}
            onClick={onGrab}
            onMouseLeave={onDisarm}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold disabled:opacity-60"
            style={{ background: 'var(--color-warn)', color: 'var(--color-warn-foreground)' }}
          >
            {pending ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Zap className="size-3.5" aria-hidden />
            )}
            {pending ? 'Grabbing...' : armed ? 'Sure?' : 'Force grab'}
          </button>
        ) : (
          <button
            type="button"
            disabled={pending || r.stale}
            title={r.stale ? STALE_TITLE : undefined}
            onClick={onGrab}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-50"
          >
            {pending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {pending ? 'Grabbing...' : 'Grab'}
          </button>
        )}
      </span>
    </div>
  );
}
