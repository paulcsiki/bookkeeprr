'use client';

import { addedDescription } from '@/components/add/add-toast-copy';
import { pickDefaultProfile } from '@/components/add/default-profile';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import type { DiscoverResult } from '@/app/api/discover/search/route';
import { buildSeriesBody, quickAddMonitoring } from './quick-add';
import { useAddTargetBookSeriesId } from './add-target';
import { toSheetHit, type AddSheetTarget } from './result-adapter';
import {
  needsAudiobookResolve,
  resolveAudiobook,
  applyResolvedAudiobook,
} from './audiobook-resolve';

type QualityProfile = { id: number; name: string; isDefault?: boolean };

export function resultKey(r: DiscoverResult): string {
  return `${r.contentType}::${r.sourceId}`;
}

/**
 * Shared "add to library" infrastructure used by both the global AddDialog and
 * the Discover detail modal. Owns the quality-profile query, the
 * quick-add POST path (via `buildSeriesBody`), the per-type configure-sheet
 * target (via `toSheetHit`), and optimistic in-library tracking. Centralising
 * this keeps a single source of truth for the add flow across both surfaces.
 *
 * `onNavigate` runs before a toast's "View series" navigates, so the hosting
 * modal can close itself instead of staying open over the series page.
 */
export function useAddInfra(opts?: { onNavigate?: () => void }): {
  addedKeys: Set<string>;
  addingKey: string | null;
  sheetTarget: AddSheetTarget | null;
  setSheetTarget: (t: AddSheetTarget | null) => void;
  /** The result the configure sheet was last opened for. */
  sheetResult: DiscoverResult | null;
  isInLib: (r: DiscoverResult) => boolean;
  /** True only once this result was added here (ignores the server's title-based `inLib`). */
  isAdded: (r: DiscoverResult) => boolean;
  markAdded: (r: DiscoverResult, seriesId?: number) => void;
  /** The library series id for a result: from the server, or from an add made here. */
  seriesIdFor: (r: DiscoverResult) => number | null;
  openConfigure: (r: DiscoverResult) => void | Promise<void>;
  quickAdd: (r: DiscoverResult, opts?: { groupId?: number | null }) => Promise<void>;
} {
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());
  const router = useRouter();
  const onNavigate = useRef(opts?.onNavigate);
  useEffect(() => {
    onNavigate.current = opts?.onNavigate;
  });
  const [addedIds, setAddedIds] = useState<Record<string, number>>({});
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [sheetTarget, setSheetTarget] = useState<AddSheetTarget | null>(null);
  const [sheetResult, setSheetResult] = useState<DiscoverResult | null>(null);

  const targetEbookSeriesId = useAddTargetBookSeriesId('ebook');
  const targetAudiobookSeriesId = useAddTargetBookSeriesId('audiobook');
  const profilesQuery = useQuery<QualityProfile[]>({
    queryKey: ['quality-profiles'],
    queryFn: async () => {
      const r = await apiFetch('/api/quality-profiles');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as QualityProfile[];
    },
  });

  const isInLib = useCallback(
    (r: DiscoverResult): boolean => r.inLib || addedKeys.has(resultKey(r)),
    [addedKeys],
  );
  const seriesIdFor = useCallback(
    (r: DiscoverResult): number | null => addedIds[resultKey(r)] ?? r.inLibSeriesId ?? null,
    [addedIds],
  );
  const viewAction = useCallback(
    (id: number) => ({
      label: 'View series',
      onClick: () => {
        onNavigate.current?.();
        router.push('/library/' + id);
      },
    }),
    [router],
  );
  const isAdded = useCallback(
    (r: DiscoverResult): boolean => addedKeys.has(resultKey(r)),
    [addedKeys],
  );
  const markAdded = useCallback((r: DiscoverResult, seriesId?: number): void => {
    const key = resultKey(r);
    setAddedKeys((s) => new Set(s).add(key));
    if (seriesId != null) setAddedIds((m) => ({ ...m, [key]: seriesId }));
  }, []);

  const openConfigure = useCallback(async (r: DiscoverResult) => {
    setSheetResult(r);
    // NYT/LibriVox audiobook tiles have no ASIN — resolve an Audible identity
    // first, then open the configure sheet seeded with the real ASIN. Other
    // tiles (and audnex audiobooks) open the sheet directly.
    if (needsAudiobookResolve(r)) {
      // Best-effort: enrich with the Audible identity when found, otherwise open
      // the sheet with the tile's own metadata (it adds title-keyed).
      try {
        const resolved = await resolveAudiobook(r);
        setSheetTarget(toSheetHit(resolved != null ? applyResolvedAudiobook(r, resolved) : r));
      } catch {
        setSheetTarget(toSheetHit(r));
      }
      return;
    }
    setSheetTarget(toSheetHit(r));
  }, []);

  const quickAdd = useCallback(
    async (r: DiscoverResult, opts?: { groupId?: number | null }) => {
      const key = resultKey(r);
      if (isInLib(r) || addingKey != null) return;

      const profile = pickDefaultProfile(profilesQuery.data);
      if (profile == null) {
        toast.error('No quality profile — configure one to add');
        void openConfigure(r);
        return;
      }

      setAddingKey(key);
      try {
        // NYT/LibriVox audiobook tiles carry no ASIN — resolve an Audible
        // identity before building the body. A null resolve aborts with a toast.
        let toAdd = r;
        if (needsAudiobookResolve(r)) {
          // Best-effort: use the Audible identity when found, else add with the
          // tile's own metadata (title-keyed). A missing Audible match must not
          // block the add — that's the quick-add failure this fixes.
          const resolved = await resolveAudiobook(r).catch(() => null);
          if (resolved != null) toAdd = applyResolvedAudiobook(r, resolved);
        }
        const built = buildSeriesBody(toAdd, {
          qualityProfileId: profile.id,
          groupId: opts?.groupId ?? null,
        });
        // The missing-book flow of a collection page: the title joins it.
        const joinId =
          toAdd.contentType === 'ebook'
            ? targetEbookSeriesId
            : toAdd.contentType === 'audiobook'
              ? targetAudiobookSeriesId
              : null;
        const body = joinId != null ? { ...built, bookSeriesId: joinId } : built;
        const resp = await apiFetch('/api/series', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        const respBody = (await resp.json().catch(() => ({}))) as { error?: string; id?: number };
        if (resp.status === 409) {
          setAddedKeys((s) => new Set(s).add(key));
          // Prefer the id the server names (it matched on provider ids); fall
          // back to the title-based in-library match.
          const existing =
            (typeof respBody.id === 'number' ? respBody.id : null) ?? r.inLibSeriesId ?? null;
          toast.info(
            `${r.title} is already in your library`,
            existing != null ? { action: viewAction(existing) } : undefined,
          );
          return;
        }
        if (!resp.ok) {
          throw new Error(respBody.error ?? `HTTP ${resp.status}`);
        }
        setAddedKeys((s) => new Set(s).add(key));
        if (typeof respBody.id === 'number') {
          const newId = respBody.id;
          setAddedIds((m) => ({ ...m, [key]: newId }));
          toast.success('Added "' + r.title + '"', {
            description: addedDescription(r.contentType, quickAddMonitoring(r)),
            action: viewAction(newId),
          });
        } else {
          toast.success('Added "' + r.title + '"');
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setAddingKey(null);
      }
    },
    [
      isInLib,
      addingKey,
      profilesQuery.data,
      openConfigure,
      viewAction,
      targetEbookSeriesId,
      targetAudiobookSeriesId,
    ],
  );

  return useMemo(
    () => ({
      addedKeys,
      addingKey,
      sheetTarget,
      setSheetTarget,
      sheetResult,
      isInLib,
      isAdded,
      markAdded,
      seriesIdFor,
      openConfigure,
      quickAdd,
    }),
    [
      addedKeys,
      addingKey,
      sheetTarget,
      sheetResult,
      isInLib,
      isAdded,
      markAdded,
      seriesIdFor,
      openConfigure,
      quickAdd,
    ],
  );
}
