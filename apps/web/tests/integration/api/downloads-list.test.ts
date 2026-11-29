import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload, updateDownload } from '@/server/db/downloads';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { confirmLink } from '@/server/db/suwayomi-links';
import { GET } from '@/app/api/downloads/route';
import { expectShape } from '../../helpers/assert-spec';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import {
  __setQbtFetcherForTests,
  __resetQbtForTests,
} from '@/server/integrations/qbittorrent/client';
import { DownloadsListResponse } from '@/server/openapi/schemas/downloads';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
});
afterEach(() => h.cleanup());

describe('GET /api/downloads', () => {
  it('returns rows sorted by addedAt desc with joined release+series', async () => {
    const r1 = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g1',
      seriesId: h.seriesId,
      title: 'A',
      link: 'm:1',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    const r2 = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g2',
      seriesId: h.seriesId,
      title: 'B',
      link: 'm:2',
      targetKind: 'volume',
      targetLow: 2,
      targetHigh: 2,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    await insertDownload({ releaseId: r1, client: 'qbittorrent', clientRef: 'h1' });
    await new Promise((res) => setTimeout(res, 5));
    await insertDownload({ releaseId: r2, client: 'qbittorrent', clientRef: 'h2' });
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = await res.json();
    expect(body.downloads).toHaveLength(2);
    expect(body.downloads[0].release?.title).toBe('B'); // newest first
    expect(body.downloads[0].series?.title).toBe('Test Series');
    // Seeded series has no cover -> coverUrl present but null.
    expect(body.downloads[0].series?.coverUrl).toBeNull();
  });

  it('proxies an allowlisted series cover through /api/img', async () => {
    const { updateSeries } = await import('@/server/db/series');
    await updateSeries(h.seriesId, {
      coverUrl: 'https://uploads.mangadex.org/covers/abc/def.jpg',
    });
    const releaseId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-cover',
      seriesId: h.seriesId,
      title: 'C',
      link: 'm:3',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: 'h-cover' });
    const res = await GET();
    const body = await res.json();
    expect(body.downloads[0].series?.coverUrl).toContain('/api/img?u=');
    expect(body.downloads[0].series?.coverUrl).toContain(
      encodeURIComponent('https://uploads.mangadex.org/covers/abc/def.jpg'),
    );
  });

  it('includes contentType in the series object', async () => {
    // The seeded series defaults to contentType='manga' (seedDb inserts without
    // contentType, which defaults to 'manga' in the schema).
    const releaseId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g-ct',
      seriesId: h.seriesId,
      title: 'ContentType Test',
      link: 'm:ct',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: 'h-ct' });
    const res = await GET();
    const body = await res.json();
    expect(body.downloads[0].series?.contentType).toBe('manga');
  });

  it('returns null series when release orphaned', async () => {
    const releaseId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'orphan',
      seriesId: h.seriesId,
      title: 'orphan-it',
      link: 'm:1',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: 'h-orphan' });
    const { deleteSeries } = await import('@/server/db/series');
    await deleteSeries(h.seriesId); // cascades release.seriesId → null
    const res = await GET();
    const body = await res.json();
    expect(body.downloads).toHaveLength(1);
    expect(body.downloads[0].series).toBeNull();
  });
});

describe('GET /api/downloads - errorKind', () => {
  it('classifies failed rows and leaves others null', async () => {
    const mk = (guid: string) =>
      upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: guid,
        seriesId: h.seriesId,
        title: guid,
        link: guid,
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 0,
        publishedAt: new Date(),
      });
    const failedId = await insertDownload({
      releaseId: await mk('e-failed'),
      client: 'qbittorrent',
      clientRef: 'h-failed',
    });
    await updateDownload(failedId, { status: 'failed', error: 'stalled-5m' });
    const okId = await insertDownload({
      releaseId: await mk('e-ok'),
      client: 'qbittorrent',
      clientRef: 'h-ok',
    });
    await updateDownload(okId, { status: 'imported', error: 'stalled-5m' });
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = (await res.json()) as { downloads: { id: number; errorKind: string | null }[] };
    expect(body.downloads.find((d) => d.id === failedId)!.errorKind).toBe('stalled');
    expect(body.downloads.find((d) => d.id === okId)!.errorKind).toBeNull();
  });
});

