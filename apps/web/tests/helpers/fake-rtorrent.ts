import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path/posix';
import {
  decodeResponse,
  encodeCall,
  type XmlRpcValue,
} from '@/server/integrations/rtorrent/xmlrpc';

/** A torrent as the fake rTorrent holds it (remote paths, rTorrent's view). */
export type FakeRtTorrent = {
  hash: string; // uppercase, like rTorrent
  name: string;
  label: string;
  /** Parent folder set via d.directory.set (or the default download dir). */
  parentDir: string;
  /** Set by moveTo(): rTorrent's d.directory after a move-on-complete. */
  movedTo: string | null;
  isMultiFile: boolean;
  /** `priority` 0 = deselected ("don't download"); defaults to 1. */
  files: { path: string; size: number; priority?: number }[];
  completedBytes: number;
  state: 0 | 1;
  complete: boolean;
  downRate: number;
  message: string;
  startedAt: number;
  finishedAt: number;
  /** Ratio * 1000, as rTorrent reports d.ratio. */
  ratioMilli: number;
};

/** File layout for a torrent the fake learns about via load.start (by info-hash). */
export type FakeRtCatalogEntry = {
  name: string;
  /** Paths relative to d.directory (for multi-file: inside the torrent folder). */
  files: { path: string; size: number }[];
  /** Defaults to true when there is more than one file. */
  isMultiFile?: boolean;
};

export type FakeRtCall = { method: string; params: XmlRpcValue[] };

export type FakeRtorrent = {
  /** XML-RPC endpoint (`http://127.0.0.1:<port>/RPC2`). */
  url: string;
  calls: FakeRtCall[];
  torrents: Map<string, FakeRtTorrent>;
  /** Torrents the fake can "resolve" from a magnet, keyed by lowercase info-hash. */
  catalog: Map<string, FakeRtCatalogEntry>;
  /** Register a torrent directly (e.g. one bookkeeprr does not own). */
  seed(t: Partial<FakeRtTorrent> & Pick<FakeRtTorrent, 'hash' | 'name' | 'label' | 'files'>): void;
  progress(hash: string, completedBytes: number, downRate?: number): void;
  complete(hash: string): void;
  /** Simulate rTorrent moving the finished torrent: d.directory becomes `newBasePath`. */
  moveTo(hash: string, newBasePath: string): void;
  setRatio(hash: string, ratio: number): void;
  close(): Promise<void>;
};

// What rTorrent 0.16 answers for an unknown info-hash (fault -500).
const NOT_FOUND = 'invalid parameters: info-hash not found';

function directoryOf(t: FakeRtTorrent): string {
  if (t.movedTo) return t.movedTo;
  return t.isMultiFile ? path.join(t.parentDir, t.name) : t.parentDir;
}

function sizeOf(t: FakeRtTorrent): number {
  return t.files.reduce((n, f) => n + f.size, 0);
}

/**
 * Parse a <methodCall>: the params are re-wrapped as one array value inside a
 * <methodResponse> so the production decoder can read them.
 */
function parseCall(xml: string): { method: string; params: XmlRpcValue[] } {
  const method = /<methodName>([^<]*)<\/methodName>/.exec(xml)?.[1] ?? '';
  const paramsXml = /<params>([\s\S]*)<\/params>/.exec(xml)?.[1] ?? '';
  const values = paramsXml.replace(/<\/?param>/g, '');
  const wrapped = `<?xml version="1.0"?><methodResponse><params><param><value><array><data>${values}</data></array></value></param></params></methodResponse>`;
  const params = decodeResponse(wrapped);
  return { method, params: Array.isArray(params) ? params : [] };
}

function okResponse(v: XmlRpcValue): string {
  // Reuse the production encoder for the value, then swap the envelope.
  const call = encodeCall('x', [v]);
  const params = /<params>([\s\S]*)<\/params>/.exec(call)![1];
  return `<?xml version="1.0"?><methodResponse><params>${params}</params></methodResponse>`;
}

function faultResponse(code: number, message: string): string {
  const call = encodeCall('x', [{ faultCode: code, faultString: message }]);
  const value = /<param>([\s\S]*)<\/param>/.exec(call)![1];
  return `<?xml version="1.0"?><methodResponse><fault>${value}</fault></methodResponse>`;
}

/** A load-command argument: quoted (backslash escapes) or bare; null when a bare one has a comma. */
function commandArg(raw: string): string | null {
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    return raw.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  return raw.includes(',') ? null : raw;
}

class Fault extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

