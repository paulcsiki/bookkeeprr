import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { getDb } from '@/server/db/client';
import { downloads } from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import {
  __resetRtorrentForTests,
  __setRtorrentFetcherForTests,
} from '@/server/integrations/rtorrent/client';
import { __resetTorrentClientForTests, __setTorrentClientForTests } from '@/server/torrent-clients';
import { GET } from '@/app/api/downloads/route';
import { POST as pausePost } from '@/app/api/downloads/[hash]/pause/route';
import { POST as resumePost } from '@/app/api/downloads/[hash]/resume/route';
import { POST as pauseAllPost } from '@/app/api/downloads/pause-all/route';
import { expectShape } from '../../helpers/assert-spec';
import { DownloadsListResponse } from '@/server/openapi/schemas/downloads';

let h: SeedHandle;
let methods: { method: string; params: string[] }[];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const val = (v: string | number | unknown[]): string =>
  typeof v === 'string'
    ? `<value><string>${esc(v)}</string></value>`
    : typeof v === 'number'
      ? `<value><i8>${v}</i8></value>`
      : `<value><array><data>${v.map((x) => val(x as string)).join('')}</data></array></value>`;

// d.multicall2 row order: hash, name, label, size, completed, downRate, complete,
// state, isActive, ?, message, basePath, directory, started, finished, ratio, multi.
function row(
  hash: string,
  label: string,
  over: { complete?: number; state?: number; active?: number } = {},
) {
  return [
    hash.toUpperCase(),
    'T',
    label,
    1000,
    500,
    2048,
    over.complete ?? 0,
    over.state ?? 1,
    over.active ?? 1,
    0,
    '',
    '/dl/T',
    '/dl/T',
    0,
    0,
    0,
    0,
  ];
}

function installRtorrent(rows: (string | number)[][]) {
  methods = [];
  __setRtorrentFetcherForTests(async (_url, init) => {
    const body = String(init?.body ?? '');
    const method = /<methodName>([^<]+)<\/methodName>/.exec(body)![1]!;
    const params = [...body.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]!);
    methods.push({ method, params });
    const v = method === 'd.multicall2' ? rows : method === 'system.client_version' ? '0.9.8' : 0;
    return {
      ok: true,
      status: 200,
      headers: {},
      text: async () =>
        `<methodResponse><params><param>${val(v)}</param></params></methodResponse>`,
    };
  });
}

