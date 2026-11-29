import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { getDownloadClient } from '@/server/download-clients';
import { getDownload, insertDownload } from '@/server/db/downloads';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { defineSetting } from '@/server/db/settings';
import { QbtConnectionSchema } from '@/server/db/settings/qbt';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import type { DownloadRow } from '@/server/db/schema';
import {
  __resetTorrentClientForTests,
  __setTorrentClientForTests,
  type TorrentClient,
  type TorrentClientKind,
  type TorrentInfo,
} from '@/server/torrent-clients';
import {
  __resetQbtForTests,
  __setQbtFetcherForTests,
} from '@/server/integrations/qbittorrent/client';

let h: SeedHandle;
let localRoot: string;
let releaseId: number;

const CATEGORY = 'bookkeeprr-manga';

function info(over: Partial<TorrentInfo> = {}): TorrentInfo {
  return {
    hash: 'abc123',
    name: 'X',
    category: CATEGORY,
    status: 'downloading',
    progress: 0.5,
    sizeBytes: 1000,
    completedBytes: 500,
    downloadSpeed: 42,
    eta: 10,
    seeds: 3,
    addedAt: null,
    contentRoot: '/data/torrents/manga/X',
    ratio: 0,
    seedingSeconds: null,
    rawState: 'leeching',
    ...over,
  };
}

function fakeClient(
  kind: TorrentClientKind,
  torrents: TorrentInfo[],
  opts: { mapTo?: string; files?: { name: string; size: number }[] } = {},
): TorrentClient & { removed: { hash: string; deleteFiles: boolean }[] } {
  const removed: { hash: string; deleteFiles: boolean }[] = [];
  return {
    kind,
    label: kind === 'rtorrent' ? 'rTorrent' : 'qBittorrent',
    removed,
    test: async () => ({ version: '1' }),
    add: async () => {},
    listByCategory: async (cat) => torrents.filter((t) => t.category === cat),
    listByHashes: async (hs) => torrents.filter((t) => hs.includes(t.hash)),
    files: async () => opts.files ?? [{ name: 'v01.cbz', size: 10 }],
    pause: async () => {},
    resume: async () => {},
    pauseAll: async () => {},
    remove: async (hash, o) => {
      removed.push({ hash, deleteFiles: o.deleteFiles });
    },
    mapPath: (p) => p.replace(/^\/data\/torrents/, opts.mapTo ?? '/media/downloads'),
  };
}

async function setActiveKind(kind: TorrentClientKind | null): Promise<void> {
  const cur = await torrentClientSetting.get();
  await torrentClientSetting.set({
    ...cur,
    kind,
    qbittorrent: { host: 'qbt', port: 8080, username: 'u', password: 'p', useHttps: false },
    rtorrent: { url: 'http://rt.local/RPC2', username: '', password: '' },
  });
}

async function row(client: TorrentClientKind, ref = 'abc123'): Promise<DownloadRow> {
  const id = await insertDownload({ releaseId, client, clientRef: ref, status: 'downloading' });
  const d = await getDownload(id);
  if (!d) throw new Error('no row');
  return d;
}

beforeEach(async () => {
  h = await seedDb();
  localRoot = mkdtempSync(join(tmpdir(), 'bk-torrent-dc-'));
  releaseId = await upsertReleaseByGuid({
    indexerId: h.indexerId,
    indexerGuid: 'g-torrent-dc',
    seriesId: h.seriesId,
    title: 't',
    link: 'magnet:?xt=urn:btih:abc123',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
    groupName: 'Group',
  });
});

afterEach(() => {
  __resetTorrentClientForTests();
  __resetQbtForTests();
  rmSync(localRoot, { recursive: true, force: true });
  h.cleanup();
});

