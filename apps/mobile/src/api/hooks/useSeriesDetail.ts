// Reads and mutations behind the series detail screen. Every mutation
// invalidates the series query (and whatever list it shows up in) so the
// screen, the library and Activity reflect the change.
import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient, type ApiClient } from '@/api/client';
import { removeFinishedDownload } from '@/features/downloads/autoRemove';
import { forgetSeriesAdds } from '@/state/discoverAddStore';
import {
  LiveSearchResponse,
  RenamePlan,
  RenameResult,
  SeriesChaptersResponse,
  SeriesSuwayomiLinkResponse,
  SeriesToc,
  StoredReleasesResponse,
  type ContentType,
  type LiveSearchResult,
  type SeriesChapter,
} from '@/api/schemas';

export type ReleaseSource =
  { kind: 'cached'; releaseId: number } | { kind: 'live'; result: LiveSearchResult };

function useClient(): () => ApiClient {
  const { state, signOut } = useAuth();
  return () => {
    if (state.status !== 'authenticated') throw new Error('unauthenticated');
    return createApiClient(state.creds, { onAuthFail: () => signOut() });
  };
}

function useAuthed(): boolean {
  return useAuth().state.status === 'authenticated';
}

function invalidateSeries(qc: QueryClient, seriesId: number): void {
  void qc.invalidateQueries({ queryKey: ['series', seriesId] });
  void qc.invalidateQueries({ queryKey: ['series-chapters', seriesId] });
  void qc.invalidateQueries({ queryKey: ['library'] });
  // Calendar and Home "Coming up" show this series' dates and monitoring.
  void qc.invalidateQueries({ queryKey: ['calendar'] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
}

/* ---------- reads ---------- */

/**
 * Background hydration (or Refresh metadata) writes chapter and issue rows
 * after the series screen has loaded them, and nothing else refetches them on
 * React Native. When the series' `hydrating` flag goes from true to false,
 * refetch its chapters and acquisition state.
 */
export function useRefreshAfterHydration(seriesId: number, hydrating: boolean) {
  const qc = useQueryClient();
  const prev = useRef(hydrating);
  useEffect(() => {
    if (prev.current && !hydrating) {
      void qc.invalidateQueries({ queryKey: ['series-chapters', seriesId] });
      void qc.invalidateQueries({ queryKey: ['series', seriesId, 'acquisition'] });
    }
    prev.current = hydrating;
  }, [qc, seriesId, hydrating]);
}

export function useSeriesChapters(seriesId: number, enabled = true) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['series-chapters', seriesId],
    queryFn: async () =>
      SeriesChaptersResponse.parse(await client().get(`/api/series/${seriesId}/chapters`)).chapters,
  });
}

/** Imperative chapters fetch (cached), for a library Read on a chapter-file series. */
export function useFetchSeriesChapters(): (seriesId: number) => Promise<SeriesChapter[]> {
  const client = useClient();
  const qc = useQueryClient();
  return (seriesId) =>
    qc.fetchQuery({
      queryKey: ['series-chapters', seriesId],
      queryFn: async () =>
        SeriesChaptersResponse.parse(await client().get(`/api/series/${seriesId}/chapters`))
          .chapters,
      staleTime: 30_000,
    });
}

/** Stored releases only - opening the search sheet never calls the indexers. */
export function useSeriesReleases(seriesId: number, enabled: boolean) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['series-releases', seriesId],
    queryFn: async () =>
      StoredReleasesResponse.parse(await client().get(`/api/series/${seriesId}/releases`)).releases,
  });
}

export function useSeriesToc(seriesId: number, enabled: boolean) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['series-toc', seriesId],
    queryFn: async () => SeriesToc.parse(await client().get(`/api/series/${seriesId}/toc`)),
    staleTime: 5 * 60_000,
  });
}

export function useRenamePlan(seriesId: number, enabled: boolean) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['series-rename', seriesId],
    queryFn: async () => RenamePlan.parse(await client().get(`/api/series/${seriesId}/rename`)),
    staleTime: 0,
  });
}

export function useSuwayomiLink(seriesId: number, enabled: boolean) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['series-suwayomi', seriesId],
    queryFn: async () =>
      SeriesSuwayomiLinkResponse.parse(await client().get(`/api/series/${seriesId}/suwayomi/link`)),
  });
}

/* ---------- mutations ---------- */

