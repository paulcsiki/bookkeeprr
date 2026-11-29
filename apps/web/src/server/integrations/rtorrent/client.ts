import { decodeResponse, encodeCall, XmlRpcFault, type XmlRpcValue } from './xmlrpc';

export type RtorrentConnection = { url: string; username: string; password: string };

export class RtorrentError extends Error {
  constructor(
    message: string,
    public status?: number,
    public override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'RtorrentError';
  }
}

export type RtorrentTorrent = {
  hash: string;
  name: string;
  label: string;
  sizeBytes: number;
  completedBytes: number;
  downRate: number;
  complete: boolean;
  state: number;
  isActive: boolean;
  hashing: number;
  message: string;
  basePath: string;
  directory: string;
  startedAt: number | null;
  finishedAt: number | null;
  ratio: number;
  isMultiFile: boolean;
  /** A magnet still fetching its metadata (listed as `<HASH>.meta`, size 1). */
  isMeta: boolean;
};

type FetcherResponse = {
  ok: boolean;
  status: number;
  headers: Record<string, string | undefined>;
  text(): Promise<string>;
};
type FetcherInit = { method?: string; headers?: Record<string, string>; body?: BodyInit };
type Fetcher = (url: string, init?: FetcherInit) => Promise<FetcherResponse>;

// rTorrent lives on the user's network; cap each request so a hung host can't
// block callers (e.g. the Activity view merging live torrent stats).
const RT_REQUEST_TIMEOUT_MS = 15_000;

const defaultFetcher: Fetcher = async (url, init) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RT_REQUEST_TIMEOUT_MS);
  let r: Response;
  try {
    r = await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new RtorrentError(`rTorrent request timed out after ${RT_REQUEST_TIMEOUT_MS}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const headers: Record<string, string> = {};
  r.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  return { ok: r.ok, status: r.status, headers, text: () => r.text() };
};
let activeFetcher: Fetcher = defaultFetcher;

export function __setRtorrentFetcherForTests(f: Fetcher): void {
  activeFetcher = f;
}
export function __resetRtorrentForTests(): void {
  activeFetcher = defaultFetcher;
}

async function call(
  c: RtorrentConnection,
  method: string,
  params: XmlRpcValue[],
): Promise<XmlRpcValue> {
  const headers: Record<string, string> = { 'content-type': 'text/xml' };
  if (c.username) {
    headers.authorization =
      'Basic ' + Buffer.from(`${c.username}:${c.password}`).toString('base64');
  }
  let res: FetcherResponse;
  try {
    res = await activeFetcher(c.url, { method: 'POST', headers, body: encodeCall(method, params) });
  } catch (err) {
    if (err instanceof RtorrentError) throw err;
    throw new RtorrentError(
      `rTorrent unreachable: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      err,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new RtorrentError('rTorrent authentication failed', res.status);
  }
  if (!res.ok) {
    throw new RtorrentError(`rTorrent returned HTTP ${res.status}`, res.status);
  }
  const text = await res.text();
  try {
    return decodeResponse(text);
  } catch (err) {
    if (err instanceof XmlRpcFault) {
      // An unknown info-hash is a "not found" (the torrent vanished), not a
      // generic failure; callers key off status 404.
      // rTorrent 0.16 says "invalid parameters: info-hash not found"; older
      // releases "Could not find info-hash.".
      const unknownHash = /could not find info-?hash|info-?hash not found/i.test(err.faultString);
      throw new RtorrentError(
        `rTorrent error ${err.code}: ${err.faultString}`,
        unknownHash ? 404 : undefined,
        err,
      );
    }
    throw new RtorrentError(
      err instanceof Error ? err.message : 'rTorrent returned an invalid response',
      undefined,
      err,
    );
  }
}

const num = (v: XmlRpcValue | undefined): number => (typeof v === 'number' ? v : Number(v) || 0);
const text = (v: XmlRpcValue | undefined): string => (typeof v === 'string' ? v : '');
const tsOrNull = (v: XmlRpcValue | undefined): number | null => {
  const n = num(v);
  return n > 0 ? n : null;
};

export async function rtorrentTestConnection(c: RtorrentConnection): Promise<{ version: string }> {
  const client = text(await call(c, 'system.client_version', []));
  let lib = '';
  try {
    lib = text(await call(c, 'system.library_version', []));
  } catch {
    // Informational only: the connection already works.
  }
  return { version: lib ? `${client} (libtorrent ${lib})` : client };
}

/**
 * Quote a value for an rTorrent `cmd=value` load command. Unquoted, rTorrent
 * splits on commas, and a failed command silently drops it and every command
 * after it (verified against rTorrent 0.16). Inside quotes `"` and `\` are
 * backslash-escaped.
 */
export function quoteCommandArg(value: string): string {
  return `"${value.replace(/[\\"]/g, (ch) => `\\${ch}`)}"`;
}

