import { useCallback, useContext } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { NavigationContext, type NavigationProp } from '@react-navigation/native';
import { ApiError, createApiClient } from '@/api/client';
import { needsAudiobookResolve, resolveAudiobook } from '@/api/audiobook-resolve';
import { useAuth } from '@/auth/AuthContext';
import {
  AddBodyError,
  buildAddBody,
  quickAddMonitoring,
  type AddOptions,
  type Monitoring,
} from '@/api/add-body';
import type { DiscoverResultSources, DiscoverResultStatus } from '@/api/hooks/useDiscoverSearch';
import { useAddSeries } from '@/api/hooks/useAddSeries';
import { invalidateBookSeries } from '@/api/hooks/useBookSeries';
import { defaultProfileId, useQualityProfiles } from '@/api/hooks/useQualityProfiles';
import type { ContentType } from '@/api/schemas';
import { openSeriesInLibrary } from '@/navigation/openSeriesInLibrary';
import { openSeriesFromRoot } from '@/navigation/openFromRoot';
import type { AppTabsParamList, RootStackParamList } from '@/navigation/types';
import { addedDescription, createdMonitoring, createdSeriesId } from './addToast';
import { toast } from '@/state/toastStore';
import { setAddState, useDiscoverAdds, type AddState } from '@/state/discoverAddStore';
import { resultKey } from './model';

/** The fields of a Discover result the add flow needs. */
export type AddableResult = {
  contentType: ContentType;
  sourceId: string;
  title: string;
  author?: string | null | undefined;
  year?: number | null | undefined;
  isbn?: string | null | undefined;
  coverUrl?: string | null | undefined;
  /** Book blurb; ebook and audiobook adds store it. */
  description?: string | null | undefined;
  inLib?: boolean | undefined;
  /** Library series this result already is, when the server knows it. */
  inLibSeriesId?: number | null | undefined;
  /** Cross-linked provider ids; carried into the add body. */
  sources?: DiscoverResultSources | null | undefined;
  malId?: number | null | undefined;
  status?: DiscoverResultStatus | null | undefined;
};

export type AddChoice = {
  profileId?: number | undefined;
  groupId?: number | null | undefined;
  options?: AddOptions | undefined;
};

export const NO_PROFILE = 'No quality profile set up yet.';

/**
 * Plain copy for a failed add. Known server cases (a deleted quality profile
 * or group, a permission error, already in the library) get their own line;
 * other 4xx bodies pass their `error` / `message` through.
 */
export function addErrorMessage(err: unknown): string {
  if (err instanceof AddBodyError) return err.message;
  if (err instanceof ApiError) {
    const b = (err.body && typeof err.body === 'object' ? err.body : {}) as {
      error?: unknown;
      message?: unknown;
    };
    const error = typeof b.error === 'string' ? b.error : '';
    const message = typeof b.message === 'string' ? b.message : '';
    const code = (b as { code?: unknown }).code;
    if (err.status === 0) return "Couldn't reach the server.";
    // The server checks the collection before creating anything.
    if (code === 'book-series-not-found') {
      return 'That collection no longer exists. Nothing was added.';
    }
    if (code === 'book-series-content-type-mismatch') {
      return 'That collection holds another kind of book. Nothing was added.';
    }
    if (err.status === 403) return message || 'You don’t have permission to add series.';
    if (err.status === 409) return 'It’s already in your library.';
    if (/qualityProfileId|foreign key/i.test(error)) {
      return 'That quality profile no longer exists. Pick another in Add options.';
    }
    if (/groupId/i.test(error)) return 'That group was deleted. Pick another in Add options.';
    if (err.status >= 400 && err.status < 500 && (message || error)) return message || error;
  }
  return 'Please try again.';
}

/** The existing series a 409 names, when the server knows it. */
export function conflictSeriesId(err: unknown): number | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const id = (err.body as { id?: unknown } | null)?.id;
  return typeof id === 'number' ? id : null;
}

type Nav = {
  getState(): { routeNames?: string[] } | undefined;
  getParent(): Nav | undefined;
};

