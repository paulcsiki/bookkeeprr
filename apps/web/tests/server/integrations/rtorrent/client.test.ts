import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetRtorrentForTests,
  __setRtorrentFetcherForTests,
  mapRtorrentStatus,
  rtorrentAdd,
  rtorrentErase,
  rtorrentFiles,
  rtorrentList,
  rtorrentStart,
  rtorrentStop,
  rtorrentTestConnection,
  RtorrentError,
  type RtorrentConnection,
  type RtorrentTorrent,
} from '@/server/integrations/rtorrent/client';

const CFG: RtorrentConnection = { url: 'http://rt:5000/RPC2', username: 'u', password: 'p' };

type Req = {
  url: string;
  init: { method?: string; headers?: Record<string, string>; body?: BodyInit };
};
let reqs: Req[];

function respond(body: string, status = 200) {
  reqs = [];
  __setRtorrentFetcherForTests(async (url, init) => {
    reqs.push({ url, init: init ?? {} });
    return { ok: status >= 200 && status < 300, status, headers: {}, text: async () => body };
  });
}
const str = (s: string) =>
  `<methodResponse><params><param><value><string>${s}</string></value></param></params></methodResponse>`;
const ok = `<methodResponse><params><param><value><i4>0</i4></value></param></params></methodResponse>`;
const body = () => String(reqs[0]!.init.body);

beforeEach(() => {
  __resetRtorrentForTests();
  reqs = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('transport', () => {
  it('sends Basic auth when a username is set and POSTs text/xml to the full URL', async () => {
    respond(str('0.9.8'));
    await rtorrentTestConnection(CFG);
    expect(reqs[0]!.url).toBe('http://rt:5000/RPC2');
    expect(reqs[0]!.init.method).toBe('POST');
    expect(reqs[0]!.init.headers!.authorization).toBe(
      'Basic ' + Buffer.from('u:p').toString('base64'),
    );
    expect(reqs[0]!.init.headers!['content-type']).toBe('text/xml');
  });

  it('omits Authorization when username is blank', async () => {
    respond(str('0.9.8'));
    await rtorrentTestConnection({ ...CFG, username: '' });
    expect(reqs[0]!.init.headers!.authorization).toBeUndefined();
  });

  it('testConnection returns the client and libtorrent versions', async () => {
    reqs = [];
    __setRtorrentFetcherForTests(async (url, init) => {
      reqs.push({ url, init: init ?? {} });
      const b = String(init?.body ?? '');
      const v = b.includes('system.library_version') ? '0.13.8' : '0.9.8';
      return { ok: true, status: 200, headers: {}, text: async () => str(v) };
    });
    expect(await rtorrentTestConnection(CFG)).toEqual({ version: '0.9.8 (libtorrent 0.13.8)' });
    expect(String(reqs[0]!.init.body)).toContain('system.client_version');
    expect(String(reqs[1]!.init.body)).toContain('system.library_version');
  });

  it('testConnection still succeeds with only the client version when library_version fails', async () => {
    reqs = [];
    __setRtorrentFetcherForTests(async (url, init) => {
      reqs.push({ url, init: init ?? {} });
      const b = String(init?.body ?? '');
      if (b.includes('system.library_version')) {
        return { ok: false, status: 500, headers: {}, text: async () => '' };
      }
      return { ok: true, status: 200, headers: {}, text: async () => str('0.9.8') };
    });
    expect(await rtorrentTestConnection(CFG)).toEqual({ version: '0.9.8' });
  });

  it('maps the rTorrent 0.16 unknown info-hash fault to status 404', async () => {
    respond(
      `<methodResponse><fault><value><struct><member><name>faultCode</name><value><i4>-500</i4></value></member><member><name>faultString</name><value><string>invalid parameters: info-hash not found</string></value></member></struct></value></fault></methodResponse>`,
    );
    const err = await rtorrentErase(CFG, 'abc').catch((e) => e);
    expect(err).toBeInstanceOf(RtorrentError);
    expect(err.status).toBe(404);
  });

  it('maps HTTP 401 to RtorrentError with status 401 and a readable message', async () => {
    respond('nope', 401);
    const err = await rtorrentTestConnection(CFG).catch((e) => e);
    expect(err).toBeInstanceOf(RtorrentError);
    expect(err.status).toBe(401);
    expect(err.message).toContain('authentication failed');
  });

  it('wraps an XML-RPC fault in RtorrentError', async () => {
    respond(
      `<methodResponse><fault><value><struct><member><name>faultCode</name><value><i4>-501</i4></value></member><member><name>faultString</name><value><string>boom</string></value></member></struct></value></fault></methodResponse>`,
    );
    const err = await rtorrentTestConnection(CFG).catch((e) => e);
    expect(err).toBeInstanceOf(RtorrentError);
    expect(err.message).toContain('boom');
  });

  it('times out after 15000ms with RtorrentError', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_u: string, init: { signal: AbortSignal }) =>
        new Promise((_res, rej) => {
          init.signal.addEventListener('abort', () => {
            const e = new Error('aborted');
            e.name = 'AbortError';
            rej(e);
          });
        }),
    );
    const p = rtorrentTestConnection(CFG).catch((e) => e);
    await vi.advanceTimersByTimeAsync(15_000);
    const err = await p;
    expect(err).toBeInstanceOf(RtorrentError);
    expect(err.message).toContain('15000ms');
  });
});

