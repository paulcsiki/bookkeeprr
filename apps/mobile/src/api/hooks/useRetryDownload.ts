import { useCallback, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';
import { useOnlineGate } from '@/features/system/online';
import { toast } from '@/state/toastStore';
import type { FailureKind } from '@bookkeeprr/logic';

export const NO_HASH_YET = 'No torrent hash yet - try again in a moment';

/** The slice of a failed download the retry needs. */
export interface RetryTarget {
  qbtHash: string;
  series?: { id: number; title: string } | null;
}

type RetryOneResult = { queued: boolean; rejected: boolean };
type RetryAllResult = { retried: number; searches: number };

class AlreadyRetriedError extends Error {}

function classify(err: unknown): Error {
  if (err instanceof ApiError) {
    if (err.status === 409) return new AlreadyRetriedError('Already retried');
    if (err.status === 403) return new Error("You don't have permission to retry downloads");
  }
  return err instanceof Error ? err : new Error('Retry failed');
}

function useRefresh() {
  const qc = useQueryClient();
  return (seriesId?: number): void => {
    void qc.invalidateQueries({ queryKey: ['downloads'] });
    void qc.invalidateQueries({ queryKey: ['downloads', 'counts'] });
    // The Releases tab (interactive search) is keyed per series.
    void qc.invalidateQueries({
      queryKey: seriesId === undefined ? ['interactive'] : ['interactive', seriesId],
    });
  };
}

function reportError(err: Error, refresh: () => void): void {
  if (err instanceof AlreadyRetriedError) {
    toast({ message: 'Already retried', tone: 'info' });
    refresh();
    return;
  }
  toast({ message: err.message, tone: 'err' });
}

/** Retry one failed download and queue a re-search (`POST /api/downloads/:hash/retry`). */
export function useRetryDownload() {
  const { state, signOut } = useAuth();
  const refresh = useRefresh();
  const { gate } = useOnlineGate();
  const m = useMutation<RetryOneResult, Error, RetryTarget>({
    mutationFn: async (row) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      try {
        return await client.post<RetryOneResult>(
          `/api/downloads/${encodeURIComponent(row.qbtHash)}/retry`,
          {},
        );
      } catch (err) {
        throw classify(err);
      }
    },
    onSuccess: (res, row) => {
      const name = row.series?.title ?? 'Download';
      toast({
        message: res.queued
          ? `Re-search queued for ${name}`
          : `${name} was retried, not monitored so no search was queued`,
        tone: 'ok',
      });
      refresh(row.series?.id);
    },
    onError: (err) => reportError(err, () => refresh()),
  });
  const mutate = gate((row: RetryTarget) => {
    if (!row.qbtHash) {
      toast({ message: NO_HASH_YET, tone: 'err' });
      return;
    }
    m.mutate(row);
  });
  /** Retry several rows; resolves once every one has settled (each toasts). */
  const mutateMany = gate(async (rows: readonly RetryTarget[]): Promise<void> => {
    const ready = rows.filter((r) => r.qbtHash);
    if (ready.length < rows.length) toast({ message: NO_HASH_YET, tone: 'err' });
    await Promise.allSettled(ready.map((r) => m.mutateAsync(r)));
  });
  return { mutate, mutateMany, isPending: m.isPending, variables: m.variables };
}

/** Retry every failed download, optionally one failure kind (`POST /api/downloads/retry-failed`). */
export function useRetryFailedDownloads() {
  const { state, signOut } = useAuth();
  const refresh = useRefresh();
  const { gate } = useOnlineGate();
  const m = useMutation<RetryAllResult, Error, FailureKind | undefined>({
    mutationFn: async (kind) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      try {
        return await client.post<RetryAllResult>(
          '/api/downloads/retry-failed',
          kind ? { kind } : {},
        );
      } catch (err) {
        throw classify(err);
      }
    },
    onSuccess: (res) => {
      toast({
        message: `Retried ${res.retried} ${res.retried === 1 ? 'download' : 'downloads'}, ${res.searches} ${res.searches === 1 ? 'search' : 'searches'} queued`,
        tone: 'ok',
      });
      refresh();
    },
    onError: (err) => reportError(err, () => refresh()),
  });
  const mutate = gate((kind?: FailureKind) => m.mutate(kind));
  /** Like `mutate`, resolving once the request settles (it toasts either way). */
  const run = gate(async (kind?: FailureKind): Promise<void> => {
    await m.mutateAsync(kind).catch(() => undefined);
  });
  return { mutate, run, isPending: m.isPending };
}

/**
 * Activity's "Search again for all" / per-group retry. Filtered to one series
 * it retries the visible rows one by one (not every failure on the server);
 * otherwise one retry-failed request. A single in-flight flag covers the whole
 * batch, so a double tap can't send it twice; `pending` drives the button.
 */
export function useRetryRows(seriesId: string | number | undefined) {
  const retry = useRetryDownload();
  const retryAll = useRetryFailedDownloads();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const { mutateMany } = retry;
  const { run } = retryAll;
  const retryRows = useCallback(
    (list: readonly RetryTarget[], kind?: FailureKind): void => {
      if (inFlight.current) return;
      const started = seriesId ? mutateMany(list) : run(kind);
      if (!started) return; // offline: the gate already said so
      inFlight.current = true;
      setPending(true);
      void started.finally(() => {
        inFlight.current = false;
        setPending(false);
      });
    },
    [seriesId, mutateMany, run],
  );
  return { retryRows, pending };
}