async function adminCookie(): Promise<string> {
  const admin = await insertUser({
    username: 'admin-rt',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

const post = (path: string, cookie: string) =>
  new Request(`http://localhost${path}`, { method: 'POST', headers: { cookie } });
const PARAMS = (hash: string) => ({ params: Promise.resolve({ hash }) });

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
  __resetRtorrentForTests();
  __resetTorrentClientForTests();
  await torrentClientSetting.set({
    kind: 'rtorrent',
    qbittorrent: { host: '', port: 8080, username: '', password: '', useHttps: false },
    rtorrent: { url: 'http://rt:5000/RPC2', username: '', password: '' },
    downloadDir: '',
    pathMappings: [],
  });
});
afterEach(() => {
  h.cleanup();
  __resetRtorrentForTests();
  __resetTorrentClientForTests();
});

async function seedRtDownload(
  ref: string,
  guid: string,
  status: 'downloading' = 'downloading',
  client: 'rtorrent' | 'qbittorrent' = 'rtorrent',
) {
  const releaseId = await upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: guid,
    seriesId: h.seriesId,
    title: guid,
    link: `m:${guid}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
  await insertDownload({ releaseId, client, clientRef: ref, status });
}

describe('downloads routes with rTorrent active', () => {
  it('GET names rTorrent in clients.torrent when it is the active client', async () => {
    await seedRtDownload('aaaa', 'g-status');
    installRtorrent([row('aaaa', 'bookkeeprr-manga')]);
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = (await res.json()) as { clients: { torrent: unknown } };
    expect(body.clients.torrent).toEqual({ client: 'rtorrent', state: 'ok', error: null });
  });

  it('GET merges rTorrent live stats with seeds null', async () => {
    await seedRtDownload('aaaa', 'g-a');
    installRtorrent([row('aaaa', 'bookkeeprr-manga')]);
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const d = (await res.json()).downloads[0];
    expect(d.client).toBe('rtorrent');
    expect(d.progress).toBe(0.5);
    expect(d.downloadSpeed).toBe(2048);
    expect(d.sizeBytes).toBe(1000);
    expect(d.seeds).toBeNull();
    expect(d.paused).toBe(false);
  });

  it("GET does not give a previous client's row the active client's live stats", async () => {
    // A row left over from qBittorrent (before the switch) whose torrent hash
    // rTorrent also holds: the stats belong to the rTorrent torrent only.
    await seedRtDownload('cccc', 'g-old', 'downloading', 'qbittorrent');
    installRtorrent([row('cccc', 'bookkeeprr-manga')]);
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const d = (await res.json()).downloads[0];
    expect(d.client).toBe('qbittorrent');
    expect(d.progress).toBeNull();
    expect(d.downloadSpeed).toBeNull();
    expect(d.sizeBytes).toBeNull();
    expect(d.paused).toBe(false);
  });

  it("GET falls back to the watcher's stored progress for a previous client's row", async () => {
    await seedRtDownload('eeee', 'g-old3', 'downloading', 'qbittorrent');
    await getDb().update(downloads).set({ progress: 0.3 }).where(eq(downloads.clientRef, 'eeee'));
    installRtorrent([row('eeee', 'bookkeeprr-manga')]);
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const d = (await res.json()).downloads[0];
    expect(d.progress).toBe(0.3);
    expect(d.downloadSpeed).toBeNull();
  });

  it("GET falls back to the watcher's stored progress when the client is unreachable", async () => {
    await seedRtDownload('ffff', 'g-down');
    await getDb().update(downloads).set({ progress: 0.4 }).where(eq(downloads.clientRef, 'ffff'));
    __setRtorrentFetcherForTests(async () => {
      throw new Error('ECONNREFUSED');
    });
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const d = (await res.json()).downloads[0];
    expect(d.progress).toBe(0.4);
    expect(d.downloadSpeed).toBeNull();
    expect(d.paused).toBe(false);
  });

  it('GET does not query the active client when only inactive-client rows are live', async () => {
    await seedRtDownload('dddd', 'g-old2', 'downloading', 'qbittorrent');
    installRtorrent([]);
    await GET();
    expect(methods.map((m) => m.method)).not.toContain('d.multicall2');
  });

  it('GET flags a stopped rTorrent download as paused', async () => {
    await seedRtDownload('bbbb', 'g-b');
    installRtorrent([row('bbbb', 'bookkeeprr-manga', { state: 0, active: 0 })]);
    const d = (await (await GET()).json()).downloads[0];
    expect(d.paused).toBe(true);
  });

  it('pause and resume call d.stop / d.start', async () => {
    installRtorrent([]);
    const cookie = await adminCookie();
    expect(
      (await pausePost(post('/api/downloads/abcd/pause', cookie), PARAMS('abcd'))).status,
    ).toBe(200);
    expect(
      (await resumePost(post('/api/downloads/abcd/resume', cookie), PARAMS('abcd'))).status,
    ).toBe(200);
    const names = methods.map((m) => m.method);
    expect(names).toContain('d.stop');
    expect(names).toContain('d.start');
  });

  it('pause-all stops only torrents with a bookkeeprr category label', async () => {
    installRtorrent([
      row('aaaa', 'bookkeeprr-manga'),
      row('bbbb', 'bookkeeprr-ebook'),
      row('cccc', 'linux'),
    ]);
    const res = await pauseAllPost(post('/api/downloads/pause-all', await adminCookie()));
    expect(res.status).toBe(200);
    const stopped = methods.filter((m) => m.method === 'd.stop').map((m) => m.params[0]);
    expect(stopped.sort()).toEqual(['AAAA', 'BBBB']);
  });

  it('returns 502 "no torrent client configured" when none is active', async () => {
    __setTorrentClientForTests(null);
    const cookie = await adminCookie();
    const res = await pausePost(post('/api/downloads/abcd/pause', cookie), PARAMS('abcd'));
    expect(res.status).toBe(502);
    expect((await res.json()).message).toBe('no torrent client configured');
    const all = await pauseAllPost(post('/api/downloads/pause-all', cookie));
    expect(all.status).toBe(502);
  });
});