export type SeriesPatch = Partial<{
  monitoring: 'none' | 'all' | 'future' | 'missing';
  rootPath: string;
  granularity: 'volume' | 'chapter';
  qualityProfileId: number;
  extraSearchTermsJson: string;
}>;

export function useUpdateSeries(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: SeriesPatch) => client().patch(`/api/series/${seriesId}`, patch),
    onSuccess: () => invalidateSeries(qc, seriesId),
  });
}

export function useDeleteSeries(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (deleteFiles: boolean) =>
      client().delete(`/api/series/${seriesId}?deleteFiles=${deleteFiles ? 'true' : 'false'}`),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ['series', seriesId] });
      forgetSeriesAdds(seriesId);
      void qc.invalidateQueries({ queryKey: ['library'] });
      // Discover tiles and search hits carry `inLib` for this series.
      for (const key of ['discover-browse', 'discover-category', 'discover-search']) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
      void qc.invalidateQueries({ queryKey: ['library-groups'] });
      void qc.invalidateQueries({ queryKey: ['book-series'] });
      void qc.invalidateQueries({ queryKey: ['continue-reading'] });
      // Its dates leave the calendar and Home (Coming up, Recently added).
      void qc.invalidateQueries({ queryKey: ['calendar'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useApplyRename(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      RenameResult.parse(await client().post(`/api/series/${seriesId}/rename`, {})),
    onSuccess: () => {
      invalidateSeries(qc, seriesId);
      void qc.invalidateQueries({ queryKey: ['series-rename', seriesId] });
    },
  });
}

export function useRefreshMetadata(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => client().post(`/api/series/${seriesId}/refresh-metadata`, {}),
    // The series now reports `hydrating`, which drives the polling + pill;
    // chapters refetch now and again when hydration ends.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['series', seriesId] });
      void qc.invalidateQueries({ queryKey: ['series-chapters', seriesId] });
    },
  });
}

export function useSetChapterRead(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ chapterId, read }: { chapterId: number; read: boolean }) =>
      client().post(`/api/series/${seriesId}/chapters/${chapterId}/read`, { read }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['series-chapters', seriesId] }),
  });
}

/** Server content-type vocabulary for the reader progress body. */
function serverType(ct: ContentType): string {
  return ct === 'novel' ? 'light_novel' : ct === 'audio' ? 'audiobook' : ct;
}

/**
 * Mark a volume read (progress 1, which also records a finished event) or
 * unread (drop its progress row) - the same routes the reader writes.
 */
export function useSetVolumeRead(seriesId: number, contentType: ContentType) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      volumeId,
      fileId,
      read,
    }: {
      volumeId: number;
      fileId: number | null;
      read: boolean;
    }) => {
      const key =
        contentType === 'audio' || fileId == null ? `audio:vol:${volumeId}` : `page:file:${fileId}`;
      const url = `/api/reader/progress/${encodeURIComponent(key)}`;
      if (!read) return client().delete(url);
      return client().put(url, {
        position: 1,
        seriesId,
        volumeId,
        libraryFileId: contentType === 'audio' ? null : fileId,
        contentType: serverType(contentType),
      });
    },
    onSuccess: (_res, { volumeId, fileId, read }) => {
      void qc.invalidateQueries({ queryKey: ['series', seriesId] });
      void qc.invalidateQueries({ queryKey: ['continue-reading'] });
      // "Remove when finished" applies to a manual mark too.
      if (read) {
        const key =
          contentType === 'audio' || fileId == null
            ? `audio:vol:${volumeId}`
            : `page:file:${fileId}`;
        void removeFinishedDownload(key, qc);
      }
    },
  });
}

/** Live indexer search - only ever run from an explicit "Search indexers now". */
export function useSearchIndexers(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (query: string | null) =>
      LiveSearchResponse.parse(
        await client().post('/api/search/interactive', {
          seriesId,
          ...(query ? { queryOverride: query } : {}),
        }),
      ).results,
    // A live search stores what it found, so the stored list picks them up.
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['series-releases', seriesId] }),
  });
}

/**
 * The few fields of the download row a duplicate-grab needs, parsed leniently
 * (one field the full Downloads schema rejects must not hide the wording).
 */
const DuplicateDownload = z.object({
  id: z.number(),
  status: z.string(),
  qbtHash: z.string().nullable().optional().catch(null),
  series: z.object({ id: z.number(), title: z.string() }).nullable().optional().catch(null),
});
export type DuplicateDownload = z.infer<typeof DuplicateDownload>;

