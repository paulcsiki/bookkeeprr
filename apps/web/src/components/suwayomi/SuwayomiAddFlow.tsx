'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfigureSheet } from '@/components/add/ConfigureSheet';
import {
  toSheetHit,
  type AddSheetTarget,
  type MangaSheetHit,
} from '@/components/add/result-adapter';
import type { DiscoverResult } from '@/app/api/discover/search/route';
import {
  SUWAYOMI_KEYS,
  SuwayomiApiError,
  getSuwayomiManga,
  setManualLink,
  suwayomiThumbSrc,
  type ManualLinkBody,
  type SuwayomiLibraryMatch,
} from './api';
import type { SuwayomiAddContext } from './add-context';
import { GranularityChoiceDialog, type GranularityChoice } from './GranularityChoiceDialog';
import { MatchStep, type MatchChoice, type MatchContentType } from './MatchStep';
import { useSuwayomiSeriesRefresh } from './useSuwayomiSeriesRefresh';

export type { SuwayomiAddContext } from './add-context';

/** Suwayomi status -> the series status a no-match add starts with. */
const FALLBACK_STATUS: Record<string, MangaSheetHit['status']> = {
  COMPLETED: 'finished',
  PUBLISHING_FINISHED: 'finished',
  CANCELLED: 'cancelled',
  ON_HIATUS: 'hiatus',
};

/** The link and fallback details for a Suwayomi result (`source: 'suwayomi'`). */
export function suwayomiAddContext(
  result: DiscoverResult,
  detail?: { chapterCount: number; description: string | null; author: string | null },
): SuwayomiAddContext {
  const s = result.suwayomi!;
  return {
    link: {
      sourceId: s.sourceId,
      sourceName: s.sourceName,
      mangaId: s.mangaId,
      mangaTitle: result.title,
      mangaUrl: s.url,
      thumbnailUrl: result.coverUrl ?? null,
      ...(detail ? { chapterCount: detail.chapterCount } : {}),
    },
    fallback: {
      title: result.title,
      // The raw Suwayomi path only resolves through the thumbnail proxy.
      coverUrl: suwayomiThumbSrc(result.coverUrl ?? null),
      description: detail?.description ?? result.description ?? null,
      author: detail?.author ?? result.author ?? null,
    },
  };
}

/** A manga add target built from the source's own details (no provider ids). */
function fallbackTarget(result: DiscoverResult, ctx: SuwayomiAddContext): AddSheetTarget {
  const status = result.suwayomi?.status;
  return {
    type: 'manga',
    hit: {
      anilistId: null,
      malId: null,
      titleEnglish: ctx.fallback.title,
      titleRomaji: null,
      titleNative: null,
      coverUrl: ctx.fallback.coverUrl,
      status: (status && FALLBACK_STATUS[status]) || 'releasing',
      format: null,
      startYear: null,
      author: ctx.fallback.author,
    },
  };
}

/**
 * Adds a Suwayomi manga to the library: a metadata match step, then either a
 * link to the series already in the library or the configure sheet with the
 * link carried on the create. Admin only (Suwayomi results are only shown to
 * admins).
 */
export function SuwayomiAddFlow({
  result,
  groupId = null,
  initialContentType = 'manga',
  onAdded,
  onNavigate,
  onClose,
}: {
  result: DiscoverResult;
  /** The Add dialog's "Add into" group (null/omitted = Library root). */
  groupId?: number | null;
  /** The content type the match step starts on (the caller's type filter). */
  initialContentType?: MatchContentType;
  /** Called once the title is in the library: a series was created or linked. */
  onAdded?: (seriesId?: number) => void;
  /** Runs before a "View series" toast action navigates (closes the host modal). */
  onNavigate?: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const s = result.suwayomi!;
  const refreshSeries = useSuwayomiSeriesRefresh();
  // Read whatever the detail view already loaded; never trigger the slow fetch here.
  const detail = useQuery({
    queryKey: SUWAYOMI_KEYS.manga(s.mangaId),
    queryFn: () => getSuwayomiManga(s.mangaId),
    enabled: false,
  });
  const ctx = suwayomiAddContext(result, detail.data);

  const [target, setTarget] = useState<AddSheetTarget | null>(null);
  const [linking, setLinking] = useState(false);
  const [ask, setAsk] = useState<{
    series: SuwayomiLibraryMatch;
    body: ManualLinkBody;
    ownedVolumeFiles: number;
  } | null>(null);

  function add(choice: MatchChoice): void {
    setTarget(choice.kind === 'none' ? fallbackTarget(result, ctx) : toSheetHit(choice.result));
  }

  async function link(series: SuwayomiLibraryMatch, body: ManualLinkBody): Promise<void> {
    setLinking(true);
    try {
      const res = await setManualLink(series.seriesId, body);
      toast.success(`Linked "${series.title}"`);
      refreshSeries(series.seriesId, { pollJobId: res.pollJobId });
      onAdded?.(series.seriesId);
      onClose();
    } catch (err) {
      if (
        err instanceof SuwayomiApiError &&
        err.status === 409 &&
        err.code === 'needs-granularity-choice'
      ) {
        setAsk({ series, body, ownedVolumeFiles: err.ownedVolumeFiles ?? 0 });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Could not link the series');
    } finally {
      setLinking(false);
    }
  }

  function choose(choice: GranularityChoice): void {
    if (!ask) return;
    const { series, body } = ask;
    setAsk(null);
    void link(series, { ...body, ...choice });
  }

  if (target) {
    return (
      <ConfigureSheet
        target={target}
        groupId={groupId}
        suwayomi={ctx}
        onAdded={onAdded}
        onNavigate={onNavigate}
        onClose={onClose}
      />
    );
  }

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Match {result.title}</DialogTitle>
            <DialogDescription>
              Pick the metadata the new series is built from. It is linked to this Suwayomi manga so
              chapters start arriving.
            </DialogDescription>
          </DialogHeader>
          <MatchStep
            result={result}
            initialContentType={initialContentType}
            busy={linking}
            onAdd={add}
            onLinkExisting={(series) => void link(series, ctx.link)}
            onCancel={onClose}
          />
        </DialogContent>
      </Dialog>
      <GranularityChoiceDialog
        open={ask !== null}
        ownedVolumeFiles={ask?.ownedVolumeFiles ?? 0}
        onChoose={choose}
        onCancel={() => setAsk(null)}
      />
    </>
  );
}
