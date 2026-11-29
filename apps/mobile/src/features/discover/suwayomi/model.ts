// Pure rules of Suwayomi in Discover: the source picker's lists, fact lines,
// the match step's candidates and fallback, the add body's link and the
// create-echo outcome. No React, no I/O.
import type { ContentType } from '@/api/schemas';
import type { DiscoverResultItem, DiscoverResultStatus } from '@/api/hooks/useDiscoverSearch';
import type { SuwayomiDiscoverSource } from '@/api/hooks/useDiscoverSources';
import { SuwayomiCreateLinkResult, type ManualLinkBody } from '@/api/schemas/suwayomi';
import { buildAddBody, type AddBodyInput, type AddOptions } from '@/api/add-body';
import type { SuwayomiMatchParams } from '@/navigation/types';

/** Suwayomi serves manga and comics only. */
export function servesSuwayomi(type: ContentType): type is 'manga' | 'comic' {
  return type === 'manga' || type === 'comic';
}

/** Suwayomi's manga status, as a label. */
export const SUWAYOMI_STATUS_LABEL: Record<string, string> = {
  ONGOING: 'Ongoing',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  ON_HIATUS: 'On hiatus',
  PUBLISHING_FINISHED: 'Finished',
  LICENSED: 'Licensed',
};

export function suwayomiStatusLabel(status: string | null | undefined): string | null {
  if (!status || status === 'UNKNOWN') return null;
  return SUWAYOMI_STATUS_LABEL[status] ?? null;
}

/** "MangaDex · EN", plus " · 120 chapters" once the count is known (web detail line too). */
export function suwayomiFacts(
  sourceName: string,
  lang: string,
  chapterCount?: number | null | undefined,
): string {
  const parts = [sourceName, lang.toUpperCase()];
  if (chapterCount != null)
    parts.push(`${chapterCount} ${chapterCount === 1 ? 'chapter' : 'chapters'}`);
  return parts.join(' · ');
}

/** Distinct source languages, sorted (the picker's language chips). */
export function sourceLangs(sources: readonly SuwayomiDiscoverSource[]): string[] {
  return [...new Set(sources.map((s) => s.lang))].sort((a, b) => a.localeCompare(b));
}

/**
 * The picker's two lists after the text and language filters: preferred
 * sources in their saved order, then the others by name.
 */
export function sourceSections(
  sources: readonly SuwayomiDiscoverSource[],
  text: string,
  lang: string | null,
): { preferred: SuwayomiDiscoverSource[]; other: SuwayomiDiscoverSource[] } {
  const needle = text.trim().toLowerCase();
  const shown = sources.filter(
    (s) =>
      (lang === null || s.lang === lang) &&
      (needle === '' || s.displayName.toLowerCase().includes(needle)),
  );
  return {
    preferred: shown
      .filter((s) => s.preferredRank !== null)
      .sort((a, b) => (a.preferredRank ?? 0) - (b.preferredRank ?? 0)),
    other: shown
      .filter((s) => s.preferredRank === null)
      .sort((a, b) => a.displayName.localeCompare(b.displayName)),
  };
}

/** No source is preferred: "All preferred sources" has nothing to search. */
export function noPreferredSources(sources: readonly SuwayomiDiscoverSource[]): boolean {
  return !sources.some((s) => s.preferredRank !== null);
}

/** Display line of the chosen source, or the preferred-sources scope. */
export function sourceLabel(
  sources: readonly SuwayomiDiscoverSource[] | undefined,
  sourceId: string | null,
): string {
  if (sourceId === null) return 'All preferred sources';
  const s = sources?.find((x) => x.id === sourceId);
  return s ? `${s.displayName} · ${s.lang.toUpperCase()}` : 'Pick a source';
}

/** The saved source, when it is still installed (a removed one reads as none). */
export function liveSource(
  sources: readonly SuwayomiDiscoverSource[] | undefined,
  sourceId: string | null | undefined,
): string | null {
  if (!sourceId) return null;
  if (!sources) return sourceId;
  return sources.some((s) => s.id === sourceId) ? sourceId : null;
}

/** Compact provider ids of a match candidate: `2019 · anilist:123 · mdex:1a2b3c…`. */
export function candidateFacts(r: Pick<DiscoverResultItem, 'year' | 'sources'>): string {
  const s = r.sources;
  const parts: string[] = [];
  if (r.year != null) parts.push(String(r.year));
  if (s?.anilist != null) parts.push(`anilist:${s.anilist}`);
  if (s?.mal != null) parts.push(`mal:${s.mal}`);
  if (s?.mangadex != null)
    parts.push(`mdex:${s.mangadex.length > 10 ? `${s.mangadex.slice(0, 6)}…` : s.mangadex}`);
  if (s?.comicvine != null) parts.push(`comicvine:${s.comicvine}`);
  return parts.join(' · ');
}

