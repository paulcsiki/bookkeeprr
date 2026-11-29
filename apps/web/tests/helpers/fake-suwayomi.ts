import { __setSuwayomiFetcherForTests } from '@/server/integrations/suwayomi';

export type FakeManga = { id: number; title: string };

export type FakeSuwayomi = {
  /** `source -> query -> mangas` search results (missing = no results). */
  search: Record<string, Record<string, FakeManga[]>>;
  /** `mangaId -> distinct chapter count` returned by FetchChapters. */
  chapters: Record<number, number>;
  /** Sources whose search returns a GraphQL error. */
  graphqlErrorSources?: Set<string>;
  /** Installed sources returned by the Sources query. */
  sources?: { id: string; displayName: string; lang: string }[];
  /** `hasNextPage` returned by FetchSourceManga (default false). */
  hasNextPage?: boolean;
  /** `mangaId -> detail` returned by FetchMangaDetail (missing = manga not found). */
  details?: Record<
    number,
    { title: string; sourceId: string; sourceName: string; chapters: number }
  >;
  /** Make every request fail at the network level. */
  unreachable?: boolean;
};

export type FakeCall = { op: string; variables: Record<string, unknown> };

const op = (q: string): string => /(?:query|mutation) (\w+)/.exec(q)?.[1] ?? '';

function reply(body: unknown): {
  ok: true;
  status: number;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
} {
  const text = JSON.stringify(body);
  const bytes = new TextEncoder().encode(text);
  return {
    ok: true,
    status: 200,
    text: async () => text,
    arrayBuffer: async () => bytes.buffer as ArrayBuffer,
  };
}

/** Install an in-memory Suwayomi GraphQL server; returns the call log. */
export function installFakeSuwayomi(state: FakeSuwayomi): FakeCall[] {
  const calls: FakeCall[] = [];
  __setSuwayomiFetcherForTests(async (_url, init) => {
    if (state.unreachable) throw new Error('ECONNREFUSED');
    const req = JSON.parse(init?.body ?? '{}') as {
      query: string;
      variables: Record<string, unknown>;
    };
    const name = op(req.query);
    calls.push({ op: name, variables: req.variables });
    if (name === 'FetchSourceManga') {
      const source = String(req.variables.source);
      if (state.graphqlErrorSources?.has(source)) {
        return reply({ errors: [{ message: 'source exploded' }], data: null });
      }
      const mangas = state.search[source]?.[String(req.variables.query)] ?? [];
      return reply({
        data: {
          fetchSourceManga: {
            hasNextPage: state.hasNextPage ?? false,
            mangas: mangas.map((m) => ({
              id: m.id,
              sourceId: source,
              title: m.title,
              url: `/manga/${m.id}`,
              realUrl: null,
              thumbnailUrl: `/api/v1/manga/${m.id}/thumbnail`,
              status: 'ONGOING',
              inLibrary: false,
            })),
          },
        },
      });
    }
    if (name === 'Sources') {
      const nodes = (state.sources ?? []).map((s) => ({
        id: s.id,
        name: s.displayName,
        displayName: s.displayName,
        lang: s.lang,
        contentWarning: 'SAFE',
        iconUrl: '',
        supportsLatest: true,
      }));
      return reply({ data: { sources: { totalCount: nodes.length, nodes } } });
    }
    if (name === 'FetchMangaDetail') {
      const mangaId = Number(req.variables.mangaId);
      const d = state.details?.[mangaId];
      return reply({
        data: {
          fetchMangaAndChapters: {
            manga: d
              ? {
                  id: mangaId,
                  title: d.title,
                  url: `/manga/${mangaId}`,
                  realUrl: null,
                  thumbnailUrl: `/api/v1/manga/${mangaId}/thumbnail`,
                  author: null,
                  artist: null,
                  description: 'A description.',
                  genre: ['Action'],
                  status: 'ONGOING',
                  source: { id: d.sourceId, displayName: d.sourceName },
                }
              : null,
            chapters: Array.from({ length: d?.chapters ?? 0 }, (_, i) => ({ id: i + 1 })),
          },
        },
      });
    }
    if (name === 'FetchChapters') {
      const mangaId = Number(req.variables.mangaId);
      const n = state.chapters[mangaId] ?? 0;
      return reply({
        data: {
          fetchMangaAndChapters: {
            chapters: Array.from({ length: n }, (_, i) => ({
              id: mangaId * 10_000 + i + 1,
              mangaId,
              name: `Ch. ${i + 1}`,
              chapterNumber: i + 1,
              scanlator: null,
              uploadDate: '1794527910000',
              sourceOrder: i + 1,
              isDownloaded: false,
              pageCount: -1,
              url: `/c/${i + 1}`,
              realUrl: null,
            })),
          },
        },
      });
    }
    return reply({ errors: [{ message: `unexpected op ${name}` }], data: null });
  });
  return calls;
}