describe('add', () => {
  it('with bytes uses load.raw_start, sets label, and directory only when given', async () => {
    respond(ok);
    const buf = Buffer.from('torrentbytes');
    await rtorrentAdd(CFG, { torrentFile: buf, label: 'manga' });
    expect(body()).toContain('load.raw_start');
    expect(body()).toContain(`<base64>${buf.toString('base64')}</base64>`);
    expect(body()).toContain('d.custom1.set="manga"');
    expect(body()).not.toContain('d.directory.set');
    respond(ok);
    await rtorrentAdd(CFG, { torrentFile: buf, label: 'manga', directory: '/dl/x' });
    expect(body()).toContain('d.directory.set="/dl/x"');
  });

  it('quotes label and directory so commas, quotes and backslashes survive', async () => {
    respond(ok);
    await rtorrentAdd(CFG, {
      url: 'magnet:?xt=urn:btih:abc',
      label: 'a,b',
      directory: '/dl/a,b/q"t\\x',
    });
    expect(body()).toContain('d.custom1.set="a,b"');
    expect(body()).toContain('d.directory.set="/dl/a,b/q\\"t\\\\x"');
  });

  it('with a magnet uses load.start', async () => {
    respond(ok);
    await rtorrentAdd(CFG, { url: 'magnet:?xt=urn:btih:abc', label: 'comic' });
    expect(body()).toContain('<methodName>load.start</methodName>');
    expect(body()).toContain('magnet:?xt=urn:btih:abc');
  });
});

describe('list and files', () => {
  it('lowercases hashes, divides ratio by 1000, nulls zero timestamps, sends isMultiFile', async () => {
    const row = (vals: string) => `<value><array><data>${vals}</data></array></value>`;
    const s = (v: string) => `<value><string>${v}</string></value>`;
    const i = (v: number) => `<value><i8>${v}</i8></value>`;
    const r1 = row(
      [
        s('ABCDEF'),
        s('Name'),
        s('manga'),
        i(100),
        i(50),
        i(7),
        i(0),
        i(1),
        i(1),
        i(0),
        s(''),
        s('/d/Name'),
        s('/d'),
        i(1700000000),
        i(0),
        i(1500),
        i(1),
        i(1),
      ].join(''),
    );
    respond(
      `<methodResponse><params><param><value><array><data>${r1}</data></array></value></param></params></methodResponse>`,
    );
    const out = await rtorrentList(CFG);
    expect(out).toEqual([
      {
        hash: 'abcdef',
        name: 'Name',
        label: 'manga',
        sizeBytes: 100,
        completedBytes: 50,
        downRate: 7,
        complete: false,
        state: 1,
        isActive: true,
        hashing: 0,
        message: '',
        basePath: '/d/Name',
        directory: '/d',
        startedAt: 1700000000,
        finishedAt: null,
        ratio: 1.5,
        isMultiFile: true,
        isMeta: true,
      },
    ]);
    expect(body()).toContain('d.multicall2');
    expect(body()).toContain('<string>main</string>');
    expect(body()).toContain('d.is_multi_file=');
    expect(body()).toContain('d.is_meta=');
  });

  it('files uppercases the hash on the wire', async () => {
    respond(
      `<methodResponse><params><param><value><array><data><value><array><data><value><string>a/b.cbz</string></value><value><i8>9</i8></value></data></array></value></data></array></value></param></params></methodResponse>`,
    );
    const out = await rtorrentFiles(CFG, 'abc123');
    expect(out).toEqual([{ path: 'a/b.cbz', sizeBytes: 9 }]);
    expect(body()).toContain('<string>ABC123</string>');
    expect(body()).toContain('f.multicall');
    expect(body()).toContain('f.priority=');
  });

  it('files leaves out deselected (priority 0) files', async () => {
    const f = (p: string, size: number, prio: number) =>
      `<value><array><data><value><string>${p}</string></value><value><i8>${size}</i8></value><value><i8>${prio}</i8></value></data></array></value>`;
    respond(
      `<methodResponse><params><param><value><array><data>${f('v01.cbz', 9, 1)}${f('extras.nfo', 3, 0)}${f('v02.cbz', 8, 2)}</data></array></value></param></params></methodResponse>`,
    );
    expect(await rtorrentFiles(CFG, 'abc')).toEqual([
      { path: 'v01.cbz', sizeBytes: 9 },
      { path: 'v02.cbz', sizeBytes: 8 },
    ]);
    // A file delete still covers deselected files.
    expect(await rtorrentFiles(CFG, 'abc', { includeDeselected: true })).toHaveLength(3);
  });

  it('stop, start and erase send the matching methods with an uppercase hash', async () => {
    for (const [fn, m] of [
      [rtorrentStop, 'd.stop'],
      [rtorrentStart, 'd.start'],
      [rtorrentErase, 'd.erase'],
    ] as const) {
      respond(ok);
      await fn(CFG, 'abc');
      expect(body()).toContain(`<methodName>${m}</methodName>`);
      expect(body()).toContain('<string>ABC</string>');
    }
  });
});

