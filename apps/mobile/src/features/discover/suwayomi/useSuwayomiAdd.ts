import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { NavigationContext } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import type { AddBodyInput, AddOptions } from '@/api/add-body';
import { useAddSeries } from '@/api/hooks/useAddSeries';
import { granularityAsk, useSuwayomiLinkActions } from '@/api/hooks/useSuwayomi';
import { SuwayomiLinkResponse, type ManualLinkBody } from '@/api/schemas/suwayomi';
import { toast } from '@/state/toastStore';
import { setAddState } from '@/state/discoverAddStore';
import type { GranularityChoice } from '@/features/settings/suwayomi/GranularitySheet';
import { createdSeriesId } from '../addToast';
import { addErrorMessage, conflictSeriesId, seriesOpener } from '../useDiscoverAdd';
import { buildSuwayomiAddBody, createLinkOutcome } from './model';

const ACTION_TOAST_MS = 6000;

/** Queries a Suwayomi add or link changes (spec "After add"). */
export const SUWAYOMI_ADD_INVALIDATES = [
  'library',
  'series',
  'suwayomi-links',
  'dashboard',
  'calendar',
] as const;

/** A volume/chapter question waiting for an answer (create echo or link 409). */
export type GranularityAsk = {
  seriesId: number;
  title: string;
  ownedVolumeFiles: number;
  link: ManualLinkBody;
  /** `create`: the series exists already, so cancelling keeps it unlinked. */
  kind: 'create' | 'link';
  /** The Discover tile a link-existing came from (marked added once linked). */
  resultKey?: string | undefined;
};

export type CreateArgs = {
  input: AddBodyInput;
  link: ManualLinkBody;
  profileId: number;
  groupId: number | null;
  options: AddOptions;
  /** Discover add-state key of the source result (marks its card "In library"). */
  resultKey: string;
};

/**
 * Adds a Suwayomi manga: `POST /api/series` with `suwayomiLink`, then reads
 * the echo (linked, the volume/chapter question, or a refusal with the series
 * created anyway), or links an existing library series with the link PUT.
 * `ask` drives the GranularitySheet; `choose` / `cancel` answer it. `onDone`
 * runs once the title is in the library (added or linked).
 */
