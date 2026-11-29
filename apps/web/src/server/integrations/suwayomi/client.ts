import { createHash } from 'node:crypto';
import type { z } from 'zod';
import {
  M_DEQUEUE_CHAPTER,
  M_ENQUEUE_CHAPTER,
  M_FETCH_CHAPTERS,
  M_FETCH_MANGA_DETAIL,
  M_FETCH_SOURCE_MANGA,
  M_FETCH_CHAPTER_PAGES,
  M_LOGIN,
  M_REFRESH_TOKEN,
  Q_ABOUT_SERVER,
  Q_CHAPTERS_BY_IDS,
  Q_DOWNLOAD_QUEUE,
  Q_SERVER_SETTINGS,
  Q_SOURCES,
  SUWAYOMI_MIN_VERSION,
} from './operations';
import {
  AboutServerSchema,
  ChapterPagesSchema,
  ChaptersByIdsSchema,
  DownloadQueueSchema,
  FetchChaptersSchema,
  FetchSourceMangaSchema,
  LoginSchema,
  MangaDetailSchema,
  RefreshSchema,
  ServerSettingsSchema,
  SourcesSchema,
} from './schemas';

export type SuwayomiConnection = {
  baseUrl: string;
  authMode: 'none' | 'basic' | 'ui_login';
  username: string;
  password: string;
};

export type SuwayomiErrorCode =
  | 'auth'
  | 'unreachable'
  | 'graphql'
  | 'unsupported-version'
  /** The manga itself no longer exists in Suwayomi (never a source or shape failure). */
  | 'not-found';

export class SuwayomiError extends Error {
  constructor(
    message: string,
    public code: SuwayomiErrorCode,
    public status?: number,
    public override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'SuwayomiError';
  }
}

type FetcherResponse = {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  /** Response headers (optional so simple test fetchers can omit them). */
  headers?: { get(name: string): string | null };
};
type FetcherInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  /** Checked against every redirect target before it is followed; false refuses the redirect. */
  allowRedirect?: (url: URL) => boolean;
};
type Fetcher = (url: string, init?: FetcherInit) => Promise<FetcherResponse>;

/** Enqueue/dequeue block up to 30 s server-side, so GraphQL needs more than that. */
const GRAPHQL_TIMEOUT_MS = 45_000;
const BINARY_TIMEOUT_MS = 30_000;

/** Thrown when Suwayomi answers with a redirect to another origin. */
class CrossOriginRedirectError extends Error {
  constructor() {
    super('cross-origin redirect');
    this.name = 'CrossOriginRedirectError';
  }
}

const MAX_REDIRECTS = 5;

/**
 * fetch with redirects handled by hand: a POST body can carry the ui_login
 * username/password or the refresh token, and fetch would resend it to
 * wherever a 307/308 points. A redirect is followed only while it stays on
 * the original origin (307/308 keep method and body; other 3xx become a
 * body-less GET); anything else is refused.
 */
async function fetchSameOrigin(
  url: string,
  init: RequestInit,
  allowRedirect?: (url: URL) => boolean,
): Promise<Response> {
  const origin = new URL(url).origin;
  let current = url;
  let req: RequestInit = { ...init, redirect: 'manual' };
  for (let hop = 0; ; hop++) {
    const r = await fetch(current, req);
    if (r.status < 300 || r.status >= 400 || r.status === 304) return r;
    const location = r.headers.get('location');
    if (!location) return r;
    const next = new URL(location, current);
    if (next.origin !== origin || hop >= MAX_REDIRECTS || (allowRedirect && !allowRedirect(next))) {
      throw new CrossOriginRedirectError();
    }
    current = next.toString();
    if (r.status !== 307 && r.status !== 308) {
      const { body: _body, ...rest } = req;
      req = { ...rest, method: 'GET' };
    }
  }
}

