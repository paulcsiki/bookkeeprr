import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  __resetRtorrentForTests,
  __setRtorrentFetcherForTests,
} from '@/server/integrations/rtorrent/client';
import { createTorrentClient } from '@/server/torrent-clients';
import { TorrentClientError, type TorrentClient } from '@/server/torrent-clients/types';
import type { TorrentClientSettings } from '@/server/db/settings/torrent-client';

type FakeTorrent = {
  hash: string;
  name: string;
  label: string;
  sizeBytes?: number;
  completedBytes?: number;
  downRate?: number;
  complete?: boolean;
  state?: number;
  isActive?: boolean;
  message?: string;
  basePath: string;
  directory: string;
  startedAt?: number;
  finishedAt?: number;
  ratio?: number; // already x1000 as rTorrent reports it
  isMultiFile: boolean;
  files: { path: string; size: number }[];
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function val(v: string | number | unknown[]): string {
  if (typeof v === 'string') return `<value><string>${esc(v)}</string></value>`;
  if (typeof v === 'number') return `<value><i8>${v}</i8></value>`;
  return `<value><array><data>${v.map((x) => val(x as string | number | unknown[])).join('')}</data></array></value>`;
}
const resp = (v: string | number | unknown[]) =>
  `<methodResponse><params><param>${val(v)}</param></params></methodResponse>`;

let torrents: FakeTorrent[];
let methods: { method: string; params: string[] }[];

function row(t: FakeTorrent): (string | number)[] {
  return [
    t.hash.toUpperCase(),
    t.name,
    t.label,
    t.sizeBytes ?? 100,
    t.completedBytes ?? 100,
    t.downRate ?? 0,
    t.complete === false ? 0 : 1,
    t.state ?? 1,
    t.isActive === false ? 0 : 1,
    0,
    t.message ?? '',
    t.basePath,
    t.directory,
    t.startedAt ?? 0,
    t.finishedAt ?? 0,
    t.ratio ?? 0,
    t.isMultiFile ? 1 : 0,
  ];
}

function installFake() {
  methods = [];
  __setRtorrentFetcherForTests(async (_url, init) => {
    const body = String(init?.body ?? '');
    const method = /<methodName>([^<]+)<\/methodName>/.exec(body)![1]!;
    const params = [...body.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]!);
    methods.push({ method, params });
    const ok = (v: string | number | unknown[]) => ({
      ok: true,
      status: 200,
      headers: {},
      text: async () => resp(v),
    });
    switch (method) {
      case 'system.client_version':
        return ok('0.9.8');
      case 'd.multicall2':
        return ok(torrents.map(row));
      case 'f.multicall': {
        const t = torrents.find((x) => x.hash.toUpperCase() === params[0]);
        return ok(t ? t.files.map((f) => [f.path, f.size]) : []);
      }
      case 'd.stop':
      case 'd.start':
      case 'd.resume':
      case 'load.start':
      case 'load.raw_start':
        return ok(0);
      case 'd.erase':
        torrents = torrents.filter((x) => x.hash.toUpperCase() !== params[0]);
        return ok(0);
      default:
        throw new Error(`unexpected method ${method}`);
    }
  });
}

let root: string;
let client: TorrentClient;

function settings(over: Partial<TorrentClientSettings> = {}): TorrentClientSettings {
  return {
    kind: 'rtorrent',
    qbittorrent: { host: '', port: 8080, username: '', password: '', useHttps: false },
    rtorrent: { url: 'http://rt:5000/RPC2', username: '', password: '' },
    downloadDir: '',
    // The client reports /remote/...; bookkeeprr sees the same tree under `root`.
    pathMappings: [{ remote: '/remote', local: root }],
    ...over,
  };
}

function touch(rel: string) {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, 'x');
}
const exists = (rel: string) => existsSync(join(root, rel));