/**
 * A function that opens a series' detail from wherever the hook is used, or
 * null when no navigator that can do so is reachable. Walks up from the screen's
 * navigator: a navigator with a `Library` tab opens it directly (Discover and
 * Library stacks); the root stack (global Search, which sits above the tabs)
 * leaves the screen first, then navigates into the tab shell.
 */
export function seriesOpener(nav: unknown): ((seriesId: string) => void) | null {
  let cur = nav as Nav | undefined;
  while (cur && typeof cur.getState === 'function') {
    const names = cur.getState()?.routeNames ?? [];
    if (names.includes('Library')) {
      const tabs = cur as unknown as NavigationProp<AppTabsParamList>;
      return (id) => openSeriesInLibrary(tabs, id);
    }
    if (names.includes('App')) {
      const root = cur as unknown as NavigationProp<RootStackParamList>;
      return (id) => {
        root.goBack();
        openSeriesFromRoot(root, id);
      };
    }
    cur = typeof cur.getParent === 'function' ? cur.getParent() : undefined;
  }
  return null;
}

const ACTION_TOAST_MS = 6000;

/** The collection the add joined, when the reply says (a `bookSeriesId` add). */
export function joinedCollection(res: unknown): string | null {
  const bs = (res as { bookSeries?: { name?: unknown } } | null)?.bookSeries;
  return bs && typeof bs.name === 'string' && bs.name ? bs.name : null;
}

/** Success toast for an add: per-content-type copy, plus View series when the id is known. */
export function showAddedToast(
  nav: unknown,
  title: string,
  contentType: ContentType,
  monitoring: Monitoring,
  res: unknown,
): void {
  const seriesId = createdSeriesId(res);
  const open = seriesOpener(nav);
  const joined = joinedCollection(res);
  toast({
    message: joined ? `Added "${title}" to ${joined}` : `Added "${title}"`,
    sub: addedDescription(contentType, monitoring),
    tone: 'ok',
    // A tap target plus a two-line sub needs longer than the default 3 s.
    ...(seriesId && open
      ? {
          action: { label: 'View series', onPress: () => open(seriesId) },
          durationMs: ACTION_TOAST_MS,
        }
      : {}),
  });
}

/**
 * Add Discover results to the library. `add(r)` is the quick add (default
 * quality profile, Library root, future monitoring, server folder); the detail
 * sheet passes its chosen profile, group and options. States live in the
 * shared store; success and failure toast. `useAddSeries` invalidates the
 * library and discover queries.
 */