describe('GET /api/downloads - suwayomiSourceName', () => {
  it('reports the linked source for Suwayomi rows and null for torrents', async () => {
    const sid = await ensureSuwayomiIndexer();
    await confirmLink(h.seriesId, {
      sourceId: '100',
      sourceName: 'MangaSource',
      mangaId: 1,
      mangaTitle: 'M',
      mangaUrl: '/manga/1',
      thumbnailUrl: null,
      chapterCount: null,
    });
    const mk = (indexerId: number, guid: string) =>
      upsertReleaseByGuid({
        indexerId,
        indexerGuid: guid,
        seriesId: h.seriesId,
        title: guid,
        link: guid,
        targetKind: 'chapter',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 0,
        publishedAt: new Date(),
      });
    await insertDownload({
      releaseId: await mk(1, 'g-t'),
      client: 'qbittorrent',
      clientRef: 'hash-t',
    });
    await insertDownload({
      releaseId: await mk(sid, 'suwayomi:1:10'),
      client: 'suwayomi',
      clientRef: '1:10',
    });
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = (await res.json()) as {
      downloads: { client: string; suwayomiSourceName: string | null }[];
    };
    const by = (c: string) => body.downloads.find((d) => d.client === c)!;
    expect(by('suwayomi').suwayomiSourceName).toBe('MangaSource');
    expect(by('qbittorrent').suwayomiSourceName).toBeNull();
  });
});

describe('GET /api/downloads - paused', () => {
  afterEach(() => __resetQbtForTests());

  it('flags paused/stopped torrents (qBit 4.x + 5.x) and leaves others false', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    const states: Record<string, string> = {
      'hash-a': 'pausedDL',
      'hash-b': 'stoppedDL',
      'hash-c': 'downloading',
    };
    __setQbtFetcherForTests(async (url) => {
      if (url.endsWith('/api/v2/auth/login'))
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=a' },
          text: async () => 'Ok.',
        };
      return {
        ok: true,
        status: 200,
        headers: {},
        text: async () =>
          JSON.stringify(
            Object.entries(states).map(([hash, state]) => ({
              hash,
              name: hash,
              state,
              progress: 0.4,
              category: 'bookkeeprr-manga',
              tags: '',
              save_path: '/x',
              size: 100,
              completed: 40,
              dlspeed: 0,
            })),
          ),
      };
    });
    for (const ref of Object.keys(states)) {
      const rid = await upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: `g-${ref}`,
        seriesId: h.seriesId,
        title: ref,
        link: ref,
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 0,
        publishedAt: new Date(),
      });
      await insertDownload({
        releaseId: rid,
        client: 'qbittorrent',
        clientRef: ref,
        status: 'downloading',
      });
    }
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = (await res.json()) as { downloads: { clientRef: string; paused: boolean }[] };
    const by = (r: string) => body.downloads.find((d) => d.clientRef === r)!;
    expect(by('hash-a').paused).toBe(true);
    expect(by('hash-b').paused).toBe(true);
    expect(by('hash-c').paused).toBe(false);
  });
});

describe('GET /api/downloads - clients.torrent', () => {
  afterEach(() => __resetQbtForTests());

  async function activeRow(ref: string): Promise<void> {
    const rid = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: `g-${ref}`,
      seriesId: h.seriesId,
      title: ref,
      link: ref,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    await insertDownload({
      releaseId: rid,
      client: 'qbittorrent',
      clientRef: ref,
      status: 'downloading',
    });
  }

  it('is not-configured with no client and nothing active', async () => {
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = (await res.json()) as { clients: { torrent: { state: string } } };
    expect(body.clients.torrent).toEqual({ client: null, state: 'not-configured', error: null });
  });

  it('is idle (client named) when a client is set up but nothing is active', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    const body = (await (await GET()).json()) as { clients: { torrent: unknown } };
    expect(body.clients.torrent).toEqual({ client: 'qbittorrent', state: 'idle', error: null });
  });

  it('is not-configured when qBittorrent is not set up', async () => {
    await activeRow('hash-nc');
    const body = (await (await GET()).json()) as { clients: { torrent: { state: string } } };
    expect(body.clients.torrent.state).toBe('not-configured');
  });

  it('is unreachable with the error when the live-stats call fails', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    __setQbtFetcherForTests(async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.12:8080');
    });
    await activeRow('hash-down');
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = (await res.json()) as {
      clients: { torrent: { client: string | null; state: string; error: string | null } };
      downloads: unknown[];
    };
    expect(body.downloads).toHaveLength(1);
    expect(body.clients.torrent.client).toBe('qbittorrent');
    expect(body.clients.torrent.state).toBe('unreachable');
    expect(body.clients.torrent.error).toContain('ECONNREFUSED');
  });
});
