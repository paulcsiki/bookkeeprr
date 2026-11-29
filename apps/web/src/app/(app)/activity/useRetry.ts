'use client';

import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import type { ActivityErrorKind, ActivityRow } from './ActivityRowCard';

class AlreadyRetriedError extends Error {}

type RetryOneResult = { queued: boolean; rejected: boolean };
type RetryAllResult = { retried: number; searches: number };

async function failIfNotOk(r: Response, fallback: string): Promise<void> {
  if (r.ok) return;
  if (r.status === 409) throw new AlreadyRetriedError('Already retried');
  if (r.status === 403) throw new Error('You do not have permission to retry downloads');
  throw new Error(await errorMessage(r, fallback));
}

export function useRetry(): {
  retryOne: UseMutationResult<RetryOneResult, Error, ActivityRow>;
  retryAll: UseMutationResult<RetryAllResult, Error, ActivityErrorKind | undefined>;
} {
  const qc = useQueryClient();

  const refresh = (seriesId?: number): void => {
    void qc.invalidateQueries({ queryKey: ['downloads'] });
    void qc.invalidateQueries({ queryKey: ['downloads', 'counts'] });
    if (seriesId !== undefined) {
      void qc.invalidateQueries({ queryKey: ['series-releases', seriesId] });
    } else {
      void qc.invalidateQueries({ queryKey: ['series-releases'] });
    }
  };

  const onError = (err: Error): void => {
    if (err instanceof AlreadyRetriedError) {
      toast.info('Already retried');
      return;
    }
    toast.error(err.message);
  };

  const retryOne = useMutation<RetryOneResult, Error, ActivityRow>({
    mutationFn: async (row) => {
      const r = await apiFetch(`/api/downloads/${encodeURIComponent(row.clientRef)}/retry`, {
        method: 'POST',
      });
      await failIfNotOk(r, 'Retry failed');
      return (await r.json()) as RetryOneResult;
    },
    onSuccess: (res, row) => {
      const name = row.series?.title ?? 'Download';
      if (res.queued) toast.success(`Re-search queued for ${name}`);
      else toast.success(`${name} was retried, not monitored so no search was queued`);
      refresh(row.series?.id);
    },
    onError: (err) => {
      onError(err);
      if (err instanceof AlreadyRetriedError) refresh();
    },
  });

  const retryAll = useMutation<RetryAllResult, Error, ActivityErrorKind | undefined>({
    mutationFn: async (kind) => {
      const r = await apiFetch('/api/downloads/retry-failed', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(kind ? { kind } : {}),
      });
      await failIfNotOk(r, 'Retry failed');
      return (await r.json()) as RetryAllResult;
    },
    onSuccess: (res) => {
      toast.success(
        `Retried ${res.retried} ${res.retried === 1 ? 'download' : 'downloads'}, ${res.searches} ${res.searches === 1 ? 'search' : 'searches'} queued`,
      );
      refresh();
    },
    onError: (err) => {
      onError(err);
      if (err instanceof AlreadyRetriedError) refresh();
    },
  });

  return { retryOne, retryAll };
}
