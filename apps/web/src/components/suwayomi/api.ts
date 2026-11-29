import { apiFetch } from '@/lib/api-fetch';
import type { ContentType } from '@bookkeeprr/types';
import type { DiscoverResult } from '@/app/api/discover/search/route';

export type SuwayomiLinkStatus = 'proposed' | 'confirmed' | 'rejected' | 'broken';

export type SuwayomiAuthMode = 'none' | 'basic' | 'ui_login';

export type SuwayomiPreferredSource = { id: string; name: string };

export type SuwayomiSettings = {
  enabled: boolean;
  baseUrl: string;
  authMode: SuwayomiAuthMode;
  username: string;
  /** "****" when a password is stored, "" otherwise. */
  password: string;
  preferredSources: SuwayomiPreferredSource[];
  maxEnqueuePerSeriesPerCycle: number;
  maxConcurrentDownloads: number;
};

export type SuwayomiSource = {
  id: string;
  displayName: string;
  lang: string;
  isNsfw: boolean;
};

export type SuwayomiLink = {
  id: number;
  seriesId: number;
  sourceId: string;
  sourceName: string;
  mangaId: number;
  mangaTitle: string;
  mangaUrl: string;
  thumbnailUrl: string | null;
  chapterCount: number | null;
  status: SuwayomiLinkStatus;
  score: number | null;
  brokenReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  lastCheckedAt: string | null;
};

export type SuwayomiLinkListItem = SuwayomiLink & {
  series: {
    id: number;
    title: string;
    contentType: ContentType;
    granularity: 'volume' | 'chapter';
    coverUrl: string | null;
  };
  needsGranularityChoice: boolean;
  /** Why the score is what it is (proposed) or why the link broke (broken); null otherwise. */
  matchReason: string | null;
};

export type SuwayomiUnlinkedSeries = {
  id: number;
  title: string;
  contentType: ContentType;
  granularity: 'volume' | 'chapter';
  coverUrl: string | null;
  rejected: boolean;
};

export type SuwayomiLinkResponse = {
  link: SuwayomiLink;
  needsGranularityChoice: boolean;
  /** Confirm and manual link: the queued Suwayomi indexer poll (null when not configured). */
  pollJobId?: number | null;
};
export type SeriesSuwayomiLinkResponse = {
  link: SuwayomiLink | null;
  needsGranularityChoice: boolean;
};

export type SuwayomiSearchResult = {
  mangaId: number;
  title: string;
  url: string;
  thumbnailUrl: string | null;
};

export type GranularityFields = {
  switchToChapters?: boolean;
  ownedThroughChapter?: number;
};

export type ConfirmLinkBody = GranularityFields & { mangaId?: number };

export type ManualLinkBody = GranularityFields & {
  sourceId: string;
  sourceName: string;
  mangaId: number;
  mangaTitle: string;
  mangaUrl: string;
  thumbnailUrl?: string | null;
  chapterCount?: number | null;
};

export const SUWAYOMI_KEYS = {
  settings: ['suwayomi-settings'],
  sources: ['suwayomi-sources'],
  /** Prefix matching every `links(status)` key. */
  linksPrefix: ['suwayomi-links'],
  /** Count of proposed + broken links (a number, not a list); under linksPrefix so invalidations hit it. */
  pendingCount: ['suwayomi-links', 'pending-count'],
  links: (status?: string) => ['suwayomi-links', status ?? 'all'],
  /** Manga/comic series without a link; under linksPrefix so link mutations refresh it. */
  unlinked: ['suwayomi-links', 'unlinked'],
  /** Prefix matching every `seriesLink(id)` key. */
  seriesLinkPrefix: ['suwayomi-series-link'],
  seriesLink: (id: number) => ['suwayomi-series-link', id],
  manga: (mangaId: number) => ['suwayomi-manga', mangaId],
  match: (contentType: 'manga' | 'comic', q: string, sourceId: string, mangaId: number) => [
    'suwayomi-match',
    contentType,
    q,
    sourceId,
    mangaId,
  ],
} as const;

