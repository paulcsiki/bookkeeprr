// Suwayomi Discover fixtures, shaped like the real routes:
// GET /api/discover/sources (suwayomi block), /api/discover/{browse,category,search}
// with provider=suwayomi, GET /api/suwayomi/manga/:id, GET /api/suwayomi/match,
// POST /api/series (suwayomiLink echo) and PUT /api/series/:id/suwayomi/link.
import { http, HttpResponse } from 'msw';

export const SW_SOURCES = [
  {
    id: '2499283573021220255',
    displayName: 'MangaDex',
    lang: 'en',
    isNsfw: false,
    supportsLatest: true,
    preferredRank: 0,
  },
  {
    id: '7',
    displayName: 'Comick',
    lang: 'en',
    isNsfw: false,
    supportsLatest: false,
    preferredRank: null,
  },
  {
    id: '9',
    displayName: 'Hentai Place',
    lang: 'ja',
    isNsfw: true,
    supportsLatest: true,
    preferredRank: null,
  },
];

/** A Discover result as `toDiscoverResult` (server/discover/suwayomi.ts) builds it. */
export function swResult(mangaId: number, title: string, sourceId = SW_SOURCES[0]!.id) {
  const src = SW_SOURCES.find((s) => s.id === sourceId)!;
  return {
    contentType: 'manga',
    sourceId: `suwayomi:${sourceId}:${mangaId}`,
    title,
    author: 'Author A',
    description: 'From the source.',
    coverUrl: `/api/v1/manga/${mangaId}/thumbnail`,
    source: 'suwayomi',
    detail: `${src.displayName} · ${src.lang.toUpperCase()}`,
    inLib: false,
    inLibSeriesId: null,
    suwayomi: {
      sourceId,
      sourceName: src.displayName,
      lang: src.lang,
      mangaId,
      url: `/title/${mangaId}`,
      realUrl: `https://mangadex.org/title/${mangaId}`,
      genres: ['Action'],
      status: 'ONGOING',
    },
  };
}

export const SW_DETAIL = {
  mangaId: 101,
  title: 'Frieren',
  url: '/title/101',
  realUrl: 'https://mangadex.org/title/101',
  thumbnailUrl: '/api/v1/manga/101/thumbnail',
  author: 'Kanehito Yamada',
  artist: 'Tsukasa Abe',
  description: 'An elf mage outlives her party.',
  genres: ['Adventure', 'Fantasy'],
  status: 'ONGOING',
  sourceId: SW_SOURCES[0]!.id,
  sourceName: 'MangaDex',
  chapterCount: 120,
};

/** An AniList metadata candidate (a Discover search result). */
export function candidate(sourceId: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    contentType: 'manga',
    sourceId,
    title,
    year: 2020,
    author: 'Kanehito Yamada',
    coverUrl: 'https://img.anili.st/frieren.jpg',
    source: 'anilist',
    detail: '2020 · RELEASING',
    inLib: false,
    sources: { anilist: Number(sourceId), mangadex: 'b0b721ff-c388-4486-aa0f-c2b0bb321512' },
    status: 'releasing',
    ...extra,
  };
}

export type SwCall = { method: string; path: string; search: string; body?: unknown };

/** Handlers for one Suwayomi Discover test; every request is recorded in `calls`. */
export function suwayomiHandlers(
  calls: SwCall[],
  opts: {
    candidates?: { result: unknown; library: unknown }[];
    linkedSeries?: { seriesId: number; title: string } | null;
    createEcho?: unknown;
    linkStatus?: (n: number) => { status: number; body: unknown };
  } = {},
) {
  const rec = async (request: Request, method: string) => {
    const u = new URL(request.url);
    const body = method === 'GET' ? undefined : await request.json().catch(() => undefined);
    calls.push({ method, path: u.pathname, search: u.search, body });
  };
  let linkCalls = 0;
  return [
    http.get('https://srv/api/suwayomi/manga/:id', async ({ request }) => {
      await rec(request, 'GET');
      return HttpResponse.json(SW_DETAIL);
    }),
    http.get('https://srv/api/suwayomi/match', async ({ request }) => {
      await rec(request, 'GET');
      return HttpResponse.json({
        candidates: opts.candidates ?? [
          { result: candidate('154587', 'Frieren: Beyond Journey’s End'), library: null },
          { result: candidate('999', 'Frieren Side Stories'), library: null },
        ],
        linkedSeries: opts.linkedSeries ?? null,
      });
    }),
    http.post('https://srv/api/series', async ({ request }) => {
      await rec(request, 'POST');
      return HttpResponse.json(
        {
          id: 42,
          contentType: 'manga',
          monitoring: 'all',
          groupPath: '',
          suwayomiLink: opts.createEcho ?? {
            ok: true,
            pollJobId: null,
            needsGranularityChoice: false,
          },
        },
        { status: 201 },
      );
    }),
    http.put('https://srv/api/series/:id/suwayomi/link', async ({ request }) => {
      await rec(request, 'PUT');
      linkCalls += 1;
      const r = opts.linkStatus?.(linkCalls) ?? { status: 200, body: { pollJobId: null } };
      return HttpResponse.json(r.body as object, { status: r.status });
    }),
  ];
}