const defaultFetcher: Fetcher = async (url, init) => {
  const { timeoutMs = BINARY_TIMEOUT_MS, allowRedirect, ...rest } = init ?? {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetchSameOrigin(url, { ...rest, signal: controller.signal }, allowRedirect);
    // Buffer inside the timeout window so a stalled body is also aborted.
    const buf = await r.arrayBuffer();
    return {
      ok: r.ok,
      status: r.status,
      headers: r.headers,
      text: async () => new TextDecoder().decode(buf),
      arrayBuffer: async () => buf,
    };
  } finally {
    clearTimeout(timer);
  }
};
let activeFetcher: Fetcher = defaultFetcher;

type Tokens = { access: string; refresh: string };
const tokenCache = new Map<string, Tokens>();
// In-flight login/refresh promises so concurrent callers share one request.
const loginFlights = new Map<string, Promise<Tokens>>();
const refreshFlights = new Map<string, Promise<Tokens>>();

/** Forget cached ui_login tokens (all, or just this connection's). Call when credentials change. */
export function clearSuwayomiTokens(c?: SuwayomiConnection): void {
  if (!c) {
    tokenCache.clear();
    return;
  }
  tokenCache.delete(cacheKey(c));
}

export function __setSuwayomiFetcherForTests(f: Fetcher): void {
  activeFetcher = f;
}
export function __resetSuwayomiForTests(): void {
  activeFetcher = defaultFetcher;
  tokenCache.clear();
  loginFlights.clear();
  refreshFlights.clear();
}

function root(c: SuwayomiConnection): string {
  return c.baseUrl.replace(/\/+$/, '');
}
function cacheKey(c: SuwayomiConnection): string {
  const pw = createHash('sha256').update(c.password).digest('hex').slice(0, 12);
  return `${root(c)}|${c.username}|${pw}`;
}

/** Base URL with any userinfo removed, safe to put in error messages. */
function safeBase(c: SuwayomiConnection): string {
  try {
    const u = new URL(root(c));
    u.username = '';
    u.password = '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '(invalid url)';
  }
}

async function send(
  c: SuwayomiConnection,
  url: string,
  init: FetcherInit,
): Promise<FetcherResponse> {
  try {
    return await activeFetcher(url, init);
  } catch (err) {
    if (err instanceof CrossOriginRedirectError) {
      throw new SuwayomiError(
        'Suwayomi redirected to a different address; not following it (check the base URL)',
        'unreachable',
      );
    }
    const aborted = err instanceof Error && err.name === 'AbortError';
    throw new SuwayomiError(
      aborted ? 'Suwayomi request timed out' : `Suwayomi unreachable at ${safeBase(c)}`,
      'unreachable',
      undefined,
      err,
    );
  }
}

type GqlBody = { data?: unknown; errors?: { message?: string }[] };

function parseBody(text: string, status: number): GqlBody {
  try {
    return JSON.parse(text) as GqlBody;
  } catch {
    throw new SuwayomiError(`Suwayomi returned non-JSON (HTTP ${status})`, 'graphql', status);
  }
}

const isUnauthorizedMsg = (m: string | undefined): boolean => !!m && /Unauthorized/i.test(m);
const firstLine = (m: string | undefined): string =>
  (m ?? 'unknown').split(/\r?\n/)[0] ?? 'unknown';

type RawResult = { status: number; body: GqlBody | null };

/** One raw GraphQL POST with the given Authorization header (if any). */
async function rawGql(
  c: SuwayomiConnection,
  query: string,
  variables: Record<string, unknown> | undefined,
  authorization: string | null,
): Promise<RawResult> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (authorization) headers.authorization = authorization;
  const res = await send(c, `${root(c)}/api/graphql`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, variables: variables ?? {} }),
    timeoutMs: GRAPHQL_TIMEOUT_MS,
  });
  if (res.status === 401) return { status: 401, body: null };
  const text = await res.text();
  if (!res.ok) throw new SuwayomiError(`Suwayomi HTTP ${res.status}`, 'graphql', res.status);
  return { status: res.status, body: parseBody(text, res.status) };
}

