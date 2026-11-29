import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';
import { adminCookie } from '../../helpers/auth';
import { expectShape } from '../../helpers/assert-spec';
import { queryAuditEvents } from '@/server/db/audit';
import {
  torrentClientSetting,
  type TorrentClientSettings,
} from '@/server/db/settings/torrent-client';
import {
  TorrentClientConflictResponse,
  TorrentClientPutResponse,
  TorrentClientSettingsResponse,
  TorrentClientTestPathResponse,
  TorrentClientTestResponse,
} from '@/server/openapi/schemas/settings';
import type * as TorrentClients from '@/server/torrent-clients';

type TorrentClientsModule = typeof TorrentClients;

const created: { kind: string; settings: TorrentClientSettings }[] = [];
let testFails = false;
/** Hashes the client still holds; null = every requested hash. 'fail' = unreachable. */
let held: Set<string> | null | 'fail' = null;

vi.mock('@/server/torrent-clients', async (importOriginal) => {
  const orig = await importOriginal<TorrentClientsModule>();
  return {
    ...orig,
    createTorrentClient: (settings: TorrentClientSettings, kind: string) => {
      created.push({ kind, settings });
      return {
        kind,
        label: kind,
        remove: async () => {},
        listByHashes: async (hashes: string[]) => {
          if (held === 'fail') throw new Error('unreachable');
          const h = held;
          return hashes.filter((x) => h === null || h.has(x)).map((x) => ({ hash: x }));
        },
        test: async () => {
          if (testFails) throw new Error('refused');
          return { version: '9.9' };
        },
      };
    },
  };
});

const { GET, PUT } = await import('@/app/api/settings/torrent-client/route');
const { POST: testPOST } = await import('@/app/api/torrent-client/test/route');
const { POST: testPathPOST } = await import('@/app/api/torrent-client/test-path/route');
const { POST: aliasTest } = await import('@/app/api/qbt/test-connection/route');
const { GET: qbtGET, PUT: qbtPUT } = await import('@/app/api/settings/qbt/route');

let h: SeedHandle;
let cookie: string;

const BASE: TorrentClientSettings = {
  kind: 'qbittorrent',
  qbittorrent: { host: 'qbt', port: 8080, username: 'u', password: 'qsecret', useHttps: false },
  rtorrent: { url: 'http://rt/RPC2', username: 'ru', password: 'rsecret' },
  downloadDir: '/dl',
  pathMappings: [],
};

function req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  cookie = await adminCookie();
  created.length = 0;
  testFails = false;
  held = null;
  await torrentClientSetting.set(BASE);
});
afterEach(() => h.cleanup());

