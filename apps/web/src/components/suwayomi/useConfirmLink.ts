'use client';

import { createElement, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { SuwayomiApiError, confirmLink, type ConfirmLinkBody } from './api';
import { useSuwayomiSeriesRefresh } from './useSuwayomiSeriesRefresh';
import { GranularityChoiceDialog, type GranularityChoice } from './GranularityChoiceDialog';

type Ask = { seriesId: number; mangaId: number; ownedVolumeFiles: number };

export function useConfirmLink({ onDone }: { onDone?: () => void } = {}): {
  confirm: (seriesId: number, mangaId: number) => Promise<void>;
  dialog: ReactNode;
  pending: boolean;
} {
  const refreshSeries = useSuwayomiSeriesRefresh();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);

  async function send(seriesId: number, body: ConfirmLinkBody): Promise<void> {
    setBusy(true);
    try {
      const res = await confirmLink(seriesId, body);
      toast.success('Link confirmed');
      refreshSeries(seriesId, { pollJobId: res.pollJobId });
      onDone?.();
    } catch (err) {
      if (err instanceof SuwayomiApiError && err.status === 409) {
        if (err.code === 'needs-granularity-choice') {
          setAsk({
            seriesId,
            mangaId: body.mangaId ?? 0,
            ownedVolumeFiles: err.ownedVolumeFiles ?? 0,
          });
          return;
        }
        if (err.code === 'proposal-changed' || err.code === 'link-not-confirmable') {
          toast.error('This proposal changed, refreshed the list');
          refreshSeries(seriesId);
          onDone?.();
          return;
        }
      }
      toast.error(err instanceof Error ? err.message : 'Could not confirm the link');
    } finally {
      setBusy(false);
    }
  }

  function choose(choice: GranularityChoice): void {
    if (!ask) return;
    const { seriesId, mangaId } = ask;
    setAsk(null);
    void send(seriesId, { mangaId, ...choice });
  }

  const dialog = createElement(GranularityChoiceDialog, {
    open: ask !== null,
    ownedVolumeFiles: ask?.ownedVolumeFiles ?? 0,
    onChoose: choose,
    onCancel: () => setAsk(null),
  });

  return { confirm: (seriesId, mangaId) => send(seriesId, { mangaId }), dialog, pending: busy };
}
