import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { getDownload, insertDownload, updateDownload } from '@/server/db/downloads';
import { getRelease, recordGrabFailure, upsertReleaseByGuid } from '@/server/db/releases';
import { retryFailedDownload } from '@/server/downloads/retry';
import { __setDownloadClientForTests } from '@/server/download-clients';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { contentTypePathsSetting } from '@/server/db/settings/library';
import { checkHashDuplicate, grabRelease } from '@/server/grabber';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import {
  __resetRtorrentForTests,
  __setRtorrentFetcherForTests,
} from '@/server/integrations/rtorrent/client';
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
let releaseId: number;

const HASH = 'abcdef0123456789abcdef0123456789abcdef01';
const MAGNET = `magnet:?xt=urn:btih:${HASH}`;

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
  releaseId = await upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: 'g1',
    seriesId: h.seriesId,
    title: 't',
    link: MAGNET,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
  await qbtConnectionSetting.set({
    host: 'x',
    port: 1,
    username: 'u',
    password: 'p',
    useHttps: false,
  });
  __resetQbtForTests();
});

afterEach(() => {
  __resetTorrentClientForTests();
  __setDownloadClientForTests('qbittorrent', null);
  h.cleanup();
});

function mockHappy(): void {
  __setQbtFetcherForTests(async (url) => {
    if (url.endsWith('/api/v2/auth/login')) {
      return {
        ok: true,
        status: 200,
        headers: { 'set-cookie': 'SID=abc' },
        text: async () => 'Ok.',
      };
    }
    if (url.endsWith('/torrents/add')) {
      return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
    }
    if (url.includes('/torrents/info')) {
      return {
        ok: true,
        status: 200,
        headers: {},
        text: async () =>
          JSON.stringify([
            {
              hash: HASH,
              name: 'x',
              state: 'downloading',
              progress: 0,
              category: 'bookkeeprr-manga',
              tags: '',
              save_path: '/x',
              size: 0,
              completed: 0,
            },
          ]),
      };
    }
    throw new Error(`unexpected ${url}`);
  });
}

