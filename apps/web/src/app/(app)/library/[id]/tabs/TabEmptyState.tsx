'use client';

import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { apiFetch } from '@/lib/api-fetch';
import { unitsFor } from '../view-model';

type HydrationStatus = { running?: boolean; kinds?: string[]; hydrating?: boolean };

const VOLUME_KINDS = new Set([
  'mangadex_volume_hydrate',
  'metadata_hydrate',
  'comicvine_hydrate',
  'novel_updates_hydrate',
]);
const CHAPTER_KINDS = new Set(['novel_updates_chapter_sync', 'mangadex_chapter_sync']);

/**
 * Polls the shared `hydration-status` query (deduped with HydrationIndicator via
 * the identical queryKey). Returns the active kinds; never throws into render.
 */
function useActiveJobKinds(seriesId: number): string[] {
  const { data } = useQuery<HydrationStatus, Error>({
    queryKey: ['hydration-status', seriesId],
    queryFn: async () => {
      const r = await apiFetch(`/api/series/${seriesId}/hydration-status`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<HydrationStatus>;
    },
    refetchInterval: 2_000,
    refetchOnWindowFocus: false,
    staleTime: 0,
  });
  return data?.kinds ?? [];
}

/** Fixed-height empty box: the working and idle states share it, so nothing shifts. */
function EmptyBox({
  working,
  label,
  title,
  body,
}: {
  working: boolean;
  label: string;
  title: string;
  body: string;
}): React.JSX.Element {
  return (
    <div className="grid min-h-[320px] place-items-center rounded-2xl border border-dashed border-border p-8 text-center">
      {working ? (
        <div
          className="flex items-center gap-2.5 font-mono text-[12.5px] uppercase tracking-[0.12em] text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden /> {label}
        </div>
      ) : (
        <div className="max-w-[360px]">
          <div className="font-display text-[18px] font-semibold text-foreground">{title}</div>
          <p className="mt-1.5 text-[14px] text-muted-foreground">{body}</p>
        </div>
      )}
    </div>
  );
}

/**
 * Empty state for the Volumes (Issues / Books) tab when the series has none.
 * While a volume/metadata job runs it says so; otherwise a steady hint.
 */
export function VolumesEmptyState({
  seriesId,
  contentType = 'manga',
}: {
  seriesId: number;
  contentType?: ContentType;
}): React.JSX.Element {
  const kinds = useActiveJobKinds(seriesId);
  const units = unitsFor(contentType);
  return (
    <EmptyBox
      working={kinds.some((k) => VOLUME_KINDS.has(k))}
      label={`Fetching ${units.many}…`}
      title={`No ${units.many} yet`}
      body={`${units.tab} show up once metadata loads or you import a release.`}
    />
  );
}

/** Empty state for the Chapters tab while chapters are still syncing. */
export function ChaptersEmptyState({
  seriesId,
  totalChapters,
}: {
  seriesId: number;
  totalChapters: number | null;
}): React.JSX.Element {
  const kinds = useActiveJobKinds(seriesId);
  return (
    <EmptyBox
      working={kinds.some((k) => CHAPTER_KINDS.has(k))}
      label="Syncing chapters…"
      title="No chapters yet"
      body={
        totalChapters
          ? `0 of ${totalChapters} chapters synced. None are available on connected sources yet.`
          : 'Chapters show up once a source lists them.'
      }
    />
  );
}
