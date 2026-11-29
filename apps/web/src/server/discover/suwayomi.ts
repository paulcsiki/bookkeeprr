import {
  fetchSourceManga,
  type SuwayomiConnection,
  type SuwayomiSourceManga,
} from '@/server/integrations/suwayomi';
import type { DiscoverResult } from '@/server/discover/search';
import { enrichWithInLib, type BrowseResultItem, type BrowseRow } from '@/server/discover/browse';

export const SUWAYOMI_SOURCE_TIMEOUT_MS = 20_000;
const MAX_CONCURRENT_SOURCES = 3;

type SourceRef = { id: string; displayName: string; lang: string };

export function toDiscoverResult(m: SuwayomiSourceManga, source: SourceRef): DiscoverResult {
  return {
    contentType: 'manga',
    sourceId: `suwayomi:${source.id}:${m.mangaId}`,
    title: m.title,
    author: m.author,
    description: m.description,
    coverUrl: m.thumbnailUrl,
    source: 'suwayomi',
    detail: `${source.displayName} · ${source.lang.toUpperCase()}`,
    inLib: false,
    inLibSeriesId: null,
    suwayomi: {
      sourceId: source.id,
      sourceName: source.displayName,
      lang: source.lang,
      mangaId: m.mangaId,
      url: m.url,
      realUrl: m.realUrl,
      genres: m.genres,
      status: m.status,
    },
  };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export async function searchSuwayomi(args: {
  conn: SuwayomiConnection;
  q: string;
  page: number;
  sourceId?: string;
  preferred: { id: string; name: string }[];
  sources: SourceRef[];
}): Promise<{ results: DiscoverResult[]; hasNextPage?: boolean; errors: Record<string, string> }> {
  const { conn, q, page, sourceId, preferred, sources } = args;
  const byId = new Map(sources.map((s) => [s.id, s]));

  if (sourceId !== undefined) {
    const source = byId.get(sourceId);
    if (!source) return { results: [], hasNextPage: false, errors: {} };
    try {
      const r = await withTimeout(
        fetchSourceManga(conn, sourceId, 'SEARCH', page, q),
        SUWAYOMI_SOURCE_TIMEOUT_MS,
      );
      return {
        results: r.mangas.map((m) => toDiscoverResult(m, source)),
        hasNextPage: r.hasNextPage,
        errors: {},
      };
    } catch (err) {
      return {
        results: [],
        hasNextPage: false,
        errors: { [`suwayomi:${sourceId}`]: (err as Error).message },
      };
    }
  }

  // Preferred sources that are no longer installed are skipped.
  const targets = preferred.map((p) => byId.get(p.id)).filter((s): s is SourceRef => !!s);
  const perSource: DiscoverResult[][] = targets.map(() => []);
  const errors: Record<string, string> = {};
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < targets.length) {
      const i = next++;
      const source = targets[i]!;
      try {
        const r = await withTimeout(
          fetchSourceManga(conn, source.id, 'SEARCH', 1, q),
          SUWAYOMI_SOURCE_TIMEOUT_MS,
        );
        perSource[i] = r.mangas.map((m) => toDiscoverResult(m, source));
      } catch (err) {
        errors[`suwayomi:${source.id}`] = (err as Error).message;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENT_SOURCES, targets.length) }, worker),
  );
  return { results: perSource.flat(), errors };
}

const BROWSE_ROW_CAP = 12;

/**
 * Popular row (always) and Latest row (only when the source supports it) for
 * one Suwayomi source. A failed row is dropped; throws when every row fails.
 */
export async function browseSuwayomiRows(
  conn: SuwayomiConnection,
  source: SourceRef & { supportsLatest: boolean },
): Promise<BrowseRow[]> {
  const meta = `${source.displayName} · ${source.lang.toUpperCase()}`;
  const defs: { id: BrowseRow['id']; label: string; type: 'POPULAR' | 'LATEST' }[] = [
    { id: 'suwayomi-popular', label: 'Popular', type: 'POPULAR' },
  ];
  if (source.supportsLatest) defs.push({ id: 'suwayomi-latest', label: 'Latest', type: 'LATEST' });
  const failures: unknown[] = [];
  const rows = await Promise.all(
    defs.map(async (d): Promise<BrowseRow | null> => {
      try {
        const r = await withTimeout(
          fetchSourceManga(conn, source.id, d.type, 1),
          SUWAYOMI_SOURCE_TIMEOUT_MS,
        );
        const items = await enrichWithInLib(
          r.mangas.slice(0, BROWSE_ROW_CAP).map((m) => toDiscoverResult(m, source)),
        );
        return { id: d.id, label: d.label, meta, items };
      } catch (err) {
        failures.push(err);
        return null;
      }
    }),
  );
  // Every row failing means the source is down: surface it rather than an empty list.
  if (failures.length === defs.length) throw failures[0];
  return rows.filter((r): r is BrowseRow => r !== null);
}

/** One "See all" page (throws on failure or timeout) of a source's Popular or Latest listing. */
export async function suwayomiCategoryPage(
  conn: SuwayomiConnection,
  sourceId: string,
  row: 'suwayomi-popular' | 'suwayomi-latest',
  page: number,
  source: SourceRef,
): Promise<{ items: BrowseResultItem[]; hasMore: boolean }> {
  const r = await withTimeout(
    fetchSourceManga(conn, sourceId, row === 'suwayomi-popular' ? 'POPULAR' : 'LATEST', page),
    SUWAYOMI_SOURCE_TIMEOUT_MS,
  );
  const items = await enrichWithInLib(r.mangas.map((m) => toDiscoverResult(m, source)));
  return { items, hasMore: r.hasNextPage };
}
