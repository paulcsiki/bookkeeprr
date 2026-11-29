// Mock Suwayomi-Server for the Discover e2e.
//
// Surface:
//   POST /api/graphql                  -> answers by GraphQL operation name
//                                         (the names in src/server/integrations/
//                                         suwayomi/operations.ts) from the recorded
//                                         fixtures in /app/fixtures, with the
//                                         manga / source rows swapped for the
//                                         ones below. Unknown operations get a
//                                         GraphQL error.
//   GET  /api/v1/manga/:id/thumbnail   -> a small PNG
//   GET  /healthz                      -> 200 OK for the compose healthcheck
//
// No auth: the server reports authMode NONE.

import http from 'node:http';
import fs from 'node:fs';

const PORT = Number(process.env.PORT ?? 4567);
const FIXTURES = process.env.FIXTURES_DIR ?? '/app/fixtures';

const fixture = (name) => JSON.parse(fs.readFileSync(`${FIXTURES}/${name}.json`, 'utf8'));

// One installed source (the built-in Local source, id 0, is hidden by the app).
const SOURCE = { id: '1001', name: 'Mock Source', displayName: 'Mock Source', lang: 'en' };
const MANGAS = [
  { id: 7, title: 'Mock Quest Saga', author: 'Mock Author' },
  { id: 8, title: 'Another Tale', author: 'Other Author' },
];
const CHAPTERS_PER_MANGA = 12;

const mangaRow = (m) => ({
  id: m.id,
  sourceId: SOURCE.id,
  title: m.title,
  url: `/manga/${m.id}`,
  realUrl: null,
  thumbnailUrl: `/api/v1/manga/${m.id}/thumbnail`,
  author: m.author,
  artist: null,
  description: `${m.title} is a mock series.`,
  genre: ['Action'],
  status: 'ONGOING',
});

const sources = () => {
  const base = fixture('Q_SOURCES');
  base.data.sources.nodes.push({
    ...SOURCE,
    contentWarning: 'SAFE',
    iconUrl: '',
    supportsLatest: true,
  });
  base.data.sources.totalCount = base.data.sources.nodes.length;
  return base;
};

const sourceManga = (v) => {
  const base = fixture('M_FETCH_SOURCE_MANGA');
  let rows = MANGAS;
  if (v.type === 'SEARCH') {
    const q = String(v.query ?? '').toLowerCase();
    rows = MANGAS.filter((m) => m.title.toLowerCase().includes(q));
  } else if (v.type === 'LATEST') {
    rows = [...MANGAS].reverse();
  }
  base.data.fetchSourceManga.hasNextPage = false;
  base.data.fetchSourceManga.mangas = rows.map(mangaRow);
  return base;
};

const detail = (v) => {
  const base = fixture('M_FETCH_MANGA_DETAIL');
  const m = MANGAS.find((x) => x.id === Number(v.mangaId));
  const out = base.data.fetchMangaAndChapters;
  if (!m) {
    out.manga = null;
    out.chapters = [];
    return base;
  }
  const { sourceId: _s, ...row } = mangaRow(m);
  out.manga = { ...row, source: { id: SOURCE.id, displayName: SOURCE.displayName } };
  out.chapters = Array.from({ length: CHAPTERS_PER_MANGA }, (_, i) => ({ id: m.id * 100 + i + 1 }));
  return base;
};

const chapters = (v) => {
  const base = fixture('M_FETCH_CHAPTERS');
  const mangaId = Number(v.mangaId);
  base.data.fetchMangaAndChapters.chapters = Array.from({ length: CHAPTERS_PER_MANGA }, (_, i) => ({
    id: mangaId * 100 + i + 1,
    mangaId,
    name: `Ch. ${i + 1}`,
    chapterNumber: i + 1,
    scanlator: null,
    uploadDate: String(1794527910000 + i * 86_400_000),
    sourceOrder: i + 1,
    isDownloaded: false,
    pageCount: -1,
    url: `/chapter/${i + 1}`,
    realUrl: null,
  }));
  return base;
};

const HANDLERS = {
  AboutServer: () => fixture('Q_ABOUT_SERVER'),
  ServerSettings: () => fixture('Q_SERVER_SETTINGS'),
  Sources: sources,
  FetchSourceManga: sourceManga,
  FetchMangaDetail: detail,
  FetchChapters: chapters,
  DownloadQueue: () => fixture('Q_DOWNLOAD_QUEUE.empty'),
};

// 1x1 transparent PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (req.method === 'GET' && /^\/api\/v1\/manga\/\d+\/thumbnail$/.test(url.pathname)) {
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG.length });
    res.end(PNG);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/graphql') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try {
        const { query = '', variables = {} } = JSON.parse(raw || '{}');
        const op = /(?:query|mutation) (\w+)/.exec(query)?.[1] ?? '';
        const handler = HANDLERS[op];
        if (!handler) {
          json(res, 200, { errors: [{ message: `mock-suwayomi: unknown operation "${op}"` }] });
          return;
        }
        json(res, 200, handler(variables));
      } catch (err) {
        json(res, 200, { errors: [{ message: `mock-suwayomi: ${String(err)}` }] });
      }
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

server.listen(PORT, () => process.stdout.write(`mock-suwayomi listening on ${PORT}\n`));

// Node as PID 1 ignores SIGTERM unless it is handled, so `compose down` would
// wait out the 10s grace period and SIGKILL this container. Exit at once.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
