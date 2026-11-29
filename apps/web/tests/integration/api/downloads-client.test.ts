import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import {
  insertDownload,
  getDownloadByClientRef,
  markDownloadsDetached,
} from '@/server/db/downloads';
import {
  __resetTorrentClientForTests,
  __setTorrentClientForTests,
  type TorrentClient,
} from '@/server/torrent-clients';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { __setDownloadClientForTests, type DownloadClient } from '@/server/download-clients';
import { GET } from '@/app/api/downloads/route';
import { DELETE } from '@/app/api/downloads/[hash]/route';
import { ignoredClientRefs } from '@/server/downloads/adopt-ignore';
import { GET as queueGET } from '@/app/api/readarr/v1/queue/route';
import { GET as historyGET } from '@/app/api/readarr/v1/history/route';
import { expectShape } from '../../helpers/assert-spec';
import { DownloadsListResponse, OkResponse } from '@/server/openapi/schemas/downloads';
import { MessageResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;
const removed: string[] = [];

const fakeSuwayomi: DownloadClient = {
  kind: 'suwayomi',
  isConfigured: async () => true,
  poll: async () => [],
  remove: async (ref) => {
    removed.push(ref);
  },
  fetchPayload: async () => ({ kind: 'gone', reason: 'n/a' }),
};

async function mkRelease(guid: string): Promise<number> {
  return upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: guid,
    seriesId: h.seriesId,
    title: `T-${guid}`,
    link: `m:${guid}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 10,
    publishedAt: new Date(),
  });
}

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
  removed.length = 0;
  __setDownloadClientForTests('suwayomi', fakeSuwayomi);
  await insertDownload({
    releaseId: await mkRelease('g-q'),
    client: 'qbittorrent',
    clientRef: 'abc123',
  });
  await new Promise((r) => setTimeout(r, 5));
  await insertDownload({
    releaseId: await mkRelease('g-s'),
    client: 'suwayomi',
    clientRef: 'm1:c1',
  });
});
afterEach(() => {
  __setDownloadClientForTests('suwayomi', null);
  __setDownloadClientForTests('qbittorrent', null);
  __setDownloadClientForTests('rtorrent', null);
  __resetTorrentClientForTests();
  h.cleanup();
});

/** A torrent DownloadClient fake that records removals as `<kind>:<ref>`. */
function fakeTorrentDc(kind: 'qbittorrent' | 'rtorrent'): DownloadClient {
  return {
    kind,
    isConfigured: async () => true,
    poll: async () => [],
    remove: async (ref) => {
      removed.push(`${kind}:${ref}`);
    },
    fetchPayload: async () => ({ kind: 'gone', reason: 'n/a' }),
  };
}

async function adminCookie(): Promise<string> {
  const admin = await insertUser({
    username: 'admin-dc',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

describe('downloads API with multiple clients', () => {
  it('GET lists both, exposing client/clientRef/progress and the qbtHash alias', async () => {
    const res = await GET();
    await expectShape(DownloadsListResponse, res, 'GET /api/downloads');
    const body = await res.json();
    expect(body.downloads).toHaveLength(2);
    const s = body.downloads.find((d: { client: string }) => d.client === 'suwayomi');
    expect(s.qbtHash).toBe('m1:c1');
    expect(s.clientRef).toBe('m1:c1');
    expect(s).toHaveProperty('progress');
    const q = body.downloads.find((d: { client: string }) => d.client === 'qbittorrent');
    expect(q.qbtHash).toBe('abc123');
    expect(q.clientRef).toBe('abc123');
  });

  it('DELETE removes a suwayomi download through its client', async () => {
    const req = new Request('http://localhost/api/downloads/m1%3Ac1', {
      method: 'DELETE',
      headers: { cookie: await adminCookie() },
    });
    const res = await DELETE(req, { params: Promise.resolve({ hash: 'm1%3Ac1' }) });
    expect(res.status).toBe(200);
    await expectShape(OkResponse, res, 'DELETE /api/downloads/{hash}');
    expect(removed).toEqual(['m1:c1']);
    expect(await getDownloadByClientRef('suwayomi', 'm1:c1')).toBeNull();
  });

  it('DELETE of an unknown ref removes it from the active torrent client', async () => {
    __setDownloadClientForTests('qbittorrent', fakeTorrentDc('qbittorrent'));
    __setDownloadClientForTests('rtorrent', fakeTorrentDc('rtorrent'));
    __setTorrentClientForTests({ kind: 'rtorrent', label: 'rTorrent' } as TorrentClient);
    const res = await DELETE(
      new Request('http://localhost/api/downloads/ffff', {
        method: 'DELETE',
        headers: { cookie: await adminCookie() },
      }),
      { params: Promise.resolve({ hash: 'ffff' }) },
    );
    expect(res.status).toBe(200);
    expect(removed).toEqual(['rtorrent:ffff']);
  });

  it('DELETE of an unknown ref with no torrent client set skips the client', async () => {
    __setDownloadClientForTests('qbittorrent', fakeTorrentDc('qbittorrent'));
    __setTorrentClientForTests(null);
    const res = await DELETE(
      new Request('http://localhost/api/downloads/ffff', {
        method: 'DELETE',
        headers: { cookie: await adminCookie() },
      }),
      { params: Promise.resolve({ hash: 'ffff' }) },
    );
    expect(res.status).toBe(200);
    expect(removed).toEqual([]);
  });

  it('DELETE of a detached row only clears the row (no client removal)', async () => {
    __setDownloadClientForTests('qbittorrent', fakeTorrentDc('qbittorrent'));
    const row = await getDownloadByClientRef('qbittorrent', 'abc123');
    await markDownloadsDetached([row!.id]);
    const res = await DELETE(
      new Request('http://localhost/api/downloads/abc123', {
        method: 'DELETE',
        headers: { cookie: await adminCookie() },
      }),
      { params: Promise.resolve({ hash: 'abc123' }) },
    );
    expect(res.status).toBe(200);
    expect(removed).toEqual([]);
    expect(await getDownloadByClientRef('qbittorrent', 'abc123')).toBeNull();
  });

  it('DELETE ?deleteFiles=false clears the row but leaves the client alone', async () => {
    const req = new Request('http://localhost/api/downloads/m1%3Ac1?deleteFiles=false', {
      method: 'DELETE',
      headers: { cookie: await adminCookie() },
    });
    const res = await DELETE(req, { params: Promise.resolve({ hash: 'm1%3Ac1' }) });
    expect(res.status).toBe(200);
    await expectShape(OkResponse, res, 'DELETE /api/downloads/{hash}');
    expect(removed).toEqual([]);
    expect(await getDownloadByClientRef('suwayomi', 'm1:c1')).toBeNull();
  });

  it('DELETE ?deleteFiles=false of a torrent row keeps adopt from re-tracking it', async () => {
    const res = await DELETE(
      new Request('http://localhost/api/downloads/abc123?deleteFiles=false', {
        method: 'DELETE',
        headers: { cookie: await adminCookie() },
      }),
      { params: Promise.resolve({ hash: 'abc123' }) },
    );
    expect(res.status).toBe(200);
    expect(await getDownloadByClientRef('qbittorrent', 'abc123')).toBeNull();
    expect([...(await ignoredClientRefs('qbittorrent'))]).toEqual(['abc123']);
  });

  it('DELETE rejects an invalid deleteFiles value', async () => {
    const req = new Request('http://localhost/api/downloads/m1%3Ac1?deleteFiles=maybe', {
      method: 'DELETE',
      headers: { cookie: await adminCookie() },
    });
    const res = await DELETE(req, { params: Promise.resolve({ hash: 'm1%3Ac1' }) });
    expect(res.status).toBe(400);
    await expectShape(MessageResponse, res, 'DELETE /api/downloads/{hash}');
    expect(await getDownloadByClientRef('suwayomi', 'm1:c1')).not.toBeNull();
  });

  it('Readarr queue and history include both rows', async () => {
    const q = await queueGET(new Request('http://x/api/readarr/v1/queue'));
    expect(q.status).toBe(200);
    const qb = (await q.json()) as {
      records: { downloadId: string; downloadClient: string }[];
    };
    expect(qb.records.map((r) => [r.downloadId, r.downloadClient]).sort()).toEqual([
      ['abc123', 'qBittorrent'],
      ['m1:c1', 'Suwayomi'],
    ]);
    const hres = await historyGET(new Request('http://x/api/readarr/v1/history'));
    expect(hres.status).toBe(200);
    const hb = (await hres.json()) as { records: { downloadId: string }[] };
    const ids = hb.records.map((r) => r.downloadId);
    expect(ids).toContain('abc123');
    expect(ids).toContain('m1:c1');
  });
});