describe('start', () => {
  it('sends d.start then d.resume, so a torrent paused with d.pause (ruTorrent Pause) also resumes', async () => {
    respond(ok);
    await rtorrentStart(CFG, 'abc');
    expect(reqs.map((r) => /<methodName>([^<]+)</.exec(String(r.init.body))![1])).toEqual([
      'd.start',
      'd.resume',
    ]);
    expect(String(reqs[1]!.init.body)).toContain('<string>ABC</string>');
  });
});

describe('mapRtorrentStatus', () => {
  const base: RtorrentTorrent = {
    hash: 'a',
    name: 'n',
    label: '',
    sizeBytes: 100,
    completedBytes: 10,
    downRate: 0,
    complete: false,
    state: 1,
    isActive: true,
    hashing: 0,
    message: '',
    basePath: '',
    directory: '',
    startedAt: null,
    finishedAt: null,
    ratio: 0,
    isMultiFile: false,
    isMeta: false,
  };
  it('started but not active (ruTorrent Pause / d.pause), incomplete -> paused', () => {
    expect(mapRtorrentStatus({ ...base, state: 1, isActive: false })).toBe('paused');
  });
  it('started and active, incomplete -> downloading', () => {
    expect(mapRtorrentStatus({ ...base, state: 1, isActive: true })).toBe('downloading');
  });
  it('magnet metadata phase (d.is_meta=1) -> downloading, never completed', () => {
    const meta = { ...base, isMeta: true, sizeBytes: 1, completedBytes: 0 };
    expect(mapRtorrentStatus(meta)).toBe('downloading');
    expect(mapRtorrentStatus({ ...meta, complete: true, completedBytes: 1 })).toBe('downloading');
  });
  it('complete=1 -> completed even when state=0', () => {
    expect(mapRtorrentStatus({ ...base, complete: true, state: 0 })).toBe('completed');
  });
  it('state=0, incomplete -> paused', () => {
    expect(mapRtorrentStatus({ ...base, state: 0 })).toBe('paused');
  });
  it('hashing failure message -> failed', () => {
    expect(
      mapRtorrentStatus({ ...base, message: 'Hash check on download completion found bad chunks' }),
    ).toBe('failed');
  });
  it('tracker message alone -> downloading', () => {
    expect(
      mapRtorrentStatus({ ...base, state: 1, message: 'Tracker: [Timeout was reached]' }),
    ).toBe('downloading');
  });
  it('completedBytes >= sizeBytes > 0 -> completed', () => {
    expect(mapRtorrentStatus({ ...base, completedBytes: 100 })).toBe('completed');
  });
});
