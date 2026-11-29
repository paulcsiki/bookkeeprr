'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { setManualLink, type ManualLinkBody } from './api';
import { GranularityChoiceDialog, type GranularityChoice } from './GranularityChoiceDialog';
import { useSuwayomiSeriesRefresh } from './useSuwayomiSeriesRefresh';

/**
 * A Suwayomi manga being added through an add sheet: the link the create
 * carries (`suwayomiLink` on POST /api/series), and the source's own details
 * for the no-match fallback.
 */
export type SuwayomiAddContext = {
  link: ManualLinkBody;
  fallback: {
    title: string;
    coverUrl: string | null;
    description: string | null;
    author: string | null;
  };
};

/** The `suwayomiLink` outcome on a POST /api/series 201 body. */
export type CreateLinkOutcome =
  | { ok: true; pollJobId: number | null; needsGranularityChoice: boolean }
  | { ok: false; error: string; ownedVolumeFiles?: number };

type Pending = { seriesId: number; title: string; ownedVolumeFiles: number; done: () => void };

/**
 * Reports a create that carried `suwayomiLink`. A made link gets a success
 * toast. A volume-granularity series the link was refused for
 * (`needs-granularity-choice`) opens the granularity prompt, and the choice
 * saves the link with `PUT .../suwayomi/link`, so the add never ends with an
 * unlinked series the user did not choose. Any other refusal is a warning
 * (the series exists either way). `done` runs once the add is settled; render
 * `dialog` next to the sheet and hide the sheet while `asking`.
 */
export function useSuwayomiCreateReport(link: ManualLinkBody | undefined): {
  report: (
    seriesId: number,
    title: string,
    outcome: CreateLinkOutcome | undefined,
    done: () => void,
  ) => void;
  asking: boolean;
  dialog: React.JSX.Element;
} {
  const refreshSeries = useSuwayomiSeriesRefresh();
  const [pending, setPending] = useState<Pending | null>(null);

  const report = useCallback(
    (seriesId: number, title: string, outcome: CreateLinkOutcome | undefined, done: () => void) => {
      if (outcome?.ok) {
        toast.success(`Added and linked "${title}"`);
        refreshSeries(seriesId, { pollJobId: outcome.pollJobId });
        done();
        return;
      }
      if (outcome?.error === 'needs-granularity-choice' && link) {
        setPending({ seriesId, title, ownedVolumeFiles: outcome.ownedVolumeFiles ?? 0, done });
        return;
      }
      toast.warning(
        `Added "${title}". Linking failed: ${outcome?.error ?? 'no link result returned'}`,
      );
      refreshSeries(seriesId);
      done();
    },
    [link, refreshSeries],
  );

  async function choose(choice: GranularityChoice): Promise<void> {
    if (!pending || !link) return;
    const { seriesId, title, done } = pending;
    setPending(null);
    try {
      const res = await setManualLink(seriesId, { ...link, ...choice });
      toast.success(`Added and linked "${title}"`);
      refreshSeries(seriesId, { pollJobId: res.pollJobId });
    } catch (err) {
      toast.warning(
        `Added "${title}". Linking failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      refreshSeries(seriesId);
    }
    done();
  }

  function cancel(): void {
    if (!pending) return;
    const { seriesId, title, done } = pending;
    setPending(null);
    toast.warning(`Added "${title}" without a Suwayomi link. Link it from the series page.`);
    refreshSeries(seriesId);
    done();
  }

  const dialog = (
    <GranularityChoiceDialog
      open={pending !== null}
      ownedVolumeFiles={pending?.ownedVolumeFiles ?? 0}
      onChoose={(c) => void choose(c)}
      onCancel={cancel}
    />
  );

  return { report, asking: pending !== null, dialog };
}
