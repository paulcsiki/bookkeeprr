'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Cover } from '@/components/Cover';
import { ContentTypePill } from '@/components/ContentTypePill';
import { RelativeTime } from '@/components/RelativeTime';
import type { ContentType } from '@bookkeeprr/types';

export type ActivityStatus =
  'queued' | 'downloading' | 'completed' | 'importing' | 'imported' | 'failed' | 'superseded';

export type ActivityErrorKind =
  'stalled' | 'health_rejected' | 'missing' | 'client_failed' | 'other';

export type ActivityRow = {
  id: number;
  client: 'qbittorrent' | 'suwayomi';
  clientRef: string;
  suwayomiSourceName: string | null;
  status: ActivityStatus;
  addedAt: string;
  completedAt: string | null;
  importedAt: string | null;
  error: string | null;
  errorKind?: ActivityErrorKind | null;
  // Live qBittorrent transfer stats (null when not active / qbt off)
  progress?: number | null;
  downloadSpeed?: number | null;
  eta?: number | null;
  seeds?: number | null;
  sizeBytes?: number | null;
  /** Paused/stopped in qBittorrent; the row keeps status `downloading`. */
  paused?: boolean;
  release: {
    id: number;
    title: string;
    indexerGuid: string;
    indexerName: string | null;
    indexerKind: string | null;
  } | null;
  series: { id: number; title: string; coverUrl?: string | null; contentType?: ContentType } | null;
};

function StatusBadge({
  status,
  paused,
}: {
  status: ActivityStatus;
  paused?: boolean;
}): React.JSX.Element {
  if (paused && (status === 'downloading' || status === 'queued')) {
    return <Badge variant="secondary">Paused</Badge>;
  }
  if (status === 'imported') {
    return (
      <Badge className="border-transparent bg-ok text-[var(--color-status-foreground)]">
        Imported
      </Badge>
    );
  }
  if (status === 'failed') return <Badge variant="destructive">Failed</Badge>;
  if (status === 'queued') return <Badge variant="outline">Queued</Badge>;
  if (status === 'downloading') return <Badge variant="outline">Downloading</Badge>;
  if (status === 'completed') return <Badge variant="outline">Completed</Badge>;
  if (status === 'superseded') {
    // A redundant sibling cancelled after a better release imported. Neutral
    // solid badge (not destructive - nothing went wrong), tooltip explains why.
    return (
      <Badge variant="secondary" title="replaced by a better release">
        Superseded
      </Badge>
    );
  }
  return <Badge variant="outline">Importing</Badge>;
}

function fmtSpeed(bytesPerSec: number | null | undefined): string {
  if (bytesPerSec == null) return '';
  const kib = bytesPerSec / 1024;
  if (kib < 1024) return `${Math.round(kib)} KiB/s`;
  return `${(kib / 1024).toFixed(1)} MiB/s`;
}

function fmtEta(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return '';
  const mins = Math.ceil(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function ProgressBar({ progress }: { progress: number }): React.JSX.Element {
  const pct = Math.round(progress * 100);
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-1 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="font-mono text-xs tabular-nums text-muted-foreground">{pct}%</span>
    </div>
  );
}

function Meta({ row }: { row: ActivityRow }): React.JSX.Element {
  if (row.status === 'downloading' && row.progress != null) {
    return (
      <div className="min-w-32 flex-1 space-y-0.5 sm:w-44 sm:flex-none">
        <ProgressBar progress={row.progress} />
        {row.client === 'suwayomi' ? (
          <p className="font-mono text-xs text-muted-foreground">-</p>
        ) : (
          (row.downloadSpeed != null || (row.eta != null && row.eta > 0)) && (
            <p className="space-x-2 font-mono text-xs text-muted-foreground">
              {row.downloadSpeed != null && <span>{fmtSpeed(row.downloadSpeed)}</span>}
              {row.eta != null && row.eta > 0 && <span>{fmtEta(row.eta)}</span>}
            </p>
          )
        )}
      </div>
    );
  }
  const when = row.importedAt ?? row.completedAt ?? row.addedAt;
  return <RelativeTime date={when} className="font-mono text-xs text-muted-foreground" />;
}

export function ActivityRowCard({
  row,
  actions,
}: {
  row: ActivityRow;
  /** Row-level controls (pause/cancel/clear, later re-search). */
  actions?: React.ReactNode;
}): React.JSX.Element {
  const contentType = row.series?.contentType ?? 'manga';
  return (
    <li data-testid="activity-row" className="flex flex-wrap items-start gap-3 py-3 sm:flex-nowrap">
      <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded">
        <Cover
          src={row.series?.coverUrl}
          contentType={contentType}
          title={row.series?.title}
          alt=""
          hideType
        />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          {row.series ? (
            <Link href={`/library/${row.series.id}`} className="font-medium hover:underline">
              {row.series.title}
            </Link>
          ) : (
            <span className="text-muted-foreground">-</span>
          )}
          {row.series?.contentType && <ContentTypePill type={row.series.contentType} />}
        </div>
        <div
          className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
          title={row.release?.indexerGuid ?? ''}
        >
          {row.release?.indexerKind === 'manual' && (
            <Badge
              variant="secondary"
              className="shrink-0 font-mono text-[10px] uppercase tracking-[0.08em]"
              title="Added manually (not from an indexer)"
            >
              MANUAL
            </Badge>
          )}
          {row.client === 'suwayomi' && (
            <Badge
              variant="secondary"
              className="shrink-0 font-mono text-[10px] uppercase tracking-[0.08em]"
              title="Downloaded through Suwayomi"
            >
              {row.suwayomiSourceName ? `Suwayomi · ${row.suwayomiSourceName}` : 'SUWAYOMI'}
            </Badge>
          )}
          <span className="truncate">{row.release?.title ?? '-'}</span>
        </div>
        {row.error && (
          <details>
            <summary className="cursor-pointer text-sm text-destructive">
              {row.error.slice(0, 60)}
              {row.error.length > 60 ? '…' : ''}
            </summary>
            <pre className="mt-1 whitespace-pre-wrap text-xs">{row.error}</pre>
          </details>
        )}
      </div>
      <div className="flex w-full flex-wrap items-center gap-3 pl-[52px] sm:w-auto sm:shrink-0 sm:flex-nowrap sm:pl-0">
        <StatusBadge status={row.status} paused={row.paused} />
        <Meta row={row} />
        {actions}
      </div>
    </li>
  );
}
