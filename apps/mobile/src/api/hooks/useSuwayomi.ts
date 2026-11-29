// Suwayomi connection settings, the source list, and the series links review.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient, type ApiClient } from '@/api/client';
import { SuwayomiSettings } from '@/api/schemas/native-auth';
import { invalidateDiscover } from '@/api/hooks/invalidateDiscover';
import {
  SUWAYOMI_TIMEOUT_MS,
  toDiscoverResultItem,
  type DiscoverResultItem,
} from '@/api/hooks/useDiscoverSearch';
import {
  NeedsGranularityChoice,
  SuwayomiMangaDetail,
  SuwayomiMatchResponse,
  type SuwayomiLibraryMatch,
  SuwayomiLinksResponse,
  SuwayomiSaveResponse,
  SuwayomiSearchResponse,
  SuwayomiSourcesResponse,
  SuwayomiTest,
  SuwayomiUnlinkedResponse,
  type ConfirmLinkBody,
  type ManualLinkBody,
  type SuwayomiLinkStatus,
} from '@/api/schemas/suwayomi';

function useClient(): () => ApiClient {
  const { state, signOut } = useAuth();
  return () => {
    if (state.status !== 'authenticated') throw new Error('unauthenticated');
    return createApiClient(state.creds, { onAuthFail: () => signOut() });
  };
}
const useAuthed = () => useAuth().state.status === 'authenticated';

/** GET /api/settings/suwayomi (the password comes back masked). */
export function useSuwayomiSettings(enabled = true) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['suwayomi-settings'],
    queryFn: async () => SuwayomiSettings.parse(await client().get('/api/settings/suwayomi')),
  });
}

/** PUT /api/settings/suwayomi: a full replace; a blank password keeps the stored one. */
export function useSaveSuwayomiSettings() {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: SuwayomiSettings) =>
      SuwayomiSaveResponse.parse(await client().put('/api/settings/suwayomi', body)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['suwayomi-settings'] });
      void qc.invalidateQueries({ queryKey: ['suwayomi-sources'] });
      void qc.invalidateQueries({ queryKey: ['suwayomi-links'] });
      // Discover's sources block (Suwayomi on or off, preferred ranks) and
      // every Suwayomi shelf or search come from this setting.
      invalidateDiscover(qc);
    },
  });
}

interface TestBody {
  baseUrl?: string;
  authMode?: 'none' | 'basic' | 'ui_login';
  username?: string;
  password?: string;
}

/** Probe a Suwayomi server; a connection failure resolves as `{ ok: false, error }`. */
export function useTestSuwayomi() {
  const client = useClient();
  return useMutation({
    mutationFn: async (body: TestBody): Promise<SuwayomiTest> => {
      try {
        return SuwayomiTest.parse(await client().post('/api/settings/suwayomi/test', body));
      } catch (e) {
        if (e instanceof ApiError) {
          const r = SuwayomiTest.safeParse(e.body);
          if (r.success) return r.data;
        }
        throw e;
      }
    },
  });
}

/** Installed sources of the saved connection (the built-in Local source is not listed). */
export function useSuwayomiSources(enabled: boolean) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['suwayomi-sources'],
    queryFn: async () =>
      SuwayomiSourcesResponse.parse(await client().get('/api/settings/suwayomi/sources')).sources,
  });
}

/** Series links of one status. */
export function useSuwayomiLinks(status: SuwayomiLinkStatus, enabled = true) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['suwayomi-links', status],
    queryFn: async () =>
      SuwayomiLinksResponse.parse(await client().get(`/api/suwayomi/links?status=${status}`)).links,
  });
}

/** Manga and comic series without a link (or with a rejected proposal). */
export function useSuwayomiUnlinked(enabled = true) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled,
    queryKey: ['suwayomi-links', 'unlinked'],
    queryFn: async () =>
      SuwayomiUnlinkedResponse.parse(await client().get('/api/suwayomi/unlinked')).series,
  });
}

/** How many links need a decision (proposed plus broken). */
export function usePendingLinkCount(enabled: boolean): number {
  const proposed = useSuwayomiLinks('proposed', enabled);
  const broken = useSuwayomiLinks('broken', enabled);
  return enabled ? (proposed.data?.length ?? 0) + (broken.data?.length ?? 0) : 0;
}

function refresh(qc: QueryClient, seriesId: number): void {
  void qc.invalidateQueries({ queryKey: ['suwayomi-links'] });
  void qc.invalidateQueries({ queryKey: ['series-suwayomi', seriesId] });
  void qc.invalidateQueries({ queryKey: ['series', seriesId] });
  void qc.invalidateQueries({ queryKey: ['series-releases', seriesId] });
  void qc.invalidateQueries({ queryKey: ['series-chapters', seriesId] });
}

