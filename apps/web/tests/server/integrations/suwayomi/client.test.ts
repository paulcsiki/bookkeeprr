import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
  clearSuwayomiTokens,
  dequeueChapter,
  fetchBinary,
  fetchChapters,
  fetchSourceManga,
  getMangaDetail,
  getChapterPages,
  getChaptersByIds,
  getDownloadQueue,
  getServerInfo,
  listSources,
  searchSource,
  SuwayomiError,
  type SuwayomiConnection,
} from '@/server/integrations/suwayomi';

const FIX = join(__dirname, '../../../fixtures/suwayomi');
const fx = (n: string): string => readFileSync(join(FIX, `${n}.json`), 'utf8');

type Call = { url: string; headers: Record<string, string>; query: string; variables: unknown };
const calls: Call[] = [];
type Reply = { status?: number; body?: string; bytes?: Uint8Array } | Error;

function install(handler: (q: string, call: Call) => Reply) {
  __setSuwayomiFetcherForTests(async (url, init) => {
    const parsed = init?.body
      ? (JSON.parse(init.body) as { query: string; variables: unknown })
      : { query: '', variables: undefined };
    const call = {
      url,
      headers: init?.headers ?? {},
      query: parsed.query,
      variables: parsed.variables,
    };
    calls.push(call);
    const r = handler(parsed.query, call);
    if (r instanceof Error) throw r;
    const status = r.status ?? 200;
    const bytes = r.bytes ?? new TextEncoder().encode(r.body ?? '');
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => new TextDecoder().decode(bytes),
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    };
  });
}

const none: SuwayomiConnection = {
  baseUrl: 'http://s:4567',
  authMode: 'none',
  username: '',
  password: '',
};
const basic: SuwayomiConnection = { ...none, authMode: 'basic', username: 'u', password: 'p' };
const ui: SuwayomiConnection = { ...none, authMode: 'ui_login', username: 'u', password: 'p' };

const op = (q: string): string => /(?:query|mutation) (\w+)/.exec(q)?.[1] ?? '';
const infoReplies = (q: string) => ({
  body: op(q) === 'AboutServer' ? fx('Q_ABOUT_SERVER') : fx('Q_SERVER_SETTINGS'),
});

beforeEach(() => {
  calls.length = 0;
});
afterEach(() => __resetSuwayomiForTests());