/** The Releases tab's query key for a series; invalidated whenever a link or granularity change alters which releases are grabbable. */
export const seriesReleasesKey = (id: number): readonly unknown[] => ['series-releases', id];

/** Thrown by every helper below on a non-2xx response. */
export class SuwayomiApiError extends Error {
  status: number;
  /** Machine string from the body (`code`, or `error` on the 409 conflict bodies). */
  code?: string;
  ownedVolumeFiles?: number;

  constructor(message: string, init: { status: number; code?: string; ownedVolumeFiles?: number }) {
    super(message);
    this.name = 'SuwayomiApiError';
    this.status = init.status;
    this.code = init.code;
    this.ownedVolumeFiles = init.ownedVolumeFiles;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await apiFetch(url, init);
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as {
      message?: string;
      error?: string;
      code?: string;
      ownedVolumeFiles?: number;
    } | null;
    throw new SuwayomiApiError(
      body?.message ?? body?.error ?? `Request failed (HTTP ${r.status})`,
      {
        status: r.status,
        code: body?.code ?? body?.error,
        ownedVolumeFiles: body?.ownedVolumeFiles,
      },
    );
  }
  return (await r.json()) as T;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export function getSuwayomiSettings(): Promise<SuwayomiSettings> {
  return request('/api/settings/suwayomi');
}

export async function getSuwayomiSources(): Promise<SuwayomiSource[]> {
  const body = await request<{ sources: SuwayomiSource[] }>('/api/settings/suwayomi/sources');
  return body.sources;
}

export async function listLinks(status?: SuwayomiLinkStatus): Promise<SuwayomiLinkListItem[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const body = await request<{ links: SuwayomiLinkListItem[] }>(`/api/suwayomi/links${qs}`);
  return body.links;
}

/** Proposed + broken links: the "to review" count (cached under SUWAYOMI_KEYS.pendingCount). */
export async function fetchPendingLinkCount(): Promise<number> {
  const [proposed, broken] = await Promise.all([listLinks('proposed'), listLinks('broken')]);
  return proposed.length + broken.length;
}

export async function listUnlinked(): Promise<SuwayomiUnlinkedSeries[]> {
  const body = await request<{ series: SuwayomiUnlinkedSeries[] }>('/api/suwayomi/unlinked');
  return body.series;
}

export function getSeriesLink(seriesId: number): Promise<SeriesSuwayomiLinkResponse> {
  return request(`/api/series/${seriesId}/suwayomi/link`);
}

export async function searchSuwayomi(
  seriesId: number,
  sourceId: string,
  q: string,
): Promise<SuwayomiSearchResult[]> {
  const body = await request<{ results: SuwayomiSearchResult[] }>(
    `/api/series/${seriesId}/suwayomi/search?sourceId=${encodeURIComponent(sourceId)}&q=${encodeURIComponent(q)}`,
  );
  return body.results;
}

export function confirmLink(
  seriesId: number,
  body: ConfirmLinkBody,
): Promise<SuwayomiLinkResponse> {
  return request(`/api/suwayomi/links/${seriesId}/confirm`, jsonInit('POST', body));
}

export function rejectLink(seriesId: number): Promise<SuwayomiLinkResponse> {
  return request(`/api/suwayomi/links/${seriesId}/reject`, jsonInit('POST'));
}

export function proposeLink(seriesId: number): Promise<{ enqueued: true; jobId: number }> {
  return request(`/api/suwayomi/links/${seriesId}/propose`, jsonInit('POST'));
}

function parseResultError(resultJson: string | null | undefined): string | undefined {
  if (!resultJson) return undefined;
  try {
    const r = JSON.parse(resultJson) as { error?: unknown } | null;
    return typeof r?.error === 'string' && r.error !== '' ? r.error : undefined;
  } catch {
    return undefined;
  }
}

export type JobOutcome = 'completed' | 'failed' | 'timeout';

/**
 * Poll GET /api/jobs/[id] until the job reaches a terminal state or the timeout
 * passes. A transient poll error is retried until the timeout.
 */
export async function waitForJob(
  jobId: number,
  { intervalMs = 2000, timeoutMs = 120_000 }: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<{ outcome: JobOutcome; error?: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    try {
      const job = await request<{
        status: string;
        error?: string | null;
        resultJson?: string | null;
      }>(`/api/jobs/${jobId}`);
      if (job.status === 'completed') {
        // The propose handler reports an early stop (bad credentials, unreachable
        // server, not configured) in its result, not as a failed job.
        const resultError = parseResultError(job.resultJson);
        return resultError ? { outcome: 'failed', error: resultError } : { outcome: 'completed' };
      }
      if (job.status === 'failed' || job.status === 'interrupted' || job.status === 'cancelled') {
        return { outcome: 'failed', error: job.error ?? undefined };
      }
    } catch {
      // keep polling until the deadline
    }
  }
  return { outcome: 'timeout' };
}

export function setManualLink(
  seriesId: number,
  body: ManualLinkBody,
): Promise<SuwayomiLinkResponse> {
  return request(`/api/series/${seriesId}/suwayomi/link`, jsonInit('PUT', body));
}

export function unlinkSeries(seriesId: number): Promise<{ ok: true; deleted: boolean }> {
  return request(`/api/series/${seriesId}/suwayomi/link`, jsonInit('DELETE'));
}

/** Same-origin proxy URL for a Suwayomi thumbnail, or null when there is none. */
export function suwayomiThumbSrc(thumbnailUrl: string | null): string | null {
  if (!thumbnailUrl) return null;
  return `/api/suwayomi/thumbnail?u=${encodeURIComponent(thumbnailUrl)}`;
}

export type SuwayomiTestBody = {
  baseUrl?: string;
  authMode?: SuwayomiAuthMode;
  username?: string;
  password?: string;
};

export type SuwayomiTestResult = {
  ok: true;
  version: string;
  sourceCount: number;
  downloadAsCbz: boolean;
  warning?: 'enable-download-as-cbz';
};

/** PUT the full settings body. A blank (or "****") password keeps the stored one. */
export function saveSuwayomiSettings(
  body: SuwayomiSettings,
): Promise<{ ok: true; proposeJobId?: number | null }> {
  return request('/api/settings/suwayomi', jsonInit('PUT', body));
}

/** Test a connection with (possibly unsaved) values; omitted fields fall back to the stored ones. */
export function testSuwayomiConnection(body: SuwayomiTestBody): Promise<SuwayomiTestResult> {
  return request('/api/settings/suwayomi/test', jsonInit('POST', body));
}

/** GET /api/suwayomi/manga/{id}: one Suwayomi manga with its source and chapter count. */
export type SuwayomiMangaDetail = {
  mangaId: number;
  title: string;
  url: string;
  realUrl: string | null;
  thumbnailUrl: string | null;
  author: string | null;
  artist: string | null;
  description: string | null;
  genres: string[];
  status: string | null;
  sourceId: string;
  sourceName: string;
  chapterCount: number;
};

export function getSuwayomiManga(mangaId: number): Promise<SuwayomiMangaDetail> {
  return request(`/api/suwayomi/manga/${mangaId}`);
}

export type SuwayomiLibraryMatch = { seriesId: number; title: string; kind: 'id' | 'title' };

export type SuwayomiMatchResponse = {
  candidates: { result: DiscoverResult; library: SuwayomiLibraryMatch | null }[];
  linkedSeries: { seriesId: number; title: string } | null;
};

/** Metadata candidates for adding a Suwayomi manga, plus the series it is already linked to. */
export function getSuwayomiMatch(params: {
  contentType: 'manga' | 'comic';
  q: string;
  sourceId: string;
  mangaId: number;
}): Promise<SuwayomiMatchResponse> {
  const qs = new URLSearchParams({
    contentType: params.contentType,
    q: params.q,
    sourceId: params.sourceId,
    mangaId: String(params.mangaId),
  });
  return request(`/api/suwayomi/match?${qs.toString()}`);
}