/** The 409 that asks for the volume/chapter choice, or null for any other error. */
export function granularityAsk(e: unknown): { ownedVolumeFiles: number } | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null;
  const r = NeedsGranularityChoice.safeParse(e.body);
  return r.success ? { ownedVolumeFiles: r.data.ownedVolumeFiles } : null;
}

/** A 409 meaning the proposal changed under the user; the list is refreshed instead. */
export function isStaleProposal(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.status !== 409) return false;
  const err = (e.body as { error?: unknown } | null)?.error;
  return err === 'proposal-changed' || err === 'link-not-confirmable';
}

export function useSuwayomiLinkActions() {
  const client = useClient();
  const qc = useQueryClient();
  return {
    confirm: async (seriesId: number, body: ConfirmLinkBody) => {
      try {
        return await client().post(`/api/suwayomi/links/${seriesId}/confirm`, body);
      } finally {
        refresh(qc, seriesId);
      }
    },
    reject: async (seriesId: number) => {
      try {
        return await client().post(`/api/suwayomi/links/${seriesId}/reject`, {});
      } finally {
        refresh(qc, seriesId);
      }
    },
    unlink: async (seriesId: number) => {
      try {
        return await client().delete(`/api/series/${seriesId}/suwayomi/link`);
      } finally {
        refresh(qc, seriesId);
      }
    },
    /** Queue a new match search; resolves with the job to wait for. */
    propose: async (seriesId: number) =>
      (await client().post<{ jobId: number }>(`/api/suwayomi/links/${seriesId}/propose`, {})).jobId,
    /** Wait for a job to end ('completed' | 'failed' | 'timeout'). */
    waitForJob: async (jobId: number, tries = 30, everyMs = 1000) => {
      for (let i = 0; i < tries; i += 1) {
        const j = await client().get<{ status: string; error?: string | null }>(
          `/api/jobs/${jobId}`,
        );
        if (j.status === 'completed') return { outcome: 'completed' as const };
        if (['failed', 'interrupted', 'cancelled'].includes(j.status)) {
          return { outcome: 'failed' as const, error: j.error ?? null };
        }
        await new Promise((r) => setTimeout(r, everyMs));
      }
      return { outcome: 'timeout' as const };
    },
    search: async (seriesId: number, sourceId: string, q: string) =>
      SuwayomiSearchResponse.parse(
        await client().get(
          `/api/series/${seriesId}/suwayomi/search?sourceId=${encodeURIComponent(sourceId)}&q=${encodeURIComponent(q)}`,
        ),
      ).results,
    manualLink: async (seriesId: number, body: ManualLinkBody) => {
      try {
        return await client().put(`/api/series/${seriesId}/suwayomi/link`, body);
      } finally {
        refresh(qc, seriesId);
      }
    },
    refreshAll: () => void qc.invalidateQueries({ queryKey: ['suwayomi-links'] }),
  };
}

/**
 * One Suwayomi manga with its source and chapter count (Discover detail sheet).
 * Slow on first load (the server refreshes the chapter list), cached after.
 */
export function useSuwayomiManga(mangaId: number | null, enabled = true) {
  const client = useClient();
  return useQuery({
    enabled: useAuthed() && enabled && mangaId !== null,
    queryKey: ['suwayomi-manga', mangaId],
    queryFn: async () =>
      SuwayomiMangaDetail.parse(
        await client().get(`/api/suwayomi/manga/${mangaId}`, { timeoutMs: SUWAYOMI_TIMEOUT_MS }),
      ),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export type SuwayomiCandidate = {
  result: DiscoverResultItem;
  library: SuwayomiLibraryMatch | null;
};

/**
 * Metadata candidates for a Suwayomi manga being added (AniList / MAL /
 * MangaDex for manga, ComicVine for comics), each with the library series it
 * already is, plus the series the manga is already linked to.
 */
export function useSuwayomiMatch(p: {
  contentType: 'manga' | 'comic';
  q: string;
  sourceId: string;
  mangaId: number;
  enabled?: boolean;
}) {
  const { state, signOut } = useAuth();
  const q = p.q.trim();
  return useQuery({
    enabled: state.status === 'authenticated' && (p.enabled ?? true) && q !== '',
    queryKey: ['suwayomi-match', p.contentType, q, p.sourceId, p.mangaId],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const c = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const qs = new URLSearchParams({
        contentType: p.contentType,
        q,
        sourceId: p.sourceId,
        mangaId: String(p.mangaId),
      });
      const raw = SuwayomiMatchResponse.parse(await c.get(`/api/suwayomi/match?${qs.toString()}`));
      return {
        candidates: raw.candidates.map((x): SuwayomiCandidate => ({
          result: toDiscoverResultItem(x.result, state.creds.serverUrl),
          library: x.library,
        })),
        linkedSeries: raw.linkedSeries,
      };
    },
    staleTime: 60_000,
    retry: false,
  });
}
