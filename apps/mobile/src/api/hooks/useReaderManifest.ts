import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { ReaderManifest } from '@/api/schemas';

export interface ReaderManifestParams {
  /** Resolve a manifest for an audio volume (or the volume's primary file). */
  volumeId?: number;
  /** Resolve a manifest for a specific library file (paged formats). */
  fileId?: number;
}

/**
 * How often the manifest is refreshed. Its `epubResourceToken` (the scoped
 * token EPUB sub-resources and the MOBI/AZW3 download carry) lives one hour on
 * the server, so this is comfortably inside that.
 */
export const READER_MANIFEST_REFRESH_MS = 40 * 60 * 1000;

/**
 * A manifest as cached by `useReaderManifest`: the server's manifest plus
 * `fetchedAt`, the time it came from the server. Progress saves write into the
 * cached manifest (which resets the query's `dataUpdatedAt`), so the resource
 * token's age is tracked by `fetchedAt`, which those writes carry over.
 */
export type CachedReaderManifest = ReaderManifest & { fetchedAt?: number };

/** True once a fetched manifest's resource token is due for a refresh. */
export function manifestDueForRefresh(
  fetchedAt: number | undefined,
  now: number = Date.now(),
): boolean {
  return fetchedAt !== undefined && fetchedAt > 0 && now - fetchedAt >= READER_MANIFEST_REFRESH_MS;
}

/** How long to wait between refresh attempts once the token is overdue. */
export const READER_MANIFEST_RETRY_MS = 60_000;

/**
 * Milliseconds until the next refresh attempt. Used as the refetch interval:
 * query-core re-arms the interval timer on every cache update (each progress
 * save), so every delay counts down to a fixed point in time rather than
 * starting over from "now". Until the token is due that point is `fetchedAt`
 * plus the refresh window. Once overdue (the refresh failed, or was skipped
 * in the background) it retries a minute after the last attempt, the later
 * of the failed fetch (`errorUpdatedAt`) and the due time, instead of
 * hammering the server.
 */
export function manifestRefreshDelay(
  fetchedAt: number | undefined,
  now: number = Date.now(),
  lastErrorAt: number = 0,
): number {
  if (fetchedAt === undefined) return READER_MANIFEST_REFRESH_MS;
  const dueAt = fetchedAt + READER_MANIFEST_REFRESH_MS;
  if (dueAt > now) return Math.max(1000, dueAt - now);
  const lastAttemptAt = Math.max(lastErrorAt, dueAt);
  return Math.max(1000, lastAttemptAt + READER_MANIFEST_RETRY_MS - now);
}

type ManifestQuery = { state: { data: CachedReaderManifest | undefined } };
/** `'always'` once the token is due (the progress writes keep the cache looking fresh). */
const refetchWhenDue = (query: ManifestQuery) =>
  manifestDueForRefresh(query.state.data?.fetchedAt) ? ('always' as const) : false;

/**
 * Fetch + validate the reader manifest for a readable. The server requires
 * exactly one of `volumeId` / `fileId`; the query stays disabled until one is
 * provided (and the user is authenticated).
 */
export function useReaderManifest(params: ReaderManifestParams) {
  const { state, signOut } = useAuth();
  const hasTarget = params.volumeId !== undefined || params.fileId !== undefined;
  return useQuery({
    enabled: state.status === 'authenticated' && hasTarget,
    queryKey: ['reader-manifest', params],
    // A refetch mints a new resource token and replaces the cached progress.
    // The readers read both through refs so a refetch never reloads the open
    // book, but there is still nothing to gain from refetching on every app
    // foreground or reconnect: only refresh when the token is due. Opening the
    // reader again renders the cached manifest (progress is mirrored into it
    // locally by useReadingProgress), and the periodic refetch keeps the token
    // valid through a long session.
    staleTime: READER_MANIFEST_REFRESH_MS,
    // Due-ness is measured from `fetchedAt`, not `dataUpdatedAt`: progress
    // saves rewrite the cached manifest every few seconds while reading, which
    // keeps it looking fresh to the staleness check, so these return 'always'
    // (bypassing it) once the token is actually due.
    refetchOnMount: (query) => (refetchWhenDue(query) === 'always' ? 'always' : true),
    refetchOnWindowFocus: refetchWhenDue,
    refetchOnReconnect: refetchWhenDue,
    refetchInterval: (query) =>
      manifestRefreshDelay(query.state.data?.fetchedAt, Date.now(), query.state.errorUpdatedAt),
    queryFn: async (): Promise<CachedReaderManifest> => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const qs = new URLSearchParams(
        params.volumeId !== undefined
          ? { volumeId: String(params.volumeId) }
          : { fileId: String(params.fileId) },
      );
      const raw = await client.get(`/api/reader/manifest?${qs.toString()}`);
      return { ...ReaderManifest.parse(raw), fetchedAt: Date.now() };
    },
  });
}