describe('suwayomi client', () => {
  it('getServerInfo reads version + downloadAsCbz', async () => {
    install(infoReplies);
    expect(await getServerInfo(none)).toEqual({ version: 'v2.4.2366', downloadAsCbz: false });
    expect(calls[0]!.url).toBe('http://s:4567/api/graphql');
  });

  it('rejects older versions, tolerates missing v and suffix', async () => {
    const about = (v: string) =>
      JSON.stringify({ data: { aboutServer: { name: 'x', version: v } } });
    const withVersion = (v: string) => (q: string) => ({
      body: op(q) === 'AboutServer' ? about(v) : fx('Q_SERVER_SETTINGS'),
    });
    install(withVersion('v2.4.2300'));
    await expect(getServerInfo(none)).rejects.toMatchObject({ code: 'unsupported-version' });
    install(withVersion('v1.9.9999'));
    await expect(getServerInfo(none)).rejects.toMatchObject({ code: 'unsupported-version' });
    install(withVersion('2.4.2366-r1234'));
    await expect(getServerInfo(none)).resolves.toMatchObject({ version: '2.4.2366-r1234' });
    install(withVersion('v2.5.1'));
    await expect(getServerInfo(none)).resolves.toBeTruthy();
  });

  it('basic auth sends Authorization: Basic', async () => {
    install(infoReplies);
    await getServerInfo(basic);
    expect(calls[0]!.headers.authorization).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
  });

  it('basic auth 401 -> auth error', async () => {
    install(() => ({ status: 401, body: 'Unauthorized' }));
    await expect(getServerInfo(basic)).rejects.toMatchObject({ code: 'auth' });
  });

  it('ui_login logs in once and reuses the token', async () => {
    install((q) => (op(q) === 'Login' ? { body: fx('M_LOGIN') } : infoReplies(q)));
    await getServerInfo(ui);
    await getServerInfo(ui);
    expect(calls.filter((c) => op(c.query) === 'Login')).toHaveLength(1);
    expect(calls[1]!.headers.authorization).toMatch(/^Bearer eyJ/);
  });

  it('ui_login refreshes once on a GraphQL Unauthorized error and retries', async () => {
    let settingsCalls = 0;
    install((q) => {
      const o = op(q);
      if (o === 'Login') return { body: fx('M_LOGIN') };
      if (o === 'RefreshToken') return { body: fx('M_REFRESH_TOKEN') };
      if (o === 'AboutServer') return { body: fx('Q_ABOUT_SERVER') };
      return {
        body:
          settingsCalls++ === 0
            ? fx('Q_SERVER_SETTINGS.unauthorized.error')
            : fx('Q_SERVER_SETTINGS'),
      };
    });
    await expect(getServerInfo(ui)).resolves.toMatchObject({ downloadAsCbz: false });
    expect(calls.filter((c) => op(c.query) === 'RefreshToken')).toHaveLength(1);
    expect(calls.filter((c) => op(c.query) === 'Login')).toHaveLength(1);
  });

  it('ui_login retries once on HTTP 401, then gives up with auth', async () => {
    install((q) => {
      const o = op(q);
      if (o === 'Login') return { body: fx('M_LOGIN') };
      if (o === 'RefreshToken') return { body: fx('M_REFRESH_TOKEN') };
      return { status: 401, body: '' };
    });
    await expect(listSources(ui)).rejects.toMatchObject({ code: 'auth' });
    expect(calls.filter((c) => op(c.query) === 'Sources')).toHaveLength(2);
  });

  it('ui_login wrong password -> auth', async () => {
    install(() => ({ body: fx('M_LOGIN.error') }));
    await expect(listSources(ui)).rejects.toMatchObject({ code: 'auth' });
  });

  it('listSources maps contentWarning and keeps the id a string', async () => {
    install(() => ({ body: fx('Q_SOURCES') }));
    expect(await listSources(none)).toEqual([
      {
        id: '0',
        displayName: 'Local source',
        lang: 'localsourcelang',
        isNsfw: false,
        supportsLatest: true,
      },
    ]);
    install(() => ({
      body: JSON.stringify({
        data: {
          sources: { nodes: [{ id: '123', displayName: 'X', lang: 'en', contentWarning: 'NSFW' }] },
        },
      }),
    }));
    expect((await listSources(none))[0]).toMatchObject({ id: '123', isNsfw: true });
  });

  it('listSources exposes supportsLatest', async () => {
    install(() => ({ body: fx('Q_SOURCES') }));
    expect((await listSources(none))[0]!.supportsLatest).toBe(true);
    install(() => ({
      body: JSON.stringify({
        data: { sources: { nodes: [{ id: '5', displayName: 'X', lang: 'en' }] } },
      }),
    }));
    expect((await listSources(none))[0]!.supportsLatest).toBe(false);
  });

  it('fetchSourceManga maps POPULAR results and hasNextPage', async () => {
    const body = JSON.parse(fx('M_FETCH_SOURCE_MANGA')) as {
      data: { fetchSourceManga: { hasNextPage: boolean; mangas: Record<string, unknown>[] } };
    };
    body.data.fetchSourceManga.hasNextPage = true;
    body.data.fetchSourceManga.mangas[0]!.genre = ['Action', 'Drama'];
    install(() => ({ body: JSON.stringify(body) }));
    const r = await fetchSourceManga(none, '0', 'POPULAR', 2);
    expect(calls[0]!.variables).toMatchObject({ type: 'POPULAR', page: 2, query: null });
    expect(r.hasNextPage).toBe(true);
    expect(typeof r.mangas[0]!.mangaId).toBe('number');
    expect(r.mangas[0]!.genres).toEqual(['Action', 'Drama']);
  });

  it('fetchSourceManga tolerates null optional fields', async () => {
    install(() => ({ body: fx('M_FETCH_SOURCE_MANGA.nulls') }));
    const r = await fetchSourceManga(none, '0', 'POPULAR', 1);
    expect(r.mangas[0]).toMatchObject({
      author: null,
      description: null,
      genres: [],
      thumbnailUrl: null,
    });
  });

  it('fetchSourceManga sends a 64-bit source id as the exact string', async () => {
    install(() => ({ body: fx('M_FETCH_SOURCE_MANGA.latest') }));
    await fetchSourceManga(none, '1987105317893699901', 'LATEST', 1);
    expect((calls[0]!.variables as { source: string }).source).toBe('1987105317893699901');
  });

  it('getMangaDetail returns description, genres, source name and chapterCount', async () => {
    const body = JSON.parse(fx('M_FETCH_MANGA_DETAIL')) as {
      data: { fetchMangaAndChapters: { manga: Record<string, unknown>; chapters: unknown[] } };
    };
    const f = body.data.fetchMangaAndChapters;
    f.manga.description = 'A test.';
    f.manga.genre = ['Action'];
    install(() => ({ body: JSON.stringify(body) }));
    const d = await getMangaDetail(none, 1);
    expect(d).toMatchObject({
      mangaId: 1,
      description: 'A test.',
      genres: ['Action'],
      sourceId: '0',
      sourceName: 'Local source',
      chapterCount: f.chapters.length,
    });
  });

  it('getMangaDetail rejects a numeric source id (64-bit ids arrive as strings)', async () => {
    const body = JSON.parse(fx('M_FETCH_MANGA_DETAIL')) as {
      data: { fetchMangaAndChapters: { manga: { source: { id: unknown } } } };
    };
    body.data.fetchMangaAndChapters.manga.source.id = 55;
    install(() => ({ body: JSON.stringify(body) }));
    await expect(getMangaDetail(none, 1)).rejects.toThrow();
  });

  it('getMangaDetail throws not-found when manga is null', async () => {
    install(() => ({
      body: JSON.stringify({ data: { fetchMangaAndChapters: { manga: null, chapters: [] } } }),
    }));
    await expect(getMangaDetail(none, 99)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('searchSource passes variables and maps results', async () => {
    install(() => ({ body: fx('M_FETCH_SOURCE_MANGA') }));
    const r = await searchSource(none, '0', 'Test');
    expect(calls[0]!.variables).toEqual({ source: '0', type: 'SEARCH', query: 'Test', page: 1 });
    expect(r).toEqual([
      {
        mangaId: 1,
        title: 'Test Manga',
        url: 'Test Manga',
        thumbnailUrl: null,
      },
    ]);
  });

  it('fetchChapters maps fixture chapters and sourceOrder', async () => {
    install(() => ({ body: fx('M_FETCH_CHAPTERS') }));
    const r = await fetchChapters(none, 1);
    expect(r[0]).toMatchObject({
      chapterId: 3,
      number: 0.5,
      name: 'Ch. 0.5',
      scanlator: null,
      sourceOrder: 1,
      isDownloaded: false,
    });
    expect(r[0]!.uploadDate).toEqual(new Date(1794528180000));
  });

  it('fetchChapters keeps 10.5 and drops unparseable numbers', async () => {
    const ch = (id: number, n: number) => ({
      id,
      name: `c${id}`,
      chapterNumber: n,
      scanlator: 'grp',
      uploadDate: '0',
      sourceOrder: id,
      isDownloaded: true,
    });
    install(() => ({
      body: JSON.stringify({
        data: { fetchMangaAndChapters: { chapters: [ch(1, 10.5), ch(2, -1)] } },
      }),
    }));
    const r = await fetchChapters(none, 1);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ number: 10.5, scanlator: 'grp', uploadDate: null });
  });

  it('GraphQL errors raise code graphql', async () => {
    install(() => ({ body: JSON.stringify({ errors: [{ message: 'boom' }] }) }));
    await expect(listSources(none)).rejects.toMatchObject({ code: 'graphql' });
  });

  it('connection refused raises unreachable', async () => {
    install(() => new Error('ECONNREFUSED'));
    const err = await listSources(none).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SuwayomiError);
    expect((err as SuwayomiError).code).toBe('unreachable');
  });

  it('getDownloadQueue maps states', async () => {
    install(() => ({ body: fx('Q_DOWNLOAD_QUEUE') }));
    expect(await getDownloadQueue(none)).toEqual([
      { chapterId: 1, state: 'downloading', progress: 0.4, tries: 0 },
      { chapterId: 2, state: 'queued', progress: 0, tries: 0 },
      { chapterId: 3, state: 'error', progress: 0, tries: 3 },
    ]);
    install(() => ({ body: fx('Q_DOWNLOAD_QUEUE.empty') }));
    expect(await getDownloadQueue(none)).toEqual([]);
  });

  it('getChaptersByIds', async () => {
    install(() => ({ body: fx('Q_CHAPTERS_BY_IDS') }));
    expect(await getChaptersByIds(none, [1, 2])).toEqual([
      { chapterId: 1, isDownloaded: false, pageCount: -1 },
      { chapterId: 2, isDownloaded: false, pageCount: 3 },
    ]);
  });

  it('dequeue treats the server-side timeout as already gone, other errors throw', async () => {
    install(() => ({ body: fx('M_DEQUEUE_CHAPTER.timeout.error') }));
    await expect(dequeueChapter(none, 1)).resolves.toBeUndefined();
    install(() => ({ body: JSON.stringify({ errors: [{ message: 'nope' }] }) }));
    await expect(dequeueChapter(none, 1)).rejects.toMatchObject({ code: 'graphql' });
  });

  it('getChapterPages returns absolute URLs from the mutation', async () => {
    install(() => ({ body: fx('M_FETCH_CHAPTER_PAGES') }));
    expect(await getChapterPages(none, 2)).toEqual([
      'http://s:4567/api/v1/manga/1/chapter/3/page/0',
      'http://s:4567/api/v1/manga/1/chapter/3/page/1',
      'http://s:4567/api/v1/manga/1/chapter/3/page/2',
    ]);
  });

  it('fetchBinary returns bytes; a 401 refreshes once in ui_login', async () => {
    let n = 0;
    install((q, call) => {
      const o = op(q);
      if (o === 'Login') return { body: fx('M_LOGIN') };
      if (o === 'RefreshToken') return { body: fx('M_REFRESH_TOKEN') };
      if (call.url.includes('/page/'))
        return n++ === 0 ? { status: 401 } : { bytes: new Uint8Array([1, 2, 3]) };
      return { status: 500 };
    });
    const out = await fetchBinary(ui, 'http://s:4567/api/v1/manga/1/chapter/3/page/0');
    expect(Array.from(out)).toEqual([1, 2, 3]);
    expect(calls.filter((c) => op(c.query) === 'RefreshToken')).toHaveLength(1);
  });
});