describe('grabRelease', () => {
  it('returns ok with downloadId + qbtHash on happy path', async () => {
    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.result.qbtHash).toBe(HASH);
      expect(r.result.downloadId).toBeGreaterThan(0);
    }
  });

  it('returns not-found for missing release', async () => {
    const r = await grabRelease(99999);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('not-found');
  });

  it('returns orphaned when release has null seriesId', async () => {
    const { deleteSeries } = await import('@/server/db/series');
    await deleteSeries(h.seriesId);
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('orphaned');
  });

  it('names an rTorrent duplicate a torrent', async () => {
    await insertDownload({ releaseId, client: 'rtorrent', clientRef: HASH, status: 'queued' });
    const r = await checkHashDuplicate(HASH, releaseId, 'rtorrent');
    expect(r?.ok).toBe(false);
    if (r && !r.ok) expect(r.error.message).toBe('torrent already grabbed under another release');
  });

  it('returns already-grabbed when active download exists', async () => {
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH, status: 'queued' });
    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('already-grabbed');
  });

  // Regression: the "Abhorsen Trilogy" re-grab loop. The same physical torrent
  // can exist as two release rows (one per indexer). When the first is grabbed,
  // health-check-rejected, and its failed download row keeps the torrent's hash,
  // grabbing the TWIN must NOT throw `UNIQUE constraint failed: downloads.client_ref`
  // (which escaped the grab bookkeeping and re-fetched the link — re-notifying the
  // indexer — every poll cycle forever).
  it('treats a hash already owned by another rejected release as duplicate-grab and rejects this release', async () => {
    const { markReleaseRejected } = await import('@/server/db/releases');
    // releaseId (g1) is the rejected twin: failed download keeps the hash.
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH, status: 'failed' });
    await markReleaseRejected(releaseId, 'missing');
    // The not-yet-rejected twin on another indexer, same magnet → same hash.
    const twinId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-twin',
      seriesId: h.seriesId,
      title: 't',
      link: MAGNET,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    mockHappy();
    const r = await grabRelease(twinId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('duplicate-grab');
    // The twin is now permanently excluded so the loop can't recur.
    const twin = await getRelease(twinId);
    expect(twin?.rejectedAt).not.toBeNull();
  });

  it('treats a hash owned by an active download under another release as already-grabbed', async () => {
    await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: HASH,
      status: 'downloading',
    });
    const twinId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-twin2',
      seriesId: h.seriesId,
      title: 't',
      link: MAGNET,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    mockHappy();
    const r = await grabRelease(twinId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('already-grabbed');
  });

  it('re-grabs the same torrent after a retry, reusing the superseded row', async () => {
    const removed: string[] = [];
    __setDownloadClientForTests('qbittorrent', {
      kind: 'qbittorrent',
      isConfigured: async () => true,
      poll: async () => [],
      remove: async (ref) => {
        removed.push(ref);
      },
      fetchPayload: async () => ({ kind: 'gone', reason: 'test' }),
    });
    const downloadId = await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH });
    await updateDownload(downloadId, {
      status: 'failed',
      error: 'torrent missing from qbittorrent',
    });
    await recordGrabFailure(releaseId);
    const retried = await retryFailedDownload((await getDownload(downloadId))!, {
      enqueue: false,
    });
    expect(retried).toEqual({ seriesId: h.seriesId, rejected: false, skipped: false });
    expect(removed).toEqual([HASH]);
    expect((await getRelease(releaseId))?.grabFailedAt).toBeNull();

    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.downloadId).toBe(downloadId);
    const row = await getDownload(downloadId);
    expect(row?.status).toBe('queued');
    expect(row?.error).toBeNull();
  });

  it('a failed row the retry has not retired still blocks the same torrent', async () => {
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH, status: 'failed' });
    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('duplicate-grab');
  });

  it('names the blocking download on a duplicate-grab', async () => {
    const downloadId = await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: HASH,
      status: 'failed',
    });
    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok && r.error.code === 'duplicate-grab') expect(r.error.downloadId).toBe(downloadId);
    else throw new Error('expected duplicate-grab');
  });

  it('a forced grab reuses the failed row of the same rejected release and clears the rejection', async () => {
    const { markReleaseRejected } = await import('@/server/db/releases');
    const downloadId = await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: HASH,
      status: 'failed',
    });
    await updateDownload(downloadId, { status: 'failed', error: 'stalled' });
    await markReleaseRejected(releaseId, 'stalled 2 times');
    mockHappy();
    const r = await grabRelease(releaseId, undefined, { force: true });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.downloadId).toBe(downloadId);
    expect((await getDownload(downloadId))?.status).toBe('queued');
    expect((await getDownload(downloadId))?.error).toBeNull();
    const rel = await getRelease(releaseId);
    expect(rel?.rejectedAt).toBeNull();
    expect(rel?.rejectionReason).toBeNull();
  });

  it('a forced grab still refuses a row that belongs to a different release', async () => {
    const { markReleaseRejected } = await import('@/server/db/releases');
    const ownerRow = await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: HASH,
      status: 'failed',
    });
    await markReleaseRejected(releaseId, 'bad');
    const twinId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-twin-force',
      seriesId: h.seriesId,
      title: 't',
      link: MAGNET,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    mockHappy();
    const r = await grabRelease(twinId, undefined, { force: true });
    expect(r.ok).toBe(false);
    if (!r.ok && r.error.code === 'duplicate-grab') expect(r.error.downloadId).toBe(ownerRow);
    else throw new Error('expected duplicate-grab');
  });

  it('a non-forced grab of a rejected release with a failed row is unchanged', async () => {
    const { markReleaseRejected } = await import('@/server/db/releases');
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH, status: 'failed' });
    await markReleaseRejected(releaseId, 'bad');
    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('duplicate-grab');
    expect((await getRelease(releaseId))?.rejectedAt).not.toBeNull();
  });

  it('an imported row for the same torrent still blocks the grab', async () => {
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH, status: 'imported' });
    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('already-grabbed');
  });

  it('a superseded row of a rejected release still blocks its twin', async () => {
    const { markReleaseRejected } = await import('@/server/db/releases');
    await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: HASH,
      status: 'superseded',
    });
    await markReleaseRejected(releaseId, 'retry: stalled');
    const twinId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-twin3',
      seriesId: h.seriesId,
      title: 't',
      link: MAGNET,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    mockHappy();
    const r = await grabRelease(twinId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('duplicate-grab');
    expect((await getRelease(twinId))?.rejectedAt).not.toBeNull();
  });

  it('returns not-configured when qbt is empty', async () => {
    await qbtConnectionSetting.set({
      host: '',
      port: 8080,
      username: '',
      password: '',
      useHttps: false,
    });
    mockHappy();
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('not-configured');
  });

  it('returns malformed-link for non-magnet non-http link', async () => {
    const { upsertReleaseByGuid: upsert } = await import('@/server/db/releases');
    const badId = await upsert({
      indexerId: 1,
      indexerGuid: 'g-bad',
      seriesId: h.seriesId,
      title: 't',
      link: 'gibberish',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    mockHappy();
    const r = await grabRelease(badId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('malformed-link');
  });

  it('returns qbt-add-failed when add returns Fails.', async () => {
    __setQbtFetcherForTests(async (url) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      return { ok: true, status: 200, headers: {}, text: async () => 'Fails.' };
    });
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('qbt-add-failed');
  });

  it('uses the configured per-type category for add and info list', async () => {
    await contentTypePathsSetting.set({
      manga: { libraryRoot: '', qbtCategory: 'my-manga' },
      comic: { libraryRoot: '', qbtCategory: '' },
      light_novel: { libraryRoot: '', qbtCategory: '' },
      ebook: { libraryRoot: '', qbtCategory: '' },
      audiobook: { libraryRoot: '', qbtCategory: '' },
    });
    const addCategories: (string | null)[] = [];
    const infoCategories: (string | null)[] = [];
    __setQbtFetcherForTests(async (url, init) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      if (url.endsWith('/torrents/add')) {
        const body = init?.body;
        const cat = body instanceof FormData ? body.get('category') : null;
        addCategories.push(typeof cat === 'string' ? cat : null);
        return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
      }
      if (url.includes('/torrents/info')) {
        infoCategories.push(new URL(url).searchParams.get('category'));
        return {
          ok: true,
          status: 200,
          headers: {},
          text: async () =>
            JSON.stringify([
              {
                hash: HASH,
                name: 'x',
                state: 'downloading',
                progress: 0,
                category: 'my-manga',
                tags: '',
                save_path: '/x',
                size: 0,
                completed: 0,
              },
            ]),
        };
      }
      throw new Error(`unexpected ${url}`);
    });
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(true);
    expect(addCategories).toContain('my-manga');
    expect(infoCategories).toContain('my-manga');
    // both references in the grab agree
    expect(new Set([...addCategories, ...infoCategories])).toEqual(new Set(['my-manga']));
  });

  it('hands qBittorrent the resolved magnet for a Prowlarr magnet-redirect link', async () => {
    // The crux of the "added but not visible" bug: qBit cannot add an http
    // endpoint that 302-redirects to a magnet, so we must resolve + add the
    // magnet itself. resolveDownloadLink uses the GLOBAL fetch (stubbed here);
    // the qBit client uses its own injected fetcher.
    const H = 'cafebabe0123456789abcdef0123456789abcdef';
    const MAGNET2 = `magnet:?xt=urn:btih:${H}&dn=x`;
    vi.stubGlobal('fetch', (async () => ({
      status: 301,
      ok: false,
      headers: { get: (n: string) => (n.toLowerCase() === 'location' ? MAGNET2 : null) },
      arrayBuffer: async () => new ArrayBuffer(0),
    })) as unknown as typeof fetch);
    let addUrl = '';
    __setQbtFetcherForTests(async (url, init) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      if (url.endsWith('/torrents/add')) {
        const body = init?.body;
        addUrl = body instanceof FormData ? String(body.get('urls')) : '';
        return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
      }
      if (url.includes('/torrents/info')) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: async () =>
            JSON.stringify([
              {
                hash: H,
                name: 'x',
                state: 'downloading',
                progress: 0,
                category: 'bookkeeprr-manga',
                tags: '',
                save_path: '/x',
                size: 0,
                completed: 0,
              },
            ]),
        };
      }
      throw new Error(`unexpected ${url}`);
    });
    const httpId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-redirect',
      seriesId: h.seriesId,
      title: 't',
      link: 'http://prowlarr/1/download?id=1',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    const r = await grabRelease(httpId);
    vi.unstubAllGlobals();
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.qbtHash).toBe(H);
    expect(addUrl).toBe(MAGNET2); // qBit received the magnet, not the http URL
  });

  it('uploads the .torrent bytes to qBittorrent for a private-tracker http link', async () => {
    // FileList serves a real .torrent over http, but qBit often can't re-fetch it
    // (network isolation / single-use links). We download it during resolve and
    // must hand qBit the bytes (torrents field), not the URL.
    const bencode = (await import('bencode')).default;
    const { createHash } = await import('node:crypto');
    const info = { name: 'x', 'piece length': 1, pieces: Buffer.alloc(20), length: 1 };
    const torrentBytes = Buffer.from(bencode.encode({ info, announce: 'udp://t' }));
    const expectedHash = createHash('sha1').update(bencode.encode(info)).digest('hex');
    vi.stubGlobal('fetch', (async () => ({
      status: 200,
      ok: true,
      headers: { get: () => null },
      arrayBuffer: async () => new Uint8Array(torrentBytes).buffer,
    })) as unknown as typeof fetch);
    let usedTorrentsField = false;
    let usedUrlsField = true;
    __setQbtFetcherForTests(async (url, init) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      if (url.endsWith('/torrents/add')) {
        const body = init?.body;
        usedTorrentsField = body instanceof FormData && body.get('torrents') !== null;
        usedUrlsField = body instanceof FormData && body.get('urls') !== null;
        return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
      }
      if (url.includes('/torrents/info')) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: async () =>
            JSON.stringify([
              {
                hash: expectedHash,
                name: 'x',
                state: 'downloading',
                progress: 0,
                category: 'bookkeeprr-manga',
                tags: '',
                save_path: '/x',
                size: 0,
                completed: 0,
              },
            ]),
        };
      }
      throw new Error(`unexpected ${url}`);
    });
    const flId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-filelist',
      seriesId: h.seriesId,
      title: 't',
      link: 'http://filelist/download.php?id=1&passkey=x',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    const r = await grabRelease(flId);
    vi.unstubAllGlobals();
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.qbtHash).toBe(expectedHash);
    expect(usedTorrentsField).toBe(true); // bytes uploaded
    expect(usedUrlsField).toBe(false); // NOT handed the http url
  });

  it('grabs via category-diff when the info-hash cannot be precomputed (indexer 429)', async () => {
    // http download endpoint we can't reach (simulates Prowlarr 429 / blocked UA)
    // → precompute returns null → grabber must still add and discover the hash by
    // diffing the category, not fail with malformed-link.
    const httpId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-http',
      seriesId: h.seriesId,
      title: 't',
      link: 'http://127.0.0.1:1/download?id=1', // ECONNREFUSED, fast + deterministic
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    const NEWHASH = 'beadfeed0123456789abcdef0123456789abcdef';
    let added = false;
    __setQbtFetcherForTests(async (url) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      if (url.endsWith('/torrents/add')) {
        added = true;
        return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
      }
      if (url.includes('/torrents/info')) {
        // empty before the add; the newly-added torrent appears afterwards
        const torrents = added
          ? [
              {
                hash: NEWHASH,
                name: 'x',
                state: 'downloading',
                progress: 0,
                category: 'bookkeeprr-manga',
                tags: '',
                save_path: '/x',
                size: 0,
                completed: 0,
                added_on: 1_700_000_000,
              },
            ]
          : [];
        return { ok: true, status: 200, headers: {}, text: async () => JSON.stringify(torrents) };
      }
      throw new Error(`unexpected ${url}`);
    });
    const r = await grabRelease(httpId);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.qbtHash).toBe(NEWHASH);
  }, 10_000);

  it('returns qbt-not-visible when hash never appears in list', async () => {
    __setQbtFetcherForTests(async (url) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      if (url.endsWith('/torrents/add')) {
        return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
      }
      return { ok: true, status: 200, headers: {}, text: async () => '[]' };
    });
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('qbt-not-visible');
  }, 10_000);
});