describe('torrent download client', () => {
  it('registry returns a torrent download client for rtorrent and qbittorrent', () => {
    expect(getDownloadClient('rtorrent').kind).toBe('rtorrent');
    expect(getDownloadClient('qbittorrent').kind).toBe('qbittorrent');
  });

  it('isConfigured is false for the inactive torrent kind', async () => {
    await setActiveKind('rtorrent');
    expect(await getDownloadClient('rtorrent').isConfigured()).toBe(true);
    expect(await getDownloadClient('qbittorrent').isConfigured()).toBe(false);
    await setActiveKind(null);
    expect(await getDownloadClient('rtorrent').isConfigured()).toBe(false);
  });

  it('poll maps TorrentInfo to ClientStatus (paused flag, failed error "<kind>-state:<raw>")', async () => {
    __setTorrentClientForTests(
      fakeClient('rtorrent', [
        info({ hash: 'aaa', status: 'paused', rawState: 'stopped' }),
        info({ hash: 'bbb', status: 'failed', rawState: 'hash-failed' }),
        info({ hash: 'ccc', status: 'completed', progress: 1, completedBytes: 1000 }),
      ]),
    );
    const rows = [
      await row('rtorrent', 'AAA'),
      await row('rtorrent', 'bbb'),
      await row('rtorrent', 'ccc'),
      await row('rtorrent', 'ddd'),
    ];
    const st = await getDownloadClient('rtorrent').poll(rows);
    expect(st[0]).toMatchObject({
      ref: 'AAA',
      status: 'downloading',
      paused: true,
      bytesDownloaded: 500,
      progress: 0.5,
      speed: 42,
      rawState: 'stopped',
    });
    expect(st[1]).toMatchObject({
      ref: 'bbb',
      status: 'failed',
      error: 'rtorrent-state:hash-failed',
    });
    expect(st[1]).not.toHaveProperty('paused');
    expect(st[2]).toMatchObject({ ref: 'ccc', status: 'completed', bytesDownloaded: 1000 });
    expect(st[3]).toEqual({ ref: 'ddd', status: 'missing' });
  });

  it('qbittorrent failed polls keep the qbt-state:<raw> error', async () => {
    __setTorrentClientForTests(
      fakeClient('qbittorrent', [info({ status: 'failed', rawState: 'error' })]),
    );
    const st = await getDownloadClient('qbittorrent').poll([await row('qbittorrent')]);
    expect(st[0]).toMatchObject({ status: 'failed', error: 'qbt-state:error' });
  });

  it('remove goes through the active torrent client', async () => {
    const c = fakeClient('rtorrent', []);
    __setTorrentClientForTests(c);
    await getDownloadClient('rtorrent').remove('abc123', { deleteFiles: true });
    expect(c.removed).toEqual([{ hash: 'abc123', deleteFiles: true }]);
  });

  it('fetchPayload maps contentRoot through path mappings', async () => {
    mkdirSync(join(localRoot, 'manga', 'X'), { recursive: true });
    writeFileSync(join(localRoot, 'manga', 'X', 'v01.cbz'), 'x');
    __setTorrentClientForTests(fakeClient('rtorrent', [info()], { mapTo: localRoot }));
    const p = await getDownloadClient('rtorrent').fetchPayload(await row('rtorrent'));
    expect(p).toEqual({
      kind: 'ready',
      rootDir: join(localRoot, 'manga', 'X'),
      files: [{ name: 'v01.cbz', size: 10 }],
    });
  });

  it('fetchPayload returns not-ready naming both paths when the mapped root is missing', async () => {
    __setTorrentClientForTests(fakeClient('rtorrent', [info()]));
    const p = await getDownloadClient('rtorrent').fetchPayload(await row('rtorrent'));
    expect(p).toEqual({
      kind: 'not-ready',
      reason: expect.stringMatching(/\/data\/torrents\/manga\/X.*\/media\/downloads\/manga\/X/),
    });
    expect(p.kind === 'not-ready' && p.reason).toBe(
      "files-not-ready: rTorrent reports /data/torrents/manga/X but /media/downloads/manga/X doesn't exist - check path mappings",
    );
  });

  it('fetchPayload returns not-ready when a file is missing under an existing root', async () => {
    mkdirSync(join(localRoot, 'manga', 'X'), { recursive: true });
    __setTorrentClientForTests(fakeClient('rtorrent', [info()], { mapTo: localRoot }));
    const p = await getDownloadClient('rtorrent').fetchPayload(await row('rtorrent'));
    expect(p.kind).toBe('not-ready');
    expect(p.kind === 'not-ready' && p.reason).toBe(
      `files-not-ready: rTorrent reports /data/torrents/manga/X/v01.cbz but ${join(localRoot, 'manga', 'X', 'v01.cbz')} doesn't exist - check path mappings`,
    );
  });

  it('fetchPayload returns gone when the hash is not listed', async () => {
    __setTorrentClientForTests(fakeClient('rtorrent', [info({ hash: 'other' })]));
    const p = await getDownloadClient('rtorrent').fetchPayload(await row('rtorrent'));
    expect(p.kind).toBe('gone');
  });

  it('existing qbittorrent rows keep polling after the upgrade seed (kind qbittorrent)', async () => {
    // Old install: only the raw legacy qbt.connection row exists.
    const rawQbt = defineSetting('qbt.connection', QbtConnectionSchema, {
      host: '',
      port: 8080,
      username: '',
      password: '',
      useHttps: false,
    });
    await rawQbt.set({ host: 'qbt', port: 8080, username: 'u', password: 'p', useHttps: false });
    __resetTorrentClientForTests();
    __setQbtFetcherForTests(async (url) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=a' },
          text: async () => 'Ok.',
        };
      }
      if (url.includes('/api/v2/torrents/info')) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: async () =>
            JSON.stringify([
              {
                hash: 'abc123',
                name: 'X',
                state: 'downloading',
                progress: 0.25,
                category: CATEGORY,
                tags: '',
                save_path: '/data/torrents/manga',
                size: 1000,
                completed: 250,
                dlspeed: 7,
              },
            ]),
        };
      }
      return { ok: false, status: 404, headers: {}, text: async () => 'nope' };
    });
    const client = getDownloadClient('qbittorrent');
    expect(await client.isConfigured()).toBe(true);
    const st = await client.poll([await row('qbittorrent')]);
    expect(st).toEqual([
      expect.objectContaining({ ref: 'abc123', status: 'downloading', bytesDownloaded: 250 }),
    ]);
  });
});
