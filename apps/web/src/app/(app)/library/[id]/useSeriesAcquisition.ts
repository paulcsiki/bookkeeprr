'use client';

import { useEffect, useRef } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-fetch';
import type { SeriesAcquisition } from '@/server/acquisition/series-acquisition';

/**
 * Cheap runtime shape check on the endpoint's JSON. A malformed body yields
 * undefined so the tiles stay server-rendered and polling carries on.
 */
export function parseAcquisition(json: unknown): SeriesAcquisition | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const o = json as Record<string, unknown>;
  const isObj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!Array.isArray(o.units) || !isObj(o.counts) || !isObj(o.jobs)) return undefined;
  return json as SeriesAcquisition;
}

/** Something is moving: a unit is in flight or a search/import/hydrate job runs. */
export function isActive(acq?: SeriesAcquisition | null): boolean {
  if (!acq) return false;
  return acq.counts.inFlight > 0 || acq.jobs.searching || acq.jobs.importing || acq.jobs.hydrating;
}

/**
 * Live per-unit acquisition state for a series (`GET /api/series/{id}/acquisition`).
 * Polls every 3 s while anything is in flight, every 30 s otherwise.
 */
export function useSeriesAcquisition(
  seriesId: number,
): UseQueryResult<SeriesAcquisition | undefined> {
  return useQuery<SeriesAcquisition | null, Error, SeriesAcquisition | undefined>({
    queryKey: ['series-acquisition', seriesId],
    queryFn: async () => {
      const r = await apiFetch(`/api/series/${seriesId}/acquisition`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      // TanStack Query rejects undefined query data, so a malformed body is
      // stored as null and surfaced as undefined by `select`.
      return parseAcquisition(await r.json()) ?? null;
    },
    select: (d) => d ?? undefined,
    refetchInterval: (q) => (isActive(q.state.data) ? 3000 : 30000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
}

/** `${kind}:${unitId}` key shared by the poll and the server-rendered tiles. */
export function unitKey(kind: 'volume' | 'chapter', id: number): string {
  return `${kind}:${id}`;
}

/**
 * Pull fresh server-rendered rows (files, read states) when the poll shows a
 * unit owned that the server-rendered page does not, including on the very
 * first poll (an import that finished between render and poll). Each unit id
 * triggers at most one refresh, so a refresh that has not landed yet (or a
 * unit the server never renders as owned) cannot loop.
 */
export function useRefreshWhenNewlyOwned(
  acq: SeriesAcquisition | undefined,
  serverOwned: ReadonlySet<string>,
  refresh: () => void,
): void {
  const refreshed = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!acq) return;
    const stale = acq.units
      .filter((u) => u.state === 'owned')
      .map((u) => unitKey(u.kind, u.unitId))
      .filter((k) => !serverOwned.has(k));
    if (!stale.some((k) => !refreshed.current.has(k))) return;
    for (const k of stale) refreshed.current.add(k);
    refresh();
  }, [acq, serverOwned, refresh]);
}
