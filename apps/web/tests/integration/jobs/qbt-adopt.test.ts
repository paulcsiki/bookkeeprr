import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertSeries } from '@/server/db/series';
import { listDownloads } from '@/server/db/downloads';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { qbtAdoptDescriptor } from '@/server/jobs/kinds/qbt-adopt';
import { enqueueJob, listJobsByKind } from '@/server/db/jobs';
import { runOnce } from '@/server/jobs/runner';
import { ignoreClientRefs, ignoredClientRefs } from '@/server/downloads/adopt-ignore';
import {
  __resetTorrentClientForTests,
  __setTorrentClientForTests,
  type TorrentClient,
  type TorrentInfo,
} from '@/server/torrent-clients';
import {
  __setQbtFetcherForTests,
  __resetQbtForTests,
} from '@/server/integrations/qbittorrent/client';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  __resetQbtForTests();
  await qbtConnectionSetting.set({
    host: 'x',
    port: 1,
    username: 'u',
    password: 'p',
    useHttps: false,
  });
});
afterEach(() => {
  h.cleanup();
  __resetQbtForTests();
});

function torrent(name: string, hash: string) {
  return {
    hash,
    name,
    state: 'stalledUP',
    progress: 1,
    category: 'bookkeeprr-ebook',
    tags: '',
    save_path: '/x',
    size: 5_000_000,
    completed: 5_000_000,
  };
}

/** qBit mock: returns the given ebook-category torrents; [] for every other category. */
function mockQbt(ebookTorrents: ReturnType<typeof torrent>[]): void {
  __setQbtFetcherForTests(async (url) => {
    if (url.endsWith('/api/v2/auth/login')) {
      return {
        ok: true,
        status: 200,
        headers: { 'set-cookie': 'SID=abc' },
        text: async () => 'Ok.',
      };
    }
    const cat = new URL(url).searchParams.get('category');
    const body = cat === 'bookkeeprr-ebook' ? ebookTorrents : [];
    return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify(body) };
  });
}

describe('qbt_adopt job', () => {
  it('adopts a manually-added torrent that matches a series by title', async () => {
    const seriesId = await insertSeries({
      contentType: 'ebook',
      anilistId: 4242,
      status: 'finished',
      rootPath: '/media/books/Atomic Habits',
      qualityProfileId: h.qpId,
      titleEnglish: 'Atomic Habits',
      author: 'James Clear',
      totalVolumes: 1,
    });
    mockQbt([torrent('Atomic Habits by James Clear EPUB', 'adopthash1')]);

    await enqueueJob('qbt_adopt', {});
    await runOnce(qbtAdoptDescriptor);

    const dls = await listDownloads();
    const mine = dls.find((d) => d.clientRef === 'adopthash1');
    expect(mine).toBeTruthy();
    expect(mine?.status).toBe('completed');
    // a completed adoption enqueues an import
    const imports = await listJobsByKind('import');
    expect(imports.length).toBeGreaterThan(0);
    void seriesId;
  });

  it('leaves an unmatched torrent alone', async () => {
    await insertSeries({
      contentType: 'ebook',
      anilistId: 99,
      status: 'finished',
      rootPath: '/media/books/Atomic Habits',
      qualityProfileId: h.qpId,
      titleEnglish: 'Atomic Habits',
      author: 'James Clear',
      totalVolumes: 1,
    });
    mockQbt([torrent('Some Completely Unrelated Book by Nobody', 'adopthash2')]);

    await enqueueJob('qbt_adopt', {});
    await runOnce(qbtAdoptDescriptor);

    const dls = await listDownloads();
    expect(dls.find((d) => d.clientRef === 'adopthash2')).toBeUndefined();
  });

  it('does not re-adopt a torrent that already has a download row', async () => {
    const seriesId = await insertSeries({
      contentType: 'ebook',
      anilistId: 7,
      status: 'finished',
      rootPath: '/media/books/Atomic Habits',
      qualityProfileId: h.qpId,
      titleEnglish: 'Atomic Habits',
      author: 'James Clear',
      totalVolumes: 1,
    });
    mockQbt([torrent('Atomic Habits by James Clear EPUB', 'adopthash3')]);

    await enqueueJob('qbt_adopt', {});
    await runOnce(qbtAdoptDescriptor);
    await enqueueJob('qbt_adopt', {});
    await runOnce(qbtAdoptDescriptor);

    const dls = (await listDownloads()).filter((d) => d.clientRef === 'adopthash3');
    expect(dls).toHaveLength(1); // not duplicated
    void seriesId;
  });
});

describe('qbt_adopt job on rTorrent', () => {
  afterEach(() => __resetTorrentClientForTests());

  it('adopt picks up an rTorrent torrent labelled bookkeeprr-ebook', async () => {
    await insertSeries({
      contentType: 'ebook',
      anilistId: 4343,
      status: 'finished',
      rootPath: '/media/books/Atomic Habits',
      qualityProfileId: h.qpId,
      titleEnglish: 'Atomic Habits',
      author: 'James Clear',
      totalVolumes: 1,
    });
    const asked: string[] = [];
    const t: TorrentInfo = {
      hash: 'rthash1',
      name: 'Atomic Habits by James Clear EPUB',
      category: 'bookkeeprr-ebook',
      status: 'completed',
      progress: 1,
      sizeBytes: 5_000_000,
      completedBytes: 5_000_000,
      downloadSpeed: 0,
      eta: null,
      seeds: 0,
      addedAt: null,
      contentRoot: '/x',
      ratio: 0,
      seedingSeconds: null,
      rawState: 'started complete',
    };
    const c: TorrentClient = {
      kind: 'rtorrent',
      label: 'rTorrent',
      test: async () => ({ version: '1' }),
      add: async () => {},
      listByCategory: async (cat) => {
        asked.push(cat);
        return cat === 'bookkeeprr-ebook' ? [t] : [];
      },
      listByHashes: async () => [],
      files: async () => [],
      pause: async () => {},
      resume: async () => {},
      pauseAll: async () => {},
      remove: async () => {},
      mapPath: (p) => p,
    };
    __setTorrentClientForTests(c);

    await enqueueJob('qbt_adopt', {});
    await runOnce(qbtAdoptDescriptor);

    const mine = (await listDownloads()).find((d) => d.clientRef === 'rthash1');
    expect(mine?.client).toBe('rtorrent');
    expect(mine?.status).toBe('completed');
    expect(asked).toContain('bookkeeprr-ebook');
    expect((await listJobsByKind('import')).length).toBeGreaterThan(0);
  });
});

describe('qbt_adopt job - cleared rows', () => {
  it('never re-adopts a torrent whose download row the user cleared', async () => {
    await insertSeries({
      contentType: 'ebook',
      anilistId: 4343,
      status: 'finished',
      rootPath: '/media/books/Atomic Habits',
      qualityProfileId: h.qpId,
      titleEnglish: 'Atomic Habits',
      author: 'James Clear',
      totalVolumes: 1,
    });
    await ignoreClientRefs([{ client: 'qbittorrent', clientRef: 'ClearedHash' }]);
    await ignoreClientRefs([{ client: 'qbittorrent', clientRef: 'gonehash' }]);
    mockQbt([torrent('Atomic Habits by James Clear EPUB', 'clearedhash')]);

    await enqueueJob('qbt_adopt', {});
    await runOnce(qbtAdoptDescriptor);

    expect((await listDownloads()).find((d) => d.clientRef === 'clearedhash')).toBeUndefined();
    // A cleared torrent the client no longer holds is forgotten.
    expect([...(await ignoredClientRefs('qbittorrent'))]).toEqual(['clearedhash']);
  });
});