function basicHeader(c: SuwayomiConnection): string {
  return `Basic ${Buffer.from(`${c.username}:${c.password}`).toString('base64')}`;
}

function singleFlight(
  map: Map<string, Promise<Tokens>>,
  key: string,
  run: () => Promise<Tokens>,
): Promise<Tokens> {
  const existing = map.get(key);
  if (existing) return existing;
  const p = run().finally(() => map.delete(key));
  map.set(key, p);
  return p;
}

function login(c: SuwayomiConnection): Promise<Tokens> {
  return singleFlight(loginFlights, cacheKey(c), () => doLogin(c));
}

async function doLogin(c: SuwayomiConnection): Promise<Tokens> {
  const { body } = await rawGql(c, M_LOGIN, { username: c.username, password: c.password }, null);
  if (!body || body.errors?.length || !body.data) {
    throw new SuwayomiError(
      `Suwayomi login failed: ${body ? firstLine(body.errors?.[0]?.message) : 'no response'}`,
      'auth',
    );
  }
  const parsed = LoginSchema.safeParse(body.data);
  if (!parsed.success)
    throw new SuwayomiError('Suwayomi login returned an unexpected shape', 'auth');
  const t = { access: parsed.data.login.accessToken, refresh: parsed.data.login.refreshToken };
  tokenCache.set(cacheKey(c), t);
  return t;
}

function refresh(c: SuwayomiConnection): Promise<Tokens> {
  return singleFlight(refreshFlights, cacheKey(c), () => doRefresh(c));
}

async function doRefresh(c: SuwayomiConnection): Promise<Tokens> {
  const cur = tokenCache.get(cacheKey(c));
  if (cur) {
    const { body } = await rawGql(c, M_REFRESH_TOKEN, { refreshToken: cur.refresh }, null);
    const parsed = body && !body.errors?.length ? RefreshSchema.safeParse(body.data) : null;
    if (parsed?.success) {
      const t = { access: parsed.data.refreshToken.accessToken, refresh: cur.refresh };
      tokenCache.set(cacheKey(c), t);
      return t;
    }
    // Refresh token expired or rejected: fall back to a fresh login.
    tokenCache.delete(cacheKey(c));
  }
  return login(c);
}

/** Authorization header for REST + GraphQL, per the connection's auth mode. */
async function authHeader(c: SuwayomiConnection): Promise<string | null> {
  if (c.authMode === 'basic') return basicHeader(c);
  if (c.authMode === 'ui_login') {
    const t = tokenCache.get(cacheKey(c)) ?? (await login(c));
    return `Bearer ${t.access}`;
  }
  return null;
}

/** New Bearer header after `failedAuth` was rejected; reuses a token another caller already refreshed. */
async function reauth(c: SuwayomiConnection, failedAuth: string | null): Promise<string> {
  const cached = tokenCache.get(cacheKey(c));
  if (cached && `Bearer ${cached.access}` !== failedAuth) return `Bearer ${cached.access}`;
  const t = await refresh(c);
  return `Bearer ${t.access}`;
}

const unauthorized = (x: RawResult): boolean =>
  x.status === 401 || isUnauthorizedMsg(x.body?.errors?.[0]?.message);

/** Authenticated GraphQL call. Refreshes the token once in ui_login mode. */
async function gqlRaw(
  c: SuwayomiConnection,
  query: string,
  variables?: Record<string, unknown>,
): Promise<GqlBody> {
  const used = await authHeader(c);
  let r = await rawGql(c, query, variables, used);
  if (unauthorized(r)) {
    if (c.authMode === 'ui_login') r = await rawGql(c, query, variables, await reauth(c, used));
    if (unauthorized(r)) throw new SuwayomiError('Suwayomi rejected the credentials', 'auth', 401);
  }
  return r.body as GqlBody;
}