/** Start an in-process rTorrent XML-RPC server holding torrents in memory. */
export async function startFakeRtorrent(
  opts: { defaultDir?: string; version?: string } = {},
): Promise<FakeRtorrent> {
  const torrents = new Map<string, FakeRtTorrent>();
  const catalog = new Map<string, FakeRtCatalogEntry>();
  const calls: FakeRtCall[] = [];
  const now = () => Math.floor(Date.now() / 1000);
  const get = (hash: XmlRpcValue | undefined): FakeRtTorrent => {
    const t = torrents.get(String(hash));
    if (!t) throw new Fault(-500, NOT_FOUND);
    return t;
  };

  function load(params: XmlRpcValue[]): number {
    const [, payload, ...commands] = params;
    const magnet = typeof payload === 'string' ? payload : '';
    const hash = /xt=urn:btih:([0-9a-fA-F]{40})/.exec(magnet)?.[1]?.toLowerCase();
    if (!hash) throw new Fault(-503, 'Could not parse bencoded data');
    const entry = catalog.get(hash) ?? { name: hash, files: [{ path: `${hash}.bin`, size: 1 }] };
    const t: FakeRtTorrent = {
      hash: hash.toUpperCase(),
      name: entry.name,
      label: '',
      parentDir: opts.defaultDir ?? '/downloads',
      movedTo: null,
      isMultiFile: entry.isMultiFile ?? entry.files.length > 1,
      files: entry.files,
      completedBytes: 0,
      state: 1,
      complete: false,
      downRate: 0,
      message: '',
      startedAt: now(),
      finishedAt: 0,
      ratioMilli: 0,
    };
    for (const cmd of commands) {
      const m = /^([\w.]+)=(.*)$/.exec(String(cmd));
      if (!m) continue;
      const value = commandArg(m[2]!);
      // Like rTorrent: an unquoted comma splits the argument, the command fails,
      // and it and every later command are silently dropped.
      if (value === null) break;
      if (m[1] === 'd.custom1.set') t.label = value;
      if (m[1] === 'd.directory.set') t.parentDir = value;
    }
    torrents.set(t.hash, t);
    return 0;
  }

  function dispatch(method: string, params: XmlRpcValue[]): XmlRpcValue {
    switch (method) {
      case 'system.client_version':
        return opts.version ?? '0.9.8';
      case 'system.library_version':
        return opts.version ?? '0.9.8';
      case 'load.start':
      case 'load.raw_start':
        return load(params);
      case 'd.multicall2': {
        const fields = params.slice(2).map(String);
        return [...torrents.values()].map((t) =>
          fields.map((f): XmlRpcValue => {
            switch (f) {
              case 'd.hash=':
                return t.hash;
              case 'd.name=':
                return t.name;
              case 'd.custom1=':
                return t.label;
              case 'd.size_bytes=':
                return sizeOf(t);
              case 'd.completed_bytes=':
                return t.completedBytes;
              case 'd.down.rate=':
                return t.downRate;
              case 'd.complete=':
                return t.complete ? 1 : 0;
              case 'd.state=':
                return t.state;
              case 'd.is_active=':
                return t.state;
              case 'd.hashing=':
                return 0;
              case 'd.message=':
                return t.message;
              case 'd.base_path=':
                return t.state === 1 ? directoryOf(t) : '';
              case 'd.directory=':
                return directoryOf(t);
              case 'd.timestamp.started=':
                return t.startedAt;
              case 'd.timestamp.finished=':
                return t.finishedAt;
              case 'd.ratio=':
                return t.ratioMilli;
              case 'd.is_multi_file=':
                return t.isMultiFile ? 1 : 0;
              case 'd.is_meta=':
                return 0;
              default:
                throw new Fault(-506, `Method '${f}' not defined`);
            }
          }),
        );
      }
      case 'f.multicall': {
        const t = get(params[0]);
        return t.files.map((f) => [f.path, f.size, f.priority ?? 1]);
      }
      case 'd.stop':
        get(params[0]).state = 0;
        return 0;
      case 'd.start':
        get(params[0]).state = 1;
        return 0;
      case 'd.resume':
        get(params[0]);
        return 0;
      case 'd.erase':
        get(params[0]);
        torrents.delete(String(params[0]));
        return 0;
      default:
        throw new Fault(-506, `Method '${method}' not defined`);
    }
  }

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      let body: string;
      if (req.method !== 'POST' || req.url !== '/RPC2') {
        res.writeHead(404).end();
        return;
      }
      try {
        const { method, params } = parseCall(Buffer.concat(chunks).toString('utf8'));
        calls.push({ method, params });
        body = okResponse(dispatch(method, params));
      } catch (err) {
        body =
          err instanceof Fault
            ? faultResponse(err.code, err.message)
            : faultResponse(-500, (err as Error).message);
      }
      res.writeHead(200, { 'content-type': 'text/xml' }).end(body);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;

  const find = (hash: string) => {
    const t = torrents.get(hash.toUpperCase());
    if (!t) throw new Error(`fake rtorrent: no torrent ${hash}`);
    return t;
  };

  return {
    url: `http://127.0.0.1:${port}/RPC2`,
    calls,
    torrents,
    catalog,
    seed(t) {
      const full: FakeRtTorrent = {
        parentDir: opts.defaultDir ?? '/downloads',
        movedTo: null,
        isMultiFile: t.files.length > 1,
        completedBytes: 0,
        state: 1,
        complete: false,
        downRate: 0,
        message: '',
        startedAt: now(),
        finishedAt: 0,
        ratioMilli: 0,
        ...t,
        hash: t.hash.toUpperCase(),
      };
      torrents.set(full.hash, full);
    },
    progress(hash, completedBytes, downRate = 1024) {
      const t = find(hash);
      t.completedBytes = completedBytes;
      t.downRate = downRate;
    },
    complete(hash) {
      const t = find(hash);
      t.completedBytes = sizeOf(t);
      t.complete = true;
      t.downRate = 0;
      t.finishedAt = now();
    },
    moveTo(hash, newBasePath) {
      find(hash).movedTo = newBasePath;
    },
    setRatio(hash, ratio) {
      find(hash).ratioMilli = Math.round(ratio * 1000);
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