export async function rtorrentAdd(
  c: RtorrentConnection,
  input: { url?: string; torrentFile?: Buffer; label: string; directory?: string },
): Promise<void> {
  const payload = input.torrentFile ?? input.url;
  if (payload === undefined) throw new RtorrentError('rTorrent add requires a url or torrent file');
  const method = input.torrentFile ? 'load.raw_start' : 'load.start';
  await call(c, method, [
    '',
    payload,
    `d.custom1.set=${quoteCommandArg(input.label)}`,
    ...(input.directory ? [`d.directory.set=${quoteCommandArg(input.directory)}`] : []),
  ]);
}

const LIST_FIELDS = [
  'd.hash=',
  'd.name=',
  'd.custom1=',
  'd.size_bytes=',
  'd.completed_bytes=',
  'd.down.rate=',
  'd.complete=',
  'd.state=',
  'd.is_active=',
  'd.hashing=',
  'd.message=',
  'd.base_path=',
  'd.directory=',
  'd.timestamp.started=',
  'd.timestamp.finished=',
  'd.ratio=',
  'd.is_multi_file=',
  'd.is_meta=',
];

export async function rtorrentList(c: RtorrentConnection): Promise<RtorrentTorrent[]> {
  const rows = await call(c, 'd.multicall2', ['', 'main', ...LIST_FIELDS]);
  if (!Array.isArray(rows))
    throw new RtorrentError('rTorrent returned an unexpected list response');
  return rows.map((r) => {
    const f = Array.isArray(r) ? r : [];
    return {
      hash: text(f[0]).toLowerCase(),
      name: text(f[1]),
      label: text(f[2]),
      sizeBytes: num(f[3]),
      completedBytes: num(f[4]),
      downRate: num(f[5]),
      complete: num(f[6]) === 1,
      state: num(f[7]),
      isActive: num(f[8]) === 1,
      hashing: num(f[9]),
      message: text(f[10]),
      basePath: text(f[11]),
      directory: text(f[12]),
      startedAt: tsOrNull(f[13]),
      finishedAt: tsOrNull(f[14]),
      ratio: num(f[15]) / 1000,
      isMultiFile: num(f[16]) === 1,
      isMeta: num(f[17]) === 1,
    };
  });
}

export async function rtorrentFiles(
  c: RtorrentConnection,
  hash: string,
  opts: { includeDeselected?: boolean } = {},
): Promise<{ path: string; sizeBytes: number }[]> {
  const rows = await call(c, 'f.multicall', [
    hash.toUpperCase(),
    '',
    'f.path=',
    'f.size_bytes=',
    'f.priority=',
  ]);
  if (!Array.isArray(rows))
    throw new RtorrentError('rTorrent returned an unexpected files response');
  // Priority 0 = "don't download": those files are not expected on disk (a
  // file delete still wants them, as boundary pieces can leave partial files).
  return rows.flatMap((r) => {
    const f = Array.isArray(r) ? r : [];
    if (!opts.includeDeselected && f[2] !== undefined && num(f[2]) === 0) return [];
    return [{ path: text(f[0]), sizeBytes: num(f[1]) }];
  });
}

export async function rtorrentStop(c: RtorrentConnection, hash: string): Promise<void> {
  await call(c, 'd.stop', [hash.toUpperCase()]);
}
/**
 * Starts a stopped torrent (d.start) and un-pauses a paused one (d.resume):
 * d.start alone leaves a d.pause'd torrent (ruTorrent's Pause) inactive, and
 * d.resume alone does not start a stopped one (verified on rTorrent 0.16.25).
 */
export async function rtorrentStart(c: RtorrentConnection, hash: string): Promise<void> {
  await call(c, 'd.start', [hash.toUpperCase()]);
  await call(c, 'd.resume', [hash.toUpperCase()]);
}
export async function rtorrentErase(c: RtorrentConnection, hash: string): Promise<void> {
  await call(c, 'd.erase', [hash.toUpperCase()]);
}

const FAILURE_RE = /hash check|bad chunks|storage|no space|permission denied|file .* not found/i;

export function mapRtorrentStatus(
  t: RtorrentTorrent,
): 'downloading' | 'paused' | 'completed' | 'failed' {
  // A magnet fetching metadata is a 1-byte placeholder; it is never done.
  if (t.isMeta) return FAILURE_RE.test(t.message) ? 'failed' : 'downloading';
  if (t.complete || (t.sizeBytes > 0 && t.completedBytes >= t.sizeBytes)) return 'completed';
  if (FAILURE_RE.test(t.message)) return 'failed';
  // Stopped (d.stop) or paused (d.pause, ruTorrent's Pause: state stays 1, not active).
  if (t.state === 0 || !t.isActive) return 'paused';
  return 'downloading';
}