function throwIfErrors(body: GqlBody): void {
  if (body.errors?.length) {
    throw new SuwayomiError(
      `Suwayomi GraphQL error: ${firstLine(body.errors[0]?.message)}`,
      'graphql',
    );
  }
}

async function gql<S extends z.ZodTypeAny>(
  c: SuwayomiConnection,
  query: string,
  variables: Record<string, unknown> | undefined,
  schema: S,
): Promise<z.output<S>> {
  const body = await gqlRaw(c, query, variables);
  throwIfErrors(body);
  const parsed = schema.safeParse(body.data);
  if (!parsed.success) {
    throw new SuwayomiError(
      `Suwayomi response had an unexpected shape: ${parsed.error.message}`,
      'graphql',
    );
  }
  return parsed.data;
}

/** Parse 'vX.Y.Z' (leading v optional, suffix like '-r1234' ignored). */
function parseVersion(v: string): [number, number, number] | null {
  const m = v.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function versionLessThan(a: [number, number, number], b: [number, number, number]): boolean {
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]!;
  }
  return false;
}

export async function getServerInfo(
  c: SuwayomiConnection,
): Promise<{ version: string; downloadAsCbz: boolean }> {
  const about = await gql(c, Q_ABOUT_SERVER, undefined, AboutServerSchema);
  const version = about.aboutServer.version;
  const parsed = parseVersion(version);
  const min = parseVersion(SUWAYOMI_MIN_VERSION)!;
  if (!parsed || versionLessThan(parsed, min)) {
    throw new SuwayomiError(
      `Suwayomi ${version} is older than the minimum supported ${SUWAYOMI_MIN_VERSION}`,
      'unsupported-version',
    );
  }
  // Q_ABOUT_SERVER is public in ui_login mode; this authenticated query proves the credentials.
  const settings = await gql(c, Q_SERVER_SETTINGS, undefined, ServerSettingsSchema);
  return { version, downloadAsCbz: settings.settings.downloadAsCbz };
}

export async function listSources(
  c: SuwayomiConnection,
): Promise<
  { id: string; displayName: string; lang: string; isNsfw: boolean; supportsLatest: boolean }[]
> {
  const r = await gql(c, Q_SOURCES, undefined, SourcesSchema);
  return r.sources.nodes.map((s) => ({
    id: s.id,
    displayName: s.displayName,
    lang: s.lang,
    isNsfw: s.contentWarning === 'NSFW',
    supportsLatest: s.supportsLatest === true,
  }));
}

/** Id of Suwayomi's built-in Local source. It reads a folder on the Suwayomi
 *  host and can never download, so it is never offered as a source. */
export const LOCAL_SOURCE_ID = '0';

/** Drop the Local source from a source list. */
export function withoutLocalSource<T extends { id: string }>(sources: T[]): T[] {
  return sources.filter((s) => s.id !== LOCAL_SOURCE_ID);
}

export type SuwayomiSourceManga = {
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
};

type RawManga = {
  id: number;
  title: string;
  url: string;
  realUrl?: string | null | undefined;
  thumbnailUrl?: string | null | undefined;
  author?: string | null | undefined;
  artist?: string | null | undefined;
  description?: string | null | undefined;
  genre: string[];
  status?: string | null | undefined;
};

function toSourceManga(m: RawManga): SuwayomiSourceManga {
  return {
    mangaId: m.id,
    title: m.title,
    url: m.url,
    realUrl: m.realUrl ?? null,
    thumbnailUrl: m.thumbnailUrl ?? null,
    author: m.author ?? null,
    artist: m.artist ?? null,
    description: m.description ?? null,
    genres: m.genre,
    status: m.status ?? null,
  };
}

