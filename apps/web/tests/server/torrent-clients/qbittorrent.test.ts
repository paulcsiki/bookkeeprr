import { beforeEach, describe, expect, it } from 'vitest';
import {
  __resetQbtForTests,
  __setQbtFetcherForTests,
} from '@/server/integrations/qbittorrent/client';
import { createTorrentClient } from '@/server/torrent-clients';
import type { TorrentClientSettings } from '@/server/db/settings/torrent-client';

const SETTINGS: TorrentClientSettings = {
  kind: 'qbittorrent',
  qbittorrent: {
    host: 'qbt.local',
    port: 8080,
    username: 'admin',
    password: 'adminadmin',
    useHttps: false,
  },
  rtorrent: { url: '', username: '', password: '' },
  downloadDir: '',
  pathMappings: [],
};

type Call = { url: string; body?: BodyInit };
let calls: Call[];

const QBT_TORRENT = {
  hash: 'abc123',
  name: 'Some Manga v01',
  state: 'pausedDL',
  progress: 0.5,
  category: 'bookkeeprr-manga',
  tags: '',
  save_path: '/data/torrents/manga',
  size: 1000,
  completed: 500,
  dlspeed: 42,
  eta: 120,
  num_seeds: 7,
  ratio: 0.25,
  seeding_time: 0,
  added_on: 1_700_000_000,
};

function install(torrents: unknown[] = [QBT_TORRENT]) {
  calls = [];
  __setQbtFetcherForTests(async (url, init) => {
    calls.push({ url, body: init?.body });
    if (url.endsWith('/api/v2/auth/login')) {
      return {
        ok: true,
        status: 200,
        headers: { 'set-cookie': 'SID=abc; path=/' },
        text: async () => 'Ok.',
      };
    }
    if (url.endsWith('/api/v2/app/version')) {
      return { ok: true, status: 200, headers: {}, text: async () => 'v5.0.2' };
    }
    if (url.includes('/api/v2/torrents/info')) {
      return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify(torrents) };
    }
    if (url.endsWith('/api/v2/torrents/add')) {
      return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
    }
    if (url.includes('/api/v2/torrents/files')) {
      const files = [
        { name: 'S/v01.cbz', size: 10, progress: 1, priority: 1 },
        { name: 'S/extras.nfo', size: 2, progress: 0, priority: 0 },
        { name: 'S/v02.cbz', size: 20, progress: 1, priority: 7 },
        // Older/odd builds may omit priority: treat as wanted.
        { name: 'S/v03.cbz', size: 30, progress: 1 },
      ];
      return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify(files) };
    }
    if (url.endsWith('/api/v2/torrents/pause') || url.endsWith('/api/v2/torrents/delete')) {
      return { ok: true, status: 200, headers: {}, text: async () => '' };
    }
    throw new Error(`unexpected url ${url}`);
  });
}

beforeEach(() => {
  __resetQbtForTests();
});

describe('qBittorrent TorrentClient', () => {
  it('files leaves out deselected (priority 0) files', async () => {
    install();
    const files = await createTorrentClient(SETTINGS, 'qbittorrent').files('abc123');
    expect(files).toEqual([
      { name: 'S/v01.cbz', size: 10 },
      { name: 'S/v02.cbz', size: 20 },
      { name: 'S/v03.cbz', size: 30 },
    ]);
  });

  it('add sends savepath only when downloadDir is set', async () => {
    install();
    await createTorrentClient(SETTINGS, 'qbittorrent').add({ url: 'magnet:?x', category: 'c' });
    const first = calls.find((c) => c.url.endsWith('/torrents/add'))!.body as FormData;
    expect(first.get('savepath')).toBeNull();
    expect(first.get('category')).toBe('c');

    install();
    await createTorrentClient({ ...SETTINGS, downloadDir: '/dl' }, 'qbittorrent').add({
      url: 'magnet:?x',
      category: 'c',
    });
    const second = calls.find((c) => c.url.endsWith('/torrents/add'))!.body as FormData;
    expect(second.get('savepath')).toBe('/dl');
  });

  it('maps a qBit torrent to TorrentInfo (pausedDL -> paused, progress 1 -> completed)', async () => {
    install([
      QBT_TORRENT,
      { ...QBT_TORRENT, hash: 'def', state: 'error', progress: 1, seeding_time: 300 },
    ]);
    const list = await createTorrentClient(SETTINGS, 'qbittorrent').listByCategory(
      'bookkeeprr-manga',
    );
    expect(list[0]).toEqual({
      hash: 'abc123',
      name: 'Some Manga v01',
      category: 'bookkeeprr-manga',
      status: 'paused',
      progress: 0.5,
      sizeBytes: 1000,
      completedBytes: 500,
      downloadSpeed: 42,
      eta: 120,
      seeds: 7,
      addedAt: 1_700_000_000,
      contentRoot: '/data/torrents/manga',
      ratio: 0.25,
      seedingSeconds: 0,
      rawState: 'pausedDL',
    });
    expect(list[1]!.status).toBe('completed');
    expect(list[1]!.seedingSeconds).toBe(300);
  });

  it('test returns the app version', async () => {
    install();
    expect(await createTorrentClient(SETTINGS, 'qbittorrent').test()).toEqual({
      version: 'v5.0.2',
    });
  });

  it('pauseAll pauses every torrent in the given categories in one request', async () => {
    install();
    await createTorrentClient(SETTINGS, 'qbittorrent').pauseAll(['bookkeeprr-manga']);
    const pause = calls.find((c) => c.url.endsWith('/torrents/pause'))!;
    expect(String(pause.body)).toBe('hashes=abc123');
  });

  it('mapPath applies the stored path mappings', () => {
    const c = createTorrentClient(
      { ...SETTINGS, pathMappings: [{ remote: '/data/torrents', local: '/media/dl' }] },
      'qbittorrent',
    );
    expect(c.mapPath('/data/torrents/manga/x.cbz')).toBe('/media/dl/manga/x.cbz');
    expect(c.kind).toBe('qbittorrent');
    expect(c.label).toBe('qBittorrent');
  });
});
