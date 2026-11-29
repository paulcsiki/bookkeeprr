'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/shell/PageHeader';
import { ActivityList } from './ActivityList';
import { AggregateSpeedStrip } from './AggregateSpeedStrip';
import { apiFetch } from '@/lib/api-fetch';
import { useIsAdmin } from './hooks/useIsAdmin';

type ActivityRow = {
  id: number;
  status:
    'queued' | 'downloading' | 'completed' | 'importing' | 'imported' | 'failed' | 'superseded';
  downloadSpeed?: number | null;
  progress?: number | null;
  sizeBytes?: number | null;
  eta?: number | null;
  series?: { id: number } | null;
};

const IDLE_SUBTITLE = 'Recent downloads and import history.';

/**
 * Subtitle + speed strip. They read the same rows as the list: the
 * series-filtered query while `?series` is set, the global feed otherwise.
 */
function ActivitySummary({ canManage }: { canManage: boolean }): React.JSX.Element {
  const searchParams = useSearchParams();
  const seriesParam = searchParams?.get('series') || null;
  const seriesId = seriesParam !== null && /^\d+$/.test(seriesParam) ? Number(seriesParam) : null;
  // `?series=007` names series 7: compare rows against the canonical id.
  const seriesKey = seriesParam !== null ? String(Number(seriesParam)) : null;
  const { data } = useQuery<{ downloads: ActivityRow[] }>({
    queryKey: seriesId !== null ? ['downloads', seriesId] : ['downloads'],
    queryFn: async () => {
      const r = await apiFetch(
        seriesId !== null ? `/api/downloads?seriesId=${seriesId}` : '/api/downloads',
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<{ downloads: ActivityRow[] }>;
    },
    refetchInterval: 10_000,
  });

  const rows = (data?.downloads ?? []).filter(
    (r) => seriesKey === null || (r.series != null && String(r.series.id) === seriesKey),
  );
  const active = rows.filter((r) => r.status === 'downloading' || r.status === 'importing').length;
  const queued = rows.filter((r) => r.status === 'queued').length;
  const hasActive = active > 0 || queued > 0;

  const subtitle = hasActive ? `${active} active · ${queued} queued` : IDLE_SUBTITLE;

  return (
    <>
      <PageHeader title="Activity" subtitle={subtitle} />
      {hasActive && (
        <AggregateSpeedStrip
          rows={rows}
          activeCount={active}
          queuedCount={queued}
          canManage={canManage}
        />
      )}
    </>
  );
}

export default function ActivityPage(): React.JSX.Element {
  // Every download control is admin-only on the server: members get none.
  const canManage = useIsAdmin();
  return (
    <div className="space-y-6">
      {/* Suspense: both children read `?series=` via useSearchParams. */}
      <Suspense fallback={<PageHeader title="Activity" subtitle={IDLE_SUBTITLE} />}>
        <ActivitySummary canManage={canManage} />
      </Suspense>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <ActivityList canManage={canManage} />
      </Suspense>
    </div>
  );
}