const SINGLE_A: FakeTorrent = {
  hash: 'aaaa',
  name: 'A.cbz',
  label: 'bookkeeprr-manga',
  basePath: '/remote/manga/A.cbz',
  directory: '/remote/manga',
  isMultiFile: false,
  files: [{ path: 'A.cbz', size: 10 }],
};
const MULTI: FakeTorrent = {
  hash: 'bbbb',
  name: 'Multi',
  label: 'bookkeeprr-manga',
  basePath: '/remote/manga/Multi',
  directory: '/remote/manga/Multi',
  isMultiFile: true,
  files: [
    { path: 'v01.cbz', size: 10 },
    { path: 'sub/v02.cbz', size: 20 },
  ],
};
const STOPPED: FakeTorrent = {
  hash: 'cccc',
  name: 'Stopped',
  label: 'bookkeeprr-manga',
  basePath: '',
  directory: '/remote/manga/Stopped',
  state: 0,
  isActive: false,
  isMultiFile: true,
  files: [{ path: 'v01.cbz', size: 10 }],
};
const OTHER: FakeTorrent = {
  hash: 'dddd',
  name: 'Linux ISO',
  label: 'linux',
  basePath: '/remote/linux/iso',
  directory: '/remote/linux',
  isMultiFile: false,
  files: [{ path: 'iso', size: 10 }],
};

beforeEach(() => {
  __resetRtorrentForTests();
  root = mkdtempSync(join(tmpdir(), 'bk-rt-'));
  torrents = [SINGLE_A, MULTI, STOPPED, OTHER].map((t) => ({ ...t, files: [...t.files] }));
  installFake();
  client = createTorrentClient(settings(), 'rtorrent');
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

describe('rTorrent TorrentClient listing', () => {
  it('multi-file: contentRoot is d.directory (= d.base_path), files relative to it', async () => {
    const [t] = await client.listByHashes(['BBBB']);
    expect(t!.contentRoot).toBe('/remote/manga/Multi');
    expect(t!.category).toBe('bookkeeprr-manga');
    expect(await client.files('bbbb')).toEqual([
      { name: 'v01.cbz', size: 10 },
      { name: 'sub/v02.cbz', size: 20 },
    ]);
  });

  it('stopped torrent with empty d.base_path falls back to d.directory', async () => {
    const [t] = await client.listByHashes(['cccc']);
    expect(t!.contentRoot).toBe('/remote/manga/Stopped');
    expect(t!.status).toBe('completed');
  });

  it('single-file: contentRoot is d.directory', async () => {
    const [t] = await client.listByHashes(['aaaa']);
    expect(t!.contentRoot).toBe('/remote/manga');
    expect(await client.files('aaaa')).toEqual([{ name: 'A.cbz', size: 10 }]);
  });

  it('listByCategory filters by label and maps status, eta, seeding time and ratio', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(1_700_001_000 * 1000));
    torrents.push({
      hash: 'eeee',
      name: 'Downloading',
      label: 'bookkeeprr-comic',
      sizeBytes: 1000,
      completedBytes: 400,
      downRate: 100,
      complete: false,
      basePath: '/remote/comic/D',
      directory: '/remote/comic/D',
      startedAt: 1_700_000_000,
      ratio: 1500,
      isMultiFile: true,
      files: [],
    });
    torrents.push({ ...MULTI, hash: 'ffff', label: 'bookkeeprr-comic', finishedAt: 1_700_000_400 });
    const list = await client.listByCategory('bookkeeprr-comic');
    expect(list.map((t) => t.hash)).toEqual(['eeee', 'ffff']);
    expect(list[0]).toMatchObject({
      status: 'downloading',
      progress: 0.4,
      eta: 6,
      seeds: null,
      downloadSpeed: 100,
      addedAt: 1_700_000_000,
      ratio: 1.5,
      seedingSeconds: null,
    });
    expect(list[1]).toMatchObject({ status: 'completed', eta: null, seedingSeconds: 600 });
  });

  it('test returns the client version', async () => {
    expect(await client.test()).toEqual({ version: '0.9.8' });
  });

  it('add labels the torrent and sets the directory only when downloadDir is set', async () => {
    await client.add({ url: 'magnet:?x', category: 'bookkeeprr-manga' });
    expect(methods.at(-1)).toEqual({
      method: 'load.start',
      params: ['', 'magnet:?x', 'd.custom1.set="bookkeeprr-manga"'],
    });
    await createTorrentClient(settings({ downloadDir: '/remote/dl' }), 'rtorrent').add({
      url: 'magnet:?x',
      category: 'c',
    });
    expect(methods.at(-1)!.params).toContain('d.directory.set="/remote/dl"');
  });
});