/** One page of a source's manga: Popular, Latest (needs `supportsLatest`) or a title search. */
export async function fetchSourceManga(
  c: SuwayomiConnection,
  sourceId: string,
  type: 'SEARCH' | 'POPULAR' | 'LATEST',
  page: number,
  query?: string,
): Promise<{ hasNextPage: boolean; mangas: SuwayomiSourceManga[] }> {
  const r = await gql(
    c,
    M_FETCH_SOURCE_MANGA,
    { source: sourceId, type, query: query ?? null, page },
    FetchSourceMangaSchema,
  );
  return {
    hasNextPage: r.fetchSourceManga.hasNextPage,
    mangas: r.fetchSourceManga.mangas.map(toSourceManga),
  };
}

export async function searchSource(
  c: SuwayomiConnection,
  sourceId: string,
  query: string,
): Promise<{ mangaId: number; title: string; url: string; thumbnailUrl: string | null }[]> {
  const r = await fetchSourceManga(c, sourceId, 'SEARCH', 1, query);
  return r.mangas.map((m) => ({
    mangaId: m.mangaId,
    title: m.title,
    url: m.url,
    thumbnailUrl: m.thumbnailUrl,
  }));
}

export type SuwayomiMangaDetail = SuwayomiSourceManga & {
  sourceId: string;
  sourceName: string;
  chapterCount: number;
};

/** Full manga detail (also refreshes its chapter list). `not-found` when the id is unknown. */
export async function getMangaDetail(
  c: SuwayomiConnection,
  mangaId: number,
): Promise<SuwayomiMangaDetail> {
  const r = await gql(c, M_FETCH_MANGA_DETAIL, { mangaId }, MangaDetailSchema);
  const { manga, chapters } = r.fetchMangaAndChapters;
  if (!manga) throw new SuwayomiError(`Manga ${mangaId} not found`, 'not-found');
  return {
    ...toSourceManga(manga),
    sourceId: manga.source?.id ?? '',
    sourceName: manga.source?.displayName ?? '',
    chapterCount: chapters.length,
  };
}

export type SuwayomiChapter = {
  chapterId: number;
  number: number;
  name: string;
  scanlator: string | null;
  uploadDate: Date | null;
  isDownloaded: boolean;
  sourceOrder: number;
};

export async function fetchChapters(
  c: SuwayomiConnection,
  mangaId: number,
): Promise<SuwayomiChapter[]> {
  const body = await gqlRaw(c, M_FETCH_CHAPTERS, { mangaId });
  // 'not-found' only when the manga is absent from a successful response (null
  // manga). Any resolver error stays 'graphql': its text always carries the field
  // path and cannot be told apart from a source/upstream failure ("Page not
  // found", "404 Not Found"). TODO: confirm the real missing-manga response
  // against a live Suwayomi server; no fixture pins it.
  throwIfErrors(body);
  if (
    body.data != null &&
    (body.data as { fetchMangaAndChapters?: unknown }).fetchMangaAndChapters === null
  ) {
    throw new SuwayomiError(`Suwayomi manga ${mangaId} not found`, 'not-found');
  }
  const parsed = FetchChaptersSchema.safeParse(body.data);
  if (!parsed.success) {
    throw new SuwayomiError(
      `Suwayomi response had an unexpected shape: ${parsed.error.message}`,
      'graphql',
    );
  }
  const r = parsed.data;
  const out: SuwayomiChapter[] = [];
  for (const ch of r.fetchMangaAndChapters.chapters) {
    const n = ch.chapterNumber;
    // -1 means the source could not parse a number.
    if (n == null || !Number.isFinite(n) || n < 0) continue;
    const ms = ch.uploadDate;
    out.push({
      chapterId: ch.id,
      number: n,
      name: ch.name,
      scanlator: ch.scanlator ?? null,
      uploadDate: ms != null && Number.isFinite(ms) && ms > 0 ? new Date(ms) : null,
      isDownloaded: ch.isDownloaded,
      sourceOrder: ch.sourceOrder,
    });
  }
  return out;
}