/**
 * The server's 409 `duplicate-grab`: this exact torrent already has a finished
 * download row (failed or retired). `downloadId` is that row (from the 409
 * body); `download` is the row itself when the downloads list still has it;
 * the message is the server's own text. `forced` is true when the grab was
 * already a "Grab anyway" (`force: true`): the server then revives the
 * release's OWN failed or retired row, so a forced duplicate-grab means the
 * row belongs to another release.
 */
export class DuplicateGrabError extends Error {
  constructor(
    message: string,
    readonly download: DuplicateDownload | null,
    readonly downloadId: number | null,
    readonly forced: boolean,
  ) {
    super(message);
  }
}

/** The download row a grab 409 names (`downloadId`), when the body has one. */
export function grabConflictDownloadId(err: unknown): number | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const id = (err.body as { downloadId?: unknown } | null)?.downloadId;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * What to grab: a stored release or a live search result. `force` is "Grab
 * anyway", sent only after the user confirmed a flagged release: the server
 * then lifts the release's rejection and revives its own failed download.
 */
export type GrabVars = { source: ReleaseSource; force?: boolean };

/** Grab a stored release by id, or a live search result by its indexer item. */
export function useGrabSeriesRelease(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  // Turn a `duplicate-grab` 409 into a DuplicateGrabError carrying the
  // download that holds the torrent, so the sheet can word it and act on it.
  const explain =
    (forced: boolean) =>
    async (err: unknown): Promise<never> => {
      if (
        !(err instanceof ApiError) ||
        err.status !== 409 ||
        (err.body as { code?: unknown } | null)?.code !== 'duplicate-grab'
      ) {
        throw err;
      }
      const id = grabConflictDownloadId(err);
      let download: DuplicateDownload | null = null;
      if (id !== null) {
        try {
          const raw = (await client().get(`/api/downloads?seriesId=${seriesId}`)) as {
            downloads?: unknown;
          } | null;
          const rows = Array.isArray(raw?.downloads) ? (raw.downloads as unknown[]) : [];
          for (const row of rows) {
            const parsed = DuplicateDownload.safeParse(row);
            if (parsed.success && parsed.data.id === id) download = parsed.data;
          }
        } catch {
          // Best effort: without the row the sheet still explains the conflict.
        }
      }
      const text = (err.body as { error?: unknown } | null)?.error;
      throw new DuplicateGrabError(typeof text === 'string' ? text : '', download, id, forced);
    };
  return useMutation({
    mutationFn: async ({ source: src, force = false }: GrabVars) => {
      const forceSpread = force ? { force: true } : {};
      if (src.kind === 'cached') {
        return client()
          .post(`/api/releases/${src.releaseId}/grab`, forceSpread)
          .catch(explain(force));
      }
      const r = src.result;
      return client()
        .post('/api/search/interactive/grab', {
          seriesId,
          item: {
            guid: r.item.guid,
            title: r.item.title,
            link: r.item.link,
            seeders: r.item.seeders,
            leechers: r.item.leechers,
            sizeBytes: r.item.sizeBytes,
            publishedAt: r.item.publishedAt,
            indexerId: r.item.indexerId,
          },
          parsed: r.parsed,
          score: r.matchResult.matches ? r.matchResult.score : null,
          ...forceSpread,
        })
        .catch(explain(force));
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['downloads'] });
      void qc.invalidateQueries({ queryKey: ['series-releases', seriesId] });
      void qc.invalidateQueries({ queryKey: ['series', seriesId] });
    },
  });
}

export type SuwayomiAction = 'confirm' | 'confirm-switch' | 'reject' | 'unlink';

export function useSuwayomiAction(seriesId: number) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: SuwayomiAction) => {
      const c = client();
      switch (action) {
        case 'confirm':
          return c.post(`/api/suwayomi/links/${seriesId}/confirm`, {});
        case 'confirm-switch':
          return c.post(`/api/suwayomi/links/${seriesId}/confirm`, { switchToChapters: true });
        case 'reject':
          return c.post(`/api/suwayomi/links/${seriesId}/reject`, {});
        case 'unlink':
          return c.delete(`/api/series/${seriesId}/suwayomi/link`);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['series-suwayomi', seriesId] });
      invalidateSeries(qc, seriesId);
    },
  });
}