describe('rTorrent TorrentClient pause/resume', () => {
  it('pauseAll stops only labelled torrents', async () => {
    await client.pauseAll(['bookkeeprr-manga', 'bookkeeprr-comic']);
    const stopped = methods.filter((m) => m.method === 'd.stop').map((m) => m.params[0]);
    expect(stopped.sort()).toEqual(['AAAA', 'BBBB', 'CCCC']);
  });

  it('pause / resume call d.stop / d.start + d.resume', async () => {
    await client.pause('aaaa');
    await client.resume('aaaa');
    expect(methods.map((m) => m.method)).toEqual(['d.stop', 'd.start', 'd.resume']);
  });
});

describe('rTorrent TorrentClient remove', () => {
  it('remove with files on a single-file torrent deletes only that file; sibling files and the label folder survive', async () => {
    touch('manga/A.cbz');
    touch('manga/B.cbz');
    await client.remove('aaaa', { deleteFiles: true });
    expect(exists('manga/A.cbz')).toBe(false);
    expect(exists('manga/B.cbz')).toBe(true);
    expect(exists('manga')).toBe(true);
  });

  it('single-file removal never prunes the (now empty) parent folder', async () => {
    touch('manga/A.cbz');
    await client.remove('aaaa', { deleteFiles: true });
    expect(exists('manga/A.cbz')).toBe(false);
    expect(exists('manga')).toBe(true);
  });

  it('remove with files on a multi-file torrent deletes its files and its now-empty root, not the label folder', async () => {
    touch('manga/Multi/v01.cbz');
    touch('manga/Multi/sub/v02.cbz');
    await client.remove('bbbb', { deleteFiles: true });
    expect(exists('manga/Multi')).toBe(false);
    expect(exists('manga')).toBe(true);
    // d.erase runs before anything touches disk.
    expect(methods.map((m) => m.method)).toEqual(['d.multicall2', 'f.multicall', 'd.erase']);
  });

  it('multi-file removal keeps the root when it still holds files that are not part of the torrent', async () => {
    touch('manga/Multi/v01.cbz');
    touch('manga/Multi/sub/v02.cbz');
    touch('manga/Multi/notes.txt');
    await client.remove('bbbb', { deleteFiles: true });
    expect(exists('manga/Multi/v01.cbz')).toBe(false);
    expect(exists('manga/Multi/sub')).toBe(false);
    expect(exists('manga/Multi/notes.txt')).toBe(true);
  });

  it('remove with files tolerates already-missing files', async () => {
    touch('manga/Multi/sub/v02.cbz');
    await expect(client.remove('bbbb', { deleteFiles: true })).resolves.toBeUndefined();
    expect(exists('manga/Multi')).toBe(false);
    expect(exists('manga')).toBe(true);
  });

  it('remove without files only erases', async () => {
    touch('manga/Multi/v01.cbz');
    await client.remove('bbbb', { deleteFiles: false });
    expect(methods.map((m) => m.method)).toEqual(['d.erase']);
    expect(exists('manga/Multi/v01.cbz')).toBe(true);
  });

  it('remove without files of a torrent rTorrent no longer knows is a no-op (404 = already gone)', async () => {
    __setRtorrentFetcherForTests(async () => ({
      ok: true,
      status: 200,
      headers: {},
      text: async () =>
        '<methodResponse><fault><value><struct>' +
        '<member><name>faultCode</name><value><int>-500</int></value></member>' +
        '<member><name>faultString</name><value><string>invalid parameters: info-hash not found</string></value></member>' +
        '</struct></value></fault></methodResponse>',
    }));
    await expect(client.remove('9999', { deleteFiles: false })).resolves.toBeUndefined();
  });

  it('remove of a torrent the client no longer has is a no-op', async () => {
    await expect(client.remove('9999', { deleteFiles: true })).resolves.toBeUndefined();
    expect(methods.map((m) => m.method)).toEqual(['d.multicall2']);
  });

  it('paths are mapped through pathMappings before touching disk', async () => {
    expect(client.mapPath('/remote/manga/A.cbz')).toBe(join(root, 'manga/A.cbz'));
    touch('manga/A.cbz');
    await client.remove('aaaa', { deleteFiles: true });
    expect(exists('manga/A.cbz')).toBe(false);
  });

  it('never deletes file paths that escape contentRoot via .. or absolute names', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'bk-rt-outside-'));
    try {
      writeFileSync(join(outside, 'victim'), 'x');
      torrents.push({
        hash: 'evil',
        name: 'Evil',
        label: 'bookkeeprr-manga',
        basePath: '/remote/manga/Evil',
        directory: '/remote/manga/Evil',
        isMultiFile: true,
        files: [
          { path: '../B.cbz', size: 1 },
          { path: 'sub/../../B.cbz', size: 1 },
          { path: join(outside, 'victim'), size: 1 },
          { path: 'ok.cbz', size: 1 },
        ],
      });
      torrents.push({
        hash: 'evil2',
        name: 'Evil2',
        label: 'bookkeeprr-manga',
        basePath: '/remote/manga/x',
        directory: '/remote/manga/Inner',
        isMultiFile: false,
        files: [{ path: '../B.cbz', size: 1 }],
      });
      touch('manga/B.cbz');
      touch('manga/Evil/ok.cbz');
      touch('manga/Inner/keep');
      await client.remove('evil', { deleteFiles: true });
      await client.remove('evil2', { deleteFiles: true });
      expect(exists('manga/B.cbz')).toBe(true);
      expect(existsSync(join(outside, 'victim'))).toBe(true);
      expect(exists('manga/Evil')).toBe(false);
      expect(exists('manga/Inner/keep')).toBe(true);
      expect(exists('manga')).toBe(true);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('never follows a symlinked folder out of contentRoot', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'bk-rt-outside-'));
    try {
      writeFileSync(join(outside, 'victim'), 'x');
      mkdirSync(join(root, 'manga/Evil'), { recursive: true });
      symlinkSync(outside, join(root, 'manga/Evil/link'));
      torrents.push({
        hash: 'evil3',
        name: 'Evil',
        label: 'bookkeeprr-manga',
        basePath: '/remote/manga/Evil',
        directory: '/remote/manga/Evil',
        isMultiFile: true,
        files: [{ path: 'link/victim', size: 1 }],
      });
      await client.remove('evil3', { deleteFiles: true });
      expect(existsSync(join(outside, 'victim'))).toBe(true);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it.skipIf(process.getuid?.() === 0)(
    'rejects listing files it could not delete, after deleting the rest',
    async () => {
      touch('manga/Multi/v01.cbz');
      touch('manga/Multi/sub/v02.cbz');
      // A read-only folder makes unlink of v02.cbz fail with EACCES.
      chmodSync(join(root, 'manga/Multi/sub'), 0o555);
      try {
        const err = await client.remove('bbbb', { deleteFiles: true }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(TorrentClientError);
        expect((err as Error).message).toContain(join(root, 'manga/Multi/sub/v02.cbz'));
        expect(exists('manga/Multi/v01.cbz')).toBe(false);
        expect(exists('manga/Multi/sub/v02.cbz')).toBe(true);
        // The torrent itself was still erased.
        expect(methods.map((m) => m.method)).toContain('d.erase');
      } finally {
        chmodSync(join(root, 'manga/Multi/sub'), 0o755);
      }
    },
  );

  it('refuses to delete anything when the mapped contentRoot is not an absolute, non-root path', async () => {
    torrents.push({
      hash: 'nodir',
      name: 'NoDir',
      label: 'bookkeeprr-manga',
      basePath: '',
      directory: '',
      isMultiFile: true,
      files: [{ path: 'v01.cbz', size: 1 }],
    });
    await expect(client.remove('nodir', { deleteFiles: true })).resolves.toBeUndefined();
    expect(methods.map((m) => m.method)).toContain('d.erase');
  });
});

describe('rTorrent unknown info-hash fault', () => {
  it('surfaces as TorrentClientError with status 404', async () => {
    __setRtorrentFetcherForTests(async () => ({
      ok: true,
      status: 200,
      headers: {},
      text: async () =>
        '<methodResponse><fault><value><struct>' +
        '<member><name>faultCode</name><value><int>-501</int></value></member>' +
        '<member><name>faultString</name><value><string>Could not find info-hash.</string></value></member>' +
        '</struct></value></fault></methodResponse>',
    }));
    const err = await client.files('gone').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TorrentClientError);
    expect((err as TorrentClientError).status).toBe(404);
  });
});