export function useDiscoverAdd() {
  const mutation = useAddSeries();
  // Optional: some hosts (and tests) render this without a query client.
  const queryClient = useContext(QueryClientContext);
  const { state: authState, signOut } = useAuth();
  // The context (not `useNavigation`) so the hook also works outside a navigator.
  const navigation = useContext(NavigationContext);
  const profiles = useQualityProfiles();
  const states = useDiscoverAdds((s) => s.states);
  const errors = useDiscoverAdds((s) => s.errors);
  const seriesIds = useDiscoverAdds((s) => s.seriesIds);
  const { mutateAsync } = mutation;
  const profileList = profiles.data;
  const profilesLoading = profiles.isLoading;

  const stateOf = useCallback(
    (r: AddableResult): AddState => (r.inLib ? 'added' : (states[resultKey(r)] ?? 'idle')),
    [states],
  );
  /** The series a local add created, when known (the server id wins when present). */
  const seriesIdOf = useCallback(
    (r: AddableResult): number | null => {
      const id = seriesIds[resultKey(r)];
      return id != null && /^\d+$/.test(id) ? Number(id) : null;
    },
    [seriesIds],
  );
  const errorOf = useCallback(
    (r: AddableResult): string | null => errors[resultKey(r)] ?? null,
    [errors],
  );

  const add = useCallback(
    async (r: AddableResult, choice: AddChoice = {}): Promise<boolean> => {
      const key = resultKey(r);
      const profileId = choice.profileId ?? defaultProfileId(profileList);
      if (profileId === undefined) {
        if (profilesLoading) {
          toast({ message: 'Still loading your quality profiles', sub: 'Try again in a moment.' });
          return false;
        }
        setAddState(key, 'error', NO_PROFILE);
        toast({ message: `Couldn't add "${r.title}"`, sub: NO_PROFILE, tone: 'err' });
        return false;
      }
      setAddState(key, 'adding');
      try {
        // Apple Books / NYT / LibriVox audiobooks: add by the Audible ASIN
        // (with Audible's title, author and cover) when one matches.
        const resolved =
          needsAudiobookResolve(r) && authState.status === 'authenticated'
            ? await resolveAudiobook(
                createApiClient(authState.creds, { onAuthFail: () => signOut() }),
                r,
              )
            : null;
        const body = buildAddBody(
          {
            contentType: r.contentType,
            sourceId: r.sourceId,
            title: resolved?.title || r.title,
            author: resolved?.author ?? r.author ?? null,
            year: r.year ?? null,
            isbn: r.isbn ?? null,
            coverUrl: resolved?.coverUrl ?? r.coverUrl ?? null,
            sources: resolved ? { ...r.sources, audnex: resolved.asin } : (r.sources ?? null),
            malId: r.malId ?? null,
            status: r.status ?? null,
            description: r.description ?? null,
          },
          profileId,
          choice.groupId ?? null,
          choice.options ?? {},
        );
        const res = await mutateAsync(body);
        setAddState(key, 'added', undefined, createdSeriesId(res));
        showAddedToast(
          navigation,
          r.title,
          r.contentType,
          choice.options?.monitoring ??
            createdMonitoring(res) ??
            quickAddMonitoring({ contentType: r.contentType, status: r.status ?? null }),
          res,
        );
        return true;
      } catch (err) {
        // Already in the library: mark it added and offer the existing series.
        // Without a series to open (no id in the 409, none on the result),
        // don't mark it added: the card would say "In library" with nothing
        // behind it while the detail sheet still offers Add.
        if (err instanceof ApiError && err.status === 409) {
          const existing = conflictSeriesId(err) ?? r.inLibSeriesId ?? null;
          setAddState(
            key,
            existing != null ? 'added' : 'idle',
            undefined,
            existing != null ? String(existing) : null,
          );
          const open = seriesOpener(navigation);
          // Added from a collection's missing-book search (admin): the title
          // is already here, so offer to put that series in the collection.
          const joinId = choice.options?.bookSeriesId;
          const joinAction =
            existing != null && joinId != null
              ? {
                  label: 'Add to collection',
                  onPress: () => {
                    if (authState.status !== 'authenticated') return;
                    createApiClient(authState.creds, { onAuthFail: () => signOut() })
                      .post(`/api/book-series/${joinId}/members`, { seriesId: existing })
                      .then(() => {
                        if (queryClient) invalidateBookSeries(queryClient);
                      })
                      .then(
                        () =>
                          toast({ message: `Added "${r.title}" to the collection`, tone: 'ok' }),
                        (joinErr: unknown) =>
                          toast({
                            message: `Couldn't add "${r.title}" to the collection`,
                            sub: addErrorMessage(joinErr),
                            tone: 'err',
                          }),
                      );
                  },
                }
              : null;
          toast({
            message: `"${r.title}" is already in your library`,
            tone: 'info',
            ...(joinAction
              ? { action: joinAction, durationMs: ACTION_TOAST_MS }
              : existing != null && open
                ? {
                    action: { label: 'View series', onPress: () => open(String(existing)) },
                    durationMs: ACTION_TOAST_MS,
                  }
                : {}),
          });
          // Nothing was added when no series is known: not a success.
          return existing != null;
        }
        const msg = addErrorMessage(err);
        setAddState(key, 'error', msg);
        toast({ message: `Couldn't add "${r.title}"`, sub: msg, tone: 'err' });
        return false;
      }
    },
    [mutateAsync, navigation, profileList, profilesLoading, authState, signOut, queryClient],
  );

  return {
    add,
    stateOf,
    errorOf,
    seriesIdOf,
    profiles: profileList ?? [],
    profilesLoading,
  };
}