export async function enqueueChapter(c: SuwayomiConnection, chapterId: number): Promise<void> {
  throwIfErrors(await gqlRaw(c, M_ENQUEUE_CHAPTER, { id: chapterId }));
}

export async function dequeueChapter(c: SuwayomiConnection, chapterId: number): Promise<void> {
  const body = await gqlRaw(c, M_DEQUEUE_CHAPTER, { id: chapterId });
  // Dequeueing a chapter that is not queued times out server-side: it is already gone.
  if (/Timed out waiting/i.test(body.errors?.[0]?.message ?? '')) return;
  throwIfErrors(body);
}

export type SuwayomiQueueState = 'queued' | 'downloading' | 'finished' | 'error';

export async function getDownloadQueue(
  c: SuwayomiConnection,
): Promise<
  { chapterId: number; state: SuwayomiQueueState; progress: number; tries: number | null }[]
> {
  const r = await gql(c, Q_DOWNLOAD_QUEUE, undefined, DownloadQueueSchema);
  const map: Record<string, SuwayomiQueueState> = {
    QUEUED: 'queued',
    DOWNLOADING: 'downloading',
    FINISHED: 'finished',
    ERROR: 'error',
  };
  return r.downloadStatus.queue.map((q) => ({
    chapterId: q.chapter.id,
    state: map[q.state] ?? 'queued',
    progress: q.progress,
    tries: q.tries ?? null,
  }));
}

export async function getChaptersByIds(
  c: SuwayomiConnection,
  chapterIds: number[],
): Promise<{ chapterId: number; isDownloaded: boolean; pageCount: number }[]> {
  if (chapterIds.length === 0) return [];
  const r = await gql(c, Q_CHAPTERS_BY_IDS, { ids: chapterIds }, ChaptersByIdsSchema);
  return r.chapters.nodes.map((n) => ({
    chapterId: n.id,
    isDownloaded: n.isDownloaded,
    pageCount: n.pageCount,
  }));
}

/** Absolute page URLs as returned by the server (never built by hand: they embed sourceOrder). */
export async function getChapterPages(c: SuwayomiConnection, chapterId: number): Promise<string[]> {
  const r = await gql(c, M_FETCH_CHAPTER_PAGES, { chapterId }, ChapterPagesSchema);
  return r.fetchChapterPages.pages.map((p) => new URL(p, `${root(c)}/`).toString());
}

export async function fetchBinary(c: SuwayomiConnection, url: string): Promise<Uint8Array> {
  return (await fetchBinaryWithType(c, url)).bytes;
}

/** Same-origin authenticated GET returning the bytes plus the response Content-Type. */
export async function fetchBinaryWithType(
  c: SuwayomiConnection,
  url: string,
  opts: { allowRedirect?: (url: URL) => boolean } = {},
): Promise<{ bytes: Uint8Array; contentType: string | null }> {
  const base = new URL(`${root(c)}/`);
  const parsed = new URL(url, base);
  if (parsed.origin !== base.origin) {
    throw new SuwayomiError('Refusing to send credentials to a different origin', 'graphql');
  }
  const abs = parsed.toString();
  const doGet = (auth: string | null) => {
    const headers: Record<string, string> = {};
    if (auth) headers.authorization = auth;
    return send(c, abs, {
      method: 'GET',
      headers,
      timeoutMs: BINARY_TIMEOUT_MS,
      allowRedirect: opts.allowRedirect,
    });
  };
  const used = await authHeader(c);
  let res = await doGet(used);
  if (res.status === 401 && c.authMode === 'ui_login') res = await doGet(await reauth(c, used));
  if (res.status === 401) throw new SuwayomiError('Suwayomi rejected the credentials', 'auth', 401);
  if (!res.ok) throw new SuwayomiError(`Suwayomi GET HTTP ${res.status}`, 'graphql', res.status);
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers?.get('content-type') ?? null,
  };
}