export function useSuwayomiAdd(onDone: () => void) {
  const { mutateAsync } = useAddSeries();
  const qc = useQueryClient();
  const actions = useSuwayomiLinkActions();
  const navigation = useContext(NavigationContext);
  const [ask, setAsk] = useState<GranularityAsk | null>(null);
  const [busy, setBusy] = useState(false);
  // A toast action (Link it) can run after the screen hosting the question
  // sheet has gone; then the question can't be asked here.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(
    (seriesId: number, pollJobId?: number | null) => {
      for (const key of SUWAYOMI_ADD_INVALIDATES) void qc.invalidateQueries({ queryKey: [key] });
      if (pollJobId != null) {
        // The first poll fills the chapter list: refresh the series after it.
        void actions
          .waitForJob(pollJobId)
          .catch(() => undefined)
          .then(() => {
            void qc.invalidateQueries({ queryKey: ['series', seriesId] });
            void qc.invalidateQueries({ queryKey: ['series-chapters', seriesId] });
          });
      }
    },
    [qc, actions],
  );

  const viewAction = (seriesId: number) => {
    const open = seriesOpener(navigation);
    return open
      ? {
          action: { label: 'View series', onPress: () => open(String(seriesId)) },
          durationMs: ACTION_TOAST_MS,
        }
      : {};
  };

  const linked = (seriesId: number, message: string, pollJobId?: number | null) => {
    toast({ message, tone: 'ok', ...viewAction(seriesId) });
    refresh(seriesId, pollJobId);
  };

  const create = async (a: CreateArgs): Promise<boolean> => {
    setBusy(true);
    setAddState(a.resultKey, 'adding');
    const title = a.input.title;
    try {
      const body = buildSuwayomiAddBody(a.input, a.link, a.profileId, a.groupId, a.options);
      const res = await mutateAsync(body);
      const id = createdSeriesId(res);
      setAddState(a.resultKey, 'added', undefined, id);
      const seriesId = id ? Number(id) : null;
      const outcome = createLinkOutcome(res);
      if (seriesId === null) {
        toast({ message: `Added "${title}"`, tone: 'ok' });
        onDone();
        return true;
      }
      if (outcome.kind === 'linked') {
        linked(seriesId, `Added and linked "${title}"`, outcome.pollJobId);
        onDone();
      } else if (outcome.kind === 'granularity') {
        setAsk({
          seriesId,
          title,
          ownedVolumeFiles: outcome.ownedVolumeFiles,
          link: a.link,
          kind: 'create',
        });
      } else {
        toast({
          message: `Added "${title}". Linking failed: ${outcome.error}`,
          tone: 'info',
          ...viewAction(seriesId),
        });
        refresh(seriesId);
        onDone();
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const existing = conflictSeriesId(err);
        setAddState(
          a.resultKey,
          existing != null ? 'added' : 'idle',
          undefined,
          existing != null ? String(existing) : null,
        );
        // The series is there already: offer to link it to this source manga
        // instead (the add's purpose), with the volume/chapter question if asked.
        toast({
          message: `"${title}" is already in your library`,
          ...(existing != null
            ? {
                sub: 'Link it to this Suwayomi manga instead.',
                action: {
                  label: 'Link it',
                  onPress: () => void putLink(existing, title, a.link, 'link', a.resultKey),
                },
                durationMs: ACTION_TOAST_MS,
              }
            : {}),
          tone: 'info',
        });
        return false;
      }
      const msg =
        err instanceof ApiError && err.status === 403
          ? 'Only admins can use Suwayomi.'
          : addErrorMessage(err);
      setAddState(a.resultKey, 'error', msg);
      toast({ message: `Couldn't add "${title}"`, sub: msg, tone: 'err' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Link the manga to a library series (or answer the volume/chapter question). */
  const putLink = async (
    seriesId: number,
    title: string,
    link: ManualLinkBody,
    kind: 'create' | 'link',
    resultKey?: string,
  ): Promise<boolean> => {
    setBusy(true);
    try {
      const res = SuwayomiLinkResponse.safeParse(await actions.manualLink(seriesId, link));
      // The source tile is that library series now: Discover shows it added.
      if (resultKey) setAddState(resultKey, 'added', undefined, String(seriesId));
      linked(
        seriesId,
        kind === 'create' ? `Added and linked "${title}"` : `Linked "${title}"`,
        res.success ? res.data.pollJobId : null,
      );
      onDone();
      return true;
    } catch (err) {
      const g = granularityAsk(err);
      if (g) {
        if (!mountedRef.current) {
          // Nobody can see the volumes/chapters sheet any more: say where to
          // finish instead of dropping the question silently.
          toast({
            message: `"${title}" isn't linked yet`,
            sub: 'Pick volumes or chapters from the series page.',
            tone: 'info',
            ...viewAction(seriesId),
          });
          return false;
        }
        setAsk({ seriesId, title, ownedVolumeFiles: g.ownedVolumeFiles, link, kind, resultKey });
        return false;
      }
      const msg =
        err instanceof ApiError && err.status === 403
          ? 'Only admins can use Suwayomi.'
          : addErrorMessage(err);
      if (kind === 'create') {
        toast({ message: `Added "${title}". Linking failed: ${msg}`, tone: 'info' });
        refresh(seriesId);
        onDone();
      } else {
        toast({ message: `Couldn't link "${title}"`, sub: msg, tone: 'err' });
      }
      return false;
    } finally {
      setBusy(false);
    }
  };

  const linkExisting = (
    series: { seriesId: number; title: string },
    link: ManualLinkBody,
    resultKey?: string,
  ) => putLink(series.seriesId, series.title, link, 'link', resultKey);

  const choose = (choice: GranularityChoice) => {
    if (!ask) return;
    const a = ask;
    setAsk(null);
    void putLink(a.seriesId, a.title, { ...a.link, ...choice }, a.kind, a.resultKey);
  };

  const cancel = () => {
    if (!ask) return;
    const a = ask;
    setAsk(null);
    if (a.kind === 'create') {
      toast({
        message: `Added "${a.title}" without a Suwayomi link. Link it from the series page.`,
        tone: 'info',
      });
      refresh(a.seriesId);
      onDone();
    }
  };

  return { create, linkExisting, ask, choose, cancel, busy };
}