/** Suwayomi status -> the series status a no-match add starts with (web FALLBACK_STATUS). */
export const FALLBACK_STATUS: Record<string, DiscoverResultStatus> = {
  COMPLETED: 'finished',
  PUBLISHING_FINISHED: 'finished',
  CANCELLED: 'cancelled',
  ON_HIATUS: 'hiatus',
};

export function fallbackStatus(status: string | null | undefined): DiscoverResultStatus {
  return (status && FALLBACK_STATUS[status]) || 'releasing';
}

/** Match-step params for a Suwayomi result (detail sheet facts when loaded). */
export function matchParams(
  result: DiscoverResultItem,
  type: ContentType,
  detail?: {
    chapterCount?: number | null | undefined;
    description?: string | null | undefined;
    author?: string | null | undefined;
    status?: string | null | undefined;
    genres?: string[] | undefined;
  } | null,
): SuwayomiMatchParams | null {
  const s = result.suwayomi;
  if (!s) return null;
  return {
    contentType: type === 'comic' ? 'comic' : 'manga',
    sourceId: s.sourceId,
    sourceName: s.sourceName,
    lang: s.lang,
    mangaId: s.mangaId,
    title: result.title,
    url: s.url,
    thumbnailUrl: s.thumbnailUrl,
    chapterCount: detail?.chapterCount ?? null,
    author: detail?.author ?? result.author ?? null,
    description: detail?.description ?? result.description ?? null,
    status: detail?.status ?? s.status,
    genres: detail?.genres ?? s.genres,
  };
}

/** The `suwayomiLink` a create (or the link PUT) carries. */
export function linkBody(p: SuwayomiMatchParams): ManualLinkBody {
  return {
    sourceId: p.sourceId,
    sourceName: p.sourceName,
    mangaId: p.mangaId,
    mangaTitle: p.title,
    mangaUrl: p.url,
    thumbnailUrl: p.thumbnailUrl ?? null,
    ...(p.chapterCount != null ? { chapterCount: p.chapterCount } : {}),
  };
}

/**
 * The manga add target built from the source's own details (no provider ids):
 * the source title and author, the proxied cover, the status mapped like web.
 */
export function fallbackInput(p: SuwayomiMatchParams): AddBodyInput {
  return {
    contentType: 'manga',
    sourceId: `suwayomi:${p.sourceId}:${p.mangaId}`,
    title: p.title,
    author: p.author ?? null,
    coverUrl: p.thumbnailUrl
      ? `/api/suwayomi/thumbnail?u=${encodeURIComponent(p.thumbnailUrl)}`
      : null,
    status: fallbackStatus(p.status),
    description: p.description ?? null,
  };
}

/**
 * `POST /api/series` body for a Suwayomi add: the regular manga or comic body
 * plus `suwayomiLink`. A source-details manga (no provider ids) also carries
 * the source's synopsis, as web does.
 */
export function buildSuwayomiAddBody(
  item: AddBodyInput,
  link: ManualLinkBody,
  qualityProfileId: number,
  groupId: number | null = null,
  options: AddOptions = {},
): Record<string, unknown> {
  const body = buildAddBody(item, qualityProfileId, groupId, options);
  const noIds =
    item.contentType === 'manga' &&
    body.anilistId === undefined &&
    body.malId === undefined &&
    body.mangadexId === undefined;
  return {
    ...body,
    ...(noIds && item.description ? { description: item.description } : {}),
    suwayomiLink: link,
  };
}

export type CreateLinkOutcome =
  | { kind: 'linked'; pollJobId: number | null }
  | { kind: 'granularity'; ownedVolumeFiles: number }
  | { kind: 'refused'; error: string };

/**
 * What a create's `suwayomiLink` echo means: linked (maybe with a poll job),
 * the volume/chapter question, or a refusal (the series exists either way).
 * A reply with no echo is a refusal too (the link was not confirmed).
 */
export function createLinkOutcome(res: unknown): CreateLinkOutcome {
  const raw =
    res && typeof res === 'object' ? (res as { suwayomiLink?: unknown }).suwayomiLink : undefined;
  const r = SuwayomiCreateLinkResult.safeParse(raw);
  if (!r.success) return { kind: 'refused', error: 'no link result returned' };
  if (r.data.ok) return { kind: 'linked', pollJobId: r.data.pollJobId };
  if (r.data.error === 'needs-granularity-choice') {
    return { kind: 'granularity', ownedVolumeFiles: r.data.ownedVolumeFiles ?? 0 };
  }
  return { kind: 'refused', error: r.data.error };
}