async function addDownload(ref: string, status: 'downloading' | 'imported') {
  const indexerId = await seedDefaultIndexer();
  const releaseId = await upsertReleaseByGuid({
    indexerId,
    indexerGuid: `g-${ref}`,
    seriesId: null,
    title: 't',
    link: 'm:1',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
  await insertDownload({ releaseId, client: 'qbittorrent', clientRef: ref, status });
}

describe('GET /api/settings/torrent-client', () => {
  it('masks passwords and reports leftoverCount', async () => {
    const res = await GET(req('GET', '/api/settings/torrent-client'));
    expect(res.status).toBe(200);
    const body = await expectShape(
      TorrentClientSettingsResponse,
      res,
      'GET /api/settings/torrent-client',
    );
    expect(body.qbittorrent.password).toBe('****');
    expect(body.rtorrent.password).toBe('****');
    expect(body.leftoverCount).toBe(0);
  });

  it('leftoverCount counts only imported torrents the active client still holds', async () => {
    await addDownload('l1', 'imported');
    await addDownload('l2', 'imported');
    held = new Set(['l2']);
    const res = await GET(req('GET', '/api/settings/torrent-client'));
    expect((await res.json()).leftoverCount).toBe(1);
  });

  it('leftoverCount falls back to the DB count when the client is unreachable', async () => {
    await addDownload('l1', 'imported');
    await addDownload('l2', 'imported');
    held = 'fail';
    const res = await GET(req('GET', '/api/settings/torrent-client'));
    expect(res.status).toBe(200);
    expect((await res.json()).leftoverCount).toBe(2);
  });

  it('returns blank for unset passwords', async () => {
    await torrentClientSetting.set({
      ...BASE,
      qbittorrent: { ...BASE.qbittorrent, password: '' },
    });
    const body = await (await GET(req('GET', '/api/settings/torrent-client'))).json();
    expect(body.qbittorrent.password).toBe('');
  });

  it('accepts a Bearer token for an admin, 403 for a non-admin, 401 anonymous', async () => {
    const admin = await insertUser({
      username: 'bearer-admin',
      passwordHash: await hashPassword('hunter22'),
      role: 'admin',
      mustChangePassword: false,
    });
    const tok = (await issueMobileToken(admin.id)).token;
    const ok = await GET(
      new Request('http://localhost/api/settings/torrent-client', {
        headers: { authorization: `Bearer ${tok}` },
      }),
    );
    expect(ok.status).toBe(200);
    const user = await insertUser({
      username: 'plain',
      passwordHash: await hashPassword('hunter22'),
      role: 'user',
      mustChangePassword: false,
    });
    const utok = (await issueMobileToken(user.id)).token;
    const forbidden = await GET(
      new Request('http://localhost/api/settings/torrent-client', {
        headers: { authorization: `Bearer ${utok}` },
      }),
    );
    expect(forbidden.status).toBe(403);
    const anon = await GET(new Request('http://localhost/api/settings/torrent-client'));
    expect(anon.status).toBe(401);
  });
});

describe('PUT /api/settings/torrent-client', () => {
  it('saves, keeps masked secrets and audits without passwords', async () => {
    const res = await PUT(
      req('PUT', '/api/settings/torrent-client', {
        ...BASE,
        qbittorrent: { ...BASE.qbittorrent, host: 'new', password: '****' },
        rtorrent: { ...BASE.rtorrent, password: 'brand-new-secret' },
      }),
    );
    expect(res.status).toBe(200);
    expect(
      await expectShape(TorrentClientPutResponse, res, 'PUT /api/settings/torrent-client'),
    ).toEqual({
      ok: true,
      cleared: 0,
      clearErrors: [],
    });
    const s = await torrentClientSetting.get();
    expect(s.qbittorrent.host).toBe('new');
    expect(s.qbittorrent.password).toBe('');
    expect(s.rtorrent.password).toBe('brand-new-secret');
    const { rows } = await queryAuditEvents(
      { action: 'settings.update' },
      { limit: 20, offset: 0 },
    );
    const ev = rows[0];
    expect(ev?.targetId).toBe('torrent-client');
    expect(JSON.stringify(ev)).not.toContain('brand-new-secret');
    expect(JSON.stringify(ev)).not.toContain('qsecret');
  });

  it('409 active when the old client has active downloads', async () => {
    await addDownload('a1', 'downloading');
    const res = await PUT(
      req('PUT', '/api/settings/torrent-client', { ...BASE, kind: 'rtorrent' }),
    );
    expect(res.status).toBe(409);
    const body = await expectShape(
      TorrentClientConflictResponse,
      res,
      'PUT /api/settings/torrent-client 409',
    );
    expect(body).toEqual({
      reason: 'active',
      count: 1,
      message:
        '1 torrents still downloading in qBittorrent - wait for them to finish or remove them',
    });
    expect((await torrentClientSetting.get()).kind).toBe('qbittorrent');
  });

  it('409 leftovers, then succeeds with confirmClearOld', async () => {
    await addDownload('l1', 'imported');
    const payload = { ...BASE, kind: 'rtorrent' as const };
    const res = await PUT(req('PUT', '/api/settings/torrent-client', payload));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      reason: 'leftovers',
      count: 1,
      message: 'Switching removes the 1 torrents bookkeeprr added to qBittorrent',
    });
    const ok = await PUT(
      req('PUT', '/api/settings/torrent-client', { ...payload, confirmClearOld: true }),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).cleared).toBe(1);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('400 on invalid body', async () => {
    const res = await PUT(req('PUT', '/api/settings/torrent-client', { kind: 'nope' }));
    expect(res.status).toBe(400);
  });

  it.each(['ftp://rt/RPC2', 'http://user:pw@rt/RPC2', 'rt:5000/RPC2', 'not a url'])(
    '400 for rTorrent url %s (http(s) only, no embedded credentials)',
    async (url) => {
      const res = await PUT(
        req('PUT', '/api/settings/torrent-client', {
          ...BASE,
          rtorrent: { ...BASE.rtorrent, url },
        }),
      );
      expect(res.status).toBe(400);
      expect((await torrentClientSetting.get()).rtorrent.url).toBe('http://rt/RPC2');
    },
  );

  it('400 names the username/password fields for an rTorrent url with userinfo', async () => {
    const res = await PUT(
      req('PUT', '/api/settings/torrent-client', {
        ...BASE,
        rtorrent: { ...BASE.rtorrent, url: 'http://user:pw@rt/RPC2' },
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/username\/password/);
    expect(body.error).not.toContain('pw@');
    expect(body.error.startsWith('[')).toBe(false); // not a raw zod issue dump
  });

  it.each(['admin:pw@qbt', 'admin@qbt'])(
    '400 for a qBittorrent host with userinfo (%s)',
    async (host) => {
      const res = await PUT(
        req('PUT', '/api/settings/torrent-client', {
          ...BASE,
          qbittorrent: { ...BASE.qbittorrent, host },
        }),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(/username\/password/);
      expect((await torrentClientSetting.get()).qbittorrent.host).toBe('qbt');
    },
  );

  it('accepts a blank rTorrent url and an https one', async () => {
    for (const url of ['', 'https://rt.example/RPC2']) {
      const res = await PUT(
        req('PUT', '/api/settings/torrent-client', {
          ...BASE,
          rtorrent: { ...BASE.rtorrent, url },
        }),
      );
      expect(res.status).toBe(200);
      expect((await torrentClientSetting.get()).rtorrent.url).toBe(url);
    }
  });

  it.each([
    [{ remote: 'downloads', local: '/media/downloads' }],
    [{ remote: '/downloads', local: 'media/downloads' }],
  ])('400 for a path mapping that is not absolute (%o)', async (mapping) => {
    const res = await PUT(
      req('PUT', '/api/settings/torrent-client', { ...BASE, pathMappings: [mapping] }),
    );
    expect(res.status).toBe(400);
    expect((await torrentClientSetting.get()).pathMappings).toEqual([]);
  });
});

describe('POST /api/torrent-client/test', () => {
  const qbtBody = { kind: 'qbittorrent', host: 'qbt', port: 8080, username: 'u', useHttps: false };

  it('falls back to the stored password for the stored host', async () => {
    const res = await testPOST(
      req('POST', '/api/torrent-client/test', { ...qbtBody, password: '' }),
    );
    expect(res.status).toBe(200);
    expect(
      await expectShape(TorrentClientTestResponse, res, 'POST /api/torrent-client/test'),
    ).toEqual({
      ok: true,
      version: '9.9',
    });
    expect(created[0]!.kind).toBe('qbittorrent');
    expect(created[0]!.settings.qbittorrent.password).toBe('qsecret');
  });

  it('treats the mask as blank', async () => {
    await testPOST(req('POST', '/api/torrent-client/test', { ...qbtBody, password: '****' }));
    expect(created[0]!.settings.qbittorrent.password).toBe('qsecret');
  });

  it('400 when the host differs and no credential is supplied', async () => {
    const res = await testPOST(
      req('POST', '/api/torrent-client/test', { ...qbtBody, host: 'other' }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Supply the credential to test a different host');
    expect(created).toHaveLength(0);
  });

  it('400 when only the port or scheme differs', async () => {
    const port = await testPOST(
      req('POST', '/api/torrent-client/test', { ...qbtBody, port: 9999, password: '' }),
    );
    expect(port.status).toBe(400);
    await torrentClientSetting.set({
      ...BASE,
      qbittorrent: { ...BASE.qbittorrent, useHttps: true },
    });
    const scheme = await testPOST(
      req('POST', '/api/torrent-client/test', { ...qbtBody, useHttps: false, password: '' }),
    );
    expect(scheme.status).toBe(400);
    expect(created).toHaveLength(0);
  });

  it('uses a supplied password for a different host', async () => {
    const res = await testPOST(
      req('POST', '/api/torrent-client/test', { ...qbtBody, host: 'other', password: 'typed' }),
    );
    expect(res.status).toBe(200);
    expect(created[0]!.settings.qbittorrent.host).toBe('other');
    expect(created[0]!.settings.qbittorrent.password).toBe('typed');
  });

  it('rtorrent: fallback by url, 400 for a different url', async () => {
    const rt = { kind: 'rtorrent', url: 'http://rt/RPC2', username: 'ru' };
    const ok = await testPOST(req('POST', '/api/torrent-client/test', rt));
    expect(ok.status).toBe(200);
    expect(created[0]!.kind).toBe('rtorrent');
    expect(created[0]!.settings.rtorrent.password).toBe('rsecret');
    const bad = await testPOST(
      req('POST', '/api/torrent-client/test', { ...rt, url: 'http://elsewhere/RPC2' }),
    );
    expect(bad.status).toBe(400);
  });

  it('502 with the error when the client rejects', async () => {
    testFails = true;
    const res = await testPOST(
      req('POST', '/api/torrent-client/test', { ...qbtBody, password: '' }),
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, error: 'refused' });
  });
});

describe('POST /api/torrent-client/test validation', () => {
  it('400 for an rTorrent url with embedded credentials', async () => {
    const res = await testPOST(
      req('POST', '/api/torrent-client/test', {
        kind: 'rtorrent',
        url: 'http://u:p@rt/RPC2',
        username: '',
        password: 'x',
      }),
    );
    expect(res.status).toBe(400);
    expect(created).toEqual([]);
  });
});

describe('qBittorrent host userinfo on test and the qbt alias', () => {
  it('POST /api/torrent-client/test 400s a host with userinfo', async () => {
    const res = await testPOST(
      req('POST', '/api/torrent-client/test', {
        kind: 'qbittorrent',
        host: 'u:p@qbt',
        port: 8080,
        username: '',
        password: 'x',
        useHttps: false,
      }),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/username\/password/);
    expect(created).toEqual([]);
  });

  it('PUT /api/settings/qbt and POST /api/qbt/test-connection 400 a host with userinfo', async () => {
    const body = { host: 'u:p@qbt', port: 8080, username: '', password: 'x', useHttps: false };
    const put = await qbtPUT(req('PUT', '/api/settings/qbt', body));
    expect(put.status).toBe(400);
    expect(((await put.json()) as { error: string }).error).toMatch(/username\/password/);
    expect((await torrentClientSetting.get()).qbittorrent.host).toBe('qbt');
    const test = await aliasTest(req('POST', '/api/qbt/test-connection', body));
    expect(test.status).toBe(400);
  });
});

describe('POST /api/torrent-client/test-path', () => {
  it('400 for supplied mappings that are not absolute', async () => {
    const res = await testPathPOST(
      req('POST', '/api/torrent-client/test-path', {
        path: '/a/b',
        pathMappings: [{ remote: 'a', local: '/x' }],
      }),
    );
    expect(res.status).toBe(400);
  });

  it('maps the path with stored mappings and checks existence', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tc-path-'));
    mkdirSync(join(dir, 'sub'));
    try {
      await torrentClientSetting.set({
        ...BASE,
        pathMappings: [{ remote: '/remote', local: dir }],
      });
      const res = await testPathPOST(
        req('POST', '/api/torrent-client/test-path', { path: '/remote/sub' }),
      );
      const body = await expectShape(
        TorrentClientTestPathResponse,
        res,
        'POST /api/torrent-client/test-path',
      );
      expect(body).toEqual({ mapped: join(dir, 'sub'), exists: true });
      const missing = await (
        await testPathPOST(req('POST', '/api/torrent-client/test-path', { path: '/remote/nope' }))
      ).json();
      expect(missing.exists).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses supplied mappings over stored ones', async () => {
    const res = await testPathPOST(
      req('POST', '/api/torrent-client/test-path', {
        path: '/a/b',
        pathMappings: [{ remote: '/a', local: '/definitely-missing-xyz' }],
      }),
    );
    expect(await res.json()).toEqual({ mapped: '/definitely-missing-xyz/b', exists: false });
  });
});

describe('deprecated qbt alias', () => {
  it('PUT clears a blank password when the host changed, keeps it otherwise', async () => {
    await qbtPUT(
      req('PUT', '/api/settings/qbt', {
        host: 'other',
        port: 8080,
        username: 'u',
        password: '',
        useHttps: false,
      }),
    );
    expect((await torrentClientSetting.get()).qbittorrent.password).toBe('');
    await torrentClientSetting.set(BASE);
    await qbtPUT(
      req('PUT', '/api/settings/qbt', {
        host: 'qbt',
        port: 8080,
        username: 'u2',
        password: '',
        useHttps: false,
      }),
    );
    expect((await torrentClientSetting.get()).qbittorrent.password).toBe('qsecret');
  });

  it('test-connection refuses the stored password for a different host', async () => {
    const res = await aliasTest(
      req('POST', '/api/qbt/test-connection', {
        host: 'evil',
        port: 8080,
        username: 'u',
        password: '',
        useHttps: false,
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Supply the credential to test a different host');
  });

  const qbt = { host: 'h', port: 9091, username: 'x', password: 'pw', useHttps: false };

  it('GET reads the qbittorrent block', async () => {
    const body = await (await qbtGET()).json();
    expect(body.host).toBe('qbt');
    expect(body.password).toBe('****');
  });

  it('PUT on a fresh install sets kind qbittorrent', async () => {
    await torrentClientSetting.set({
      ...BASE,
      kind: null,
      qbittorrent: { ...BASE.qbittorrent, host: '', username: '' },
    });
    const res = await qbtPUT(req('PUT', '/api/settings/qbt', qbt));
    expect(res.status).toBe(200);
    const s = await torrentClientSetting.get();
    expect(s.kind).toBe('qbittorrent');
    expect(s.qbittorrent.host).toBe('h');
  });

  it('PUT on an rTorrent install leaves kind rtorrent', async () => {
    await torrentClientSetting.set({ ...BASE, kind: 'rtorrent' });
    const res = await qbtPUT(req('PUT', '/api/settings/qbt', qbt));
    expect(res.status).toBe(200);
    const s = await torrentClientSetting.get();
    expect(s.kind).toBe('rtorrent');
    expect(s.qbittorrent.host).toBe('h');
  });
});