describe('suwayomi client hardening', () => {
  it('fetchBinary refuses an off-origin URL and sends no credentials', async () => {
    install(() => ({ bytes: new Uint8Array([9]) }));
    for (const c of [basic, ui]) {
      calls.length = 0;
      const err = await fetchBinary(c, 'http://evil.example/page/0').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SuwayomiError);
      expect(calls.filter((x) => x.url.startsWith('http://evil.example'))).toHaveLength(0);
      expect(calls.some((x) => x.headers.authorization && x.url.includes('evil'))).toBe(false);
    }
  });

  it('a changed password does a fresh login', async () => {
    install((q) => (op(q) === 'Login' ? { body: fx('M_LOGIN') } : infoReplies(q)));
    await getServerInfo(ui);
    await getServerInfo({ ...ui, password: 'new' });
    expect(calls.filter((c) => op(c.query) === 'Login')).toHaveLength(2);
    clearSuwayomiTokens();
    await getServerInfo(ui);
    expect(calls.filter((c) => op(c.query) === 'Login')).toHaveLength(3);
  });

  it('concurrent calls with an empty cache log in exactly once', async () => {
    install((q) => (op(q) === 'Login' ? { body: fx('M_LOGIN') } : { body: fx('Q_SOURCES') }));
    await Promise.all(Array.from({ length: 5 }, () => listSources(ui)));
    expect(calls.filter((c) => op(c.query) === 'Login')).toHaveLength(1);
  });

  it('concurrent calls after Unauthorized refresh exactly once', async () => {
    const refreshed = JSON.parse(fx('M_REFRESH_TOKEN')) as {
      data: { refreshToken: { accessToken: string } };
    };
    refreshed.data.refreshToken.accessToken = 'NEWTOKEN';
    const loggedIn = JSON.parse(fx('M_LOGIN')) as { data: { login: { accessToken: string } } };
    loggedIn.data.login.accessToken = 'OLDTOKEN';
    install((q, call) => {
      const o = op(q);
      if (o === 'Login') return { body: JSON.stringify(loggedIn) };
      if (o === 'RefreshToken') return { body: JSON.stringify(refreshed) };
      return call.headers.authorization === 'Bearer NEWTOKEN'
        ? { body: fx('Q_SOURCES') }
        : { body: fx('Q_SERVER_SETTINGS.unauthorized.error') };
    });
    await listSources(ui); // primes the cache with OLDTOKEN (fails once, refreshes)
    calls.length = 0;
    clearSuwayomiTokens();
    // Re-prime with the old token, then fire the concurrent batch.
    install((q, call) => {
      const o = op(q);
      if (o === 'Login') return { body: JSON.stringify(loggedIn) };
      if (o === 'RefreshToken') return { body: JSON.stringify(refreshed) };
      return call.headers.authorization === 'Bearer NEWTOKEN'
        ? { body: fx('Q_SOURCES') }
        : { body: fx('Q_SERVER_SETTINGS.unauthorized.error') };
    });
    const res = await Promise.all(Array.from({ length: 5 }, () => listSources(ui)));
    expect(res).toHaveLength(5);
    expect(calls.filter((c) => op(c.query) === 'RefreshToken')).toHaveLength(1);
    expect(calls.filter((c) => op(c.query) === 'Login')).toHaveLength(1);
  });

  it('unreachable errors never include URL credentials', async () => {
    install(() => new Error('ECONNREFUSED'));
    const err = (await listSources({ ...none, baseUrl: 'http://user:secret@host:4567' }).catch(
      (e: unknown) => e,
    )) as SuwayomiError;
    expect(err.code).toBe('unreachable');
    expect(err.message).not.toContain('secret');
    expect(err.message).toContain('host:4567');
  });
});