describe('grabRelease through the torrent client abstraction', () => {
  type Added = { url?: string; torrentFile?: Buffer; category: string };
  function rtInfo(over: Partial<TorrentInfo> = {}): TorrentInfo {
    return {
      hash: HASH,
      name: 'x',
      category: 'bookkeeprr-manga',
      status: 'downloading',
      progress: 0,
      sizeBytes: 0,
      completedBytes: 0,
      downloadSpeed: 0,
      eta: null,
      seeds: null,
      addedAt: null,
      contentRoot: '/x',
      ratio: 0,
      seedingSeconds: null,
      rawState: 'leeching',
      ...over,
    };
  }
  function fake(
    kind: 'qbittorrent' | 'rtorrent',
    opts: { addError?: string; list?: () => TorrentInfo[] } = {},
  ): TorrentClient & { added: Added[]; removed: string[] } {
    const added: Added[] = [];
    const removed: string[] = [];
    return {
      kind,
      label: kind === 'rtorrent' ? 'rTorrent' : 'qBittorrent',
      added,
      removed,
      test: async () => ({ version: '1' }),
      add: async (o) => {
        if (opts.addError) throw new Error(opts.addError);
        added.push(o);
      },
      listByCategory: async () => (opts.list ? opts.list() : [rtInfo()]),
      listByHashes: async () => [],
      files: async () => [],
      pause: async () => {},
      resume: async () => {},
      pauseAll: async () => {},
      remove: async (hash) => {
        removed.push(hash);
      },
      mapPath: (p) => p,
    };
  }

  it('grabs through rTorrent: category passed, row client rtorrent', async () => {
    const c = fake('rtorrent');
    __setTorrentClientForTests(c);
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(true);
    expect(c.added).toHaveLength(1);
    expect(c.added[0]!.category).toBe('bookkeeprr-manga');
    expect(c.added[0]!.url).toBe(MAGNET);
    if (r.ok) expect((await getDownload(r.result.downloadId))?.client).toBe('rtorrent');
  });

  it.each(['qbittorrent', 'rtorrent'] as const)(
    'a forced grab reuses a torrent the %s client still holds instead of adding it again',
    async (kind) => {
      const { markReleaseRejected } = await import('@/server/db/releases');
      const rowId = await insertDownload({
        releaseId,
        client: kind,
        clientRef: HASH,
        status: 'failed',
      });
      await markReleaseRejected(releaseId, 'stalled 2 times');
      const c = fake(kind, { list: () => [rtInfo({ hash: HASH })], addError: 'Fails.' });
      const resumed: string[] = [];
      c.resume = async (h) => {
        resumed.push(h);
      };
      __setTorrentClientForTests(c);
      const r = await grabRelease(releaseId, undefined, { force: true });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.result.downloadId).toBe(rowId);
      expect(c.added).toHaveLength(0);
      expect(resumed).toEqual([HASH]);
      expect((await getDownload(rowId))?.status).toBe('queued');
      expect((await getRelease(releaseId))?.rejectedAt).toBeNull();
    },
  );

  it('a forced grab whose add is refused but whose torrent is present still succeeds', async () => {
    const rowId = await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: HASH,
      status: 'failed',
    });
    let calls = 0;
    const c = fake('qbittorrent', { addError: 'Fails.' });
    // Not visible on the first listing, visible after the refused add.
    c.listByCategory = async () => (calls++ === 0 ? [] : [rtInfo({ hash: HASH })]);
    __setTorrentClientForTests(c);
    const r = await grabRelease(releaseId, undefined, { force: true });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.downloadId).toBe(rowId);
  });

  it('answers already-grabbed when adopt tracks the torrent between add and insert', async () => {
    const c = fake('qbittorrent');
    const realAdd = c.add;
    c.add = async (o) => {
      await realAdd(o);
      // The adopt job lists the category right after the add and files the
      // new torrent under a Manual release before the grabber inserts its row.
      const manual = await upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: HASH,
        seriesId: h.seriesId,
        title: 'x',
        link: '',
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 0,
        publishedAt: new Date(),
      });
      await insertDownload({ releaseId: manual, client: 'qbittorrent', clientRef: HASH });
    };
    __setTorrentClientForTests(c);
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('already-grabbed');
  });

  it('not-configured when no client is active', async () => {
    __setTorrentClientForTests(null);
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('not-configured');
      expect(r.error.message).toBe('no torrent client configured');
    }
  });

  it('add failure names rTorrent; code stays qbt-add-failed', async () => {
    __setTorrentClientForTests(fake('rtorrent', { addError: 'boom' }));
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('qbt-add-failed');
      expect(r.error.message).toBe('rTorrent add failed: boom');
    }
  });

  it('add failure redacts credentials the client echoed', async () => {
    __setTorrentClientForTests(
      fake('rtorrent', {
        addError:
          'Request cannot be constructed from a URL that includes credentials: http://admin:hunter2@rt:8000/RPC2',
      }),
    );
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('qbt-add-failed');
      expect(r.error.message).not.toContain('hunter2');
      expect(r.error.message).toContain('rt:8000/RPC2');
    }
  });

  it('download-link-failed redacts the indexer api key from the resolve error', async () => {
    const { upsertReleaseByGuid: upsert } = await import('@/server/db/releases');
    const linkId = await upsert({
      indexerId: 1,
      indexerGuid: 'g-link',
      seriesId: h.seriesId,
      title: 't',
      link: 'http://prowlarr:9696/1/download?apikey=SEKRIT&link=abc',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    vi.stubGlobal('fetch', (async () => {
      throw new Error(
        'fetch failed for http://admin:pw@prowlarr:9696/1/download?apikey=SEKRIT&link=abc',
      );
    }) as unknown as typeof fetch);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    __setTorrentClientForTests(fake('rtorrent', { list: () => [] }));
    const r = await grabRelease(linkId);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('download-link-failed');
      expect(r.error.message).not.toContain('SEKRIT');
      expect(r.error.message).not.toContain('admin:pw');
    }
  }, 10_000);

  it('not-visible message names the client', async () => {
    __setTorrentClientForTests(fake('rtorrent', { list: () => [] }));
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('qbt-not-visible');
      expect(r.error.message).toBe('rTorrent accepted add but torrent not visible');
    }
  }, 10_000);

  it('category-diff tolerates null addedAt (rTorrent), picking the fresh torrent', async () => {
    const link = 'https://indexer.invalid/dl?x=1';
    // The link cannot be resolved (offline): the grabber falls back to the
    // category diff, which is what this test covers.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    onTestFinished(() => fetchSpy.mockRestore());
    const id = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-diff',
      seriesId: h.seriesId,
      title: 't',
      link,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    const OLD = '1111111111111111111111111111111111111111';
    let added = false;
    const c = fake('rtorrent', {
      list: () =>
        added
          ? [
              rtInfo({ hash: OLD, addedAt: 50 }),
              rtInfo({ hash: HASH.toUpperCase(), addedAt: null }),
            ]
          : [rtInfo({ hash: OLD, addedAt: 50 })],
    });
    const origAdd = c.add;
    c.add = async (o) => {
      await origAdd(o);
      added = true;
    };
    __setTorrentClientForTests(c);
    const r = await grabRelease(id);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.result.clientRef).toBe(HASH);
  }, 15_000);

  it('does not set downloadDir in the grabber; add() owns it (qBittorrent fake fetcher)', async () => {
    await torrentClientSetting.set({ ...(await torrentClientSetting.get()), downloadDir: '' });
    let body = '';
    __setQbtFetcherForTests(async (url, init) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=a' },
          text: async () => 'Ok.',
        };
      }
      if (url.endsWith('/torrents/add')) {
        body = String((init as { body?: unknown })?.body ?? '');
        return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
      }
      return {
        ok: true,
        status: 200,
        headers: {},
        text: async () =>
          JSON.stringify([
            {
              hash: HASH,
              name: 'x',
              state: 'downloading',
              progress: 0,
              category: 'c',
              tags: '',
              save_path: '/x',
              size: 0,
              completed: 0,
            },
          ]),
      };
    });
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(true);
    expect(JSON.stringify(body)).not.toContain('savepath');
  });

  it('sends downloadDir as qBittorrent savepath when set', async () => {
    await torrentClientSetting.set({
      ...(await torrentClientSetting.get()),
      downloadDir: '/data/dl',
    });
    const bodies: FormData[] = [];
    __setQbtFetcherForTests(async (url, init) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=a' },
          text: async () => 'Ok.',
        };
      }
      if (url.endsWith('/torrents/add')) {
        if (init?.body instanceof FormData) bodies.push(init.body);
        return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
      }
      return {
        ok: true,
        status: 200,
        headers: {},
        text: async () =>
          JSON.stringify([
            {
              hash: HASH,
              name: 'x',
              state: 'downloading',
              progress: 0,
              category: 'c',
              tags: '',
              save_path: '/x',
              size: 0,
              completed: 0,
            },
          ]),
      };
    });
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(true);
    expect(bodies).toHaveLength(1);
    expect(String(bodies[0]!.get('savepath'))).toBe('/data/dl');
  });

  it('sends downloadDir and the category label to rTorrent (real client, fake transport)', async () => {
    await torrentClientSetting.set({
      ...(await torrentClientSetting.get()),
      kind: 'rtorrent',
      rtorrent: { url: 'http://rt:5000/RPC2', username: '', password: '' },
      downloadDir: '/data/dl',
    });
    __resetRtorrentForTests();
    const calls: { method: string; params: string[] }[] = [];
    const ok = (xml: string) => ({ ok: true, status: 200, headers: {}, text: async () => xml });
    const resp = (inner: string) =>
      `<methodResponse><params><param><value>${inner}</value></param></params></methodResponse>`;
    const row = [
      HASH.toUpperCase(),
      'x',
      'bookkeeprr-manga',
      100,
      0,
      0,
      0,
      1,
      1,
      0,
      '',
      '/r/x',
      '/r',
      0,
      0,
      0,
      0,
    ]
      .map((v) =>
        typeof v === 'number'
          ? `<value><i8>${v}</i8></value>`
          : `<value><string>${v}</string></value>`,
      )
      .join('');
    __setRtorrentFetcherForTests(async (_url, init) => {
      const body = String(init?.body ?? '');
      const method = /<methodName>([^<]+)<\/methodName>/.exec(body)![1]!;
      calls.push({
        method,
        params: [...body.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]!),
      });
      if (method === 'd.multicall2') {
        return ok(
          resp(`<array><data><value><array><data>${row}</data></array></value></data></array>`),
        );
      }
      return ok(resp('<i8>0</i8>'));
    });
    const r = await grabRelease(releaseId);
    expect(r.ok).toBe(true);
    const load = calls.find((c) => c.method === 'load.start');
    expect(load).toBeDefined();
    expect(load!.params).toContain('d.directory.set="/data/dl"');
    expect(load!.params).toContain('d.custom1.set="bookkeeprr-manga"');
    if (r.ok) expect((await getDownload(r.result.downloadId))?.client).toBe('rtorrent');
  });
});
