import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { downloads, jobs } from '@/server/db/schema';
import {
  getRelease,
  markReleaseRejected,
  recordGrabFailure,
  upsertReleaseByGuid,
} from '@/server/db/releases';
import { getDownload, insertDownload, updateDownload } from '@/server/db/downloads';
import type * as DownloadsModule from '@/server/db/downloads';
import { insertSeries, updateSeries } from '@/server/db/series';
import { retryFailedDownload } from '@/server/downloads/retry';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';
import { __setDownloadClientForTests, type DownloadClient } from '@/server/download-clients';
import { proxy } from '@/proxy';
import { POST as retryOne } from '@/app/api/downloads/[hash]/retry/route';
import { POST as retryBulk } from '@/app/api/downloads/retry-failed/route';
import { expectShape } from '../../helpers/assert-spec';
import {
  DownloadRetryResponse,
  DownloadsRetryFailedResponse,
  MessageResponse,
} from '@/server/openapi/schemas/downloads';

type RemoveCall = { kind: string; ref: string; deleteFiles: boolean | undefined };

// Lets a test make claiming one specific download row throw mid-batch.
const failSupersede = vi.hoisted(() => ({ id: null as number | null }));
vi.mock('@/server/db/downloads', async (importOriginal) => {
  const actual = await importOriginal<typeof DownloadsModule>();
  return {
    ...actual,
    claimFailedDownload: async (id: number) => {
      if (id === failSupersede.id) throw new Error('boom');
      return actual.claimFailedDownload(id);
    },
  };
});

let h: SeedHandle;
let removeCalls: RemoveCall[];

function fakeClient(kind: 'qbittorrent' | 'rtorrent' | 'suwayomi'): DownloadClient {
  return {
    kind,
    isConfigured: async () => true,
    poll: async () => [],
    remove: async (ref, opts) => {
      removeCalls.push({ kind, ref, deleteFiles: opts?.deleteFiles });
    },
    fetchPayload: async () => ({ kind: 'gone', reason: 'test' }),
  };
}

beforeEach(async () => {
  h = await seedDb();
  removeCalls = [];
  failSupersede.id = null;
  __setDownloadClientForTests('qbittorrent', fakeClient('qbittorrent'));
  __setDownloadClientForTests('rtorrent', fakeClient('rtorrent'));
  __setDownloadClientForTests('suwayomi', fakeClient('suwayomi'));
});

afterEach(() => {
  __setDownloadClientForTests('qbittorrent', null);
  __setDownloadClientForTests('rtorrent', null);
  __setDownloadClientForTests('suwayomi', null);
  h.cleanup();
});

async function seedDownload(opts: {
  ref: string;
  seriesId: number | null;
  status?: 'failed' | 'downloading';
  error?: string | null;
  client?: 'qbittorrent' | 'rtorrent' | 'suwayomi';
}): Promise<{ downloadId: number; releaseId: number }> {
  const releaseId = await upsertReleaseByGuid({
    indexerId: h.indexerId,
    indexerGuid: `guid-${opts.ref}`,
    seriesId: opts.seriesId,
    title: opts.ref,
    link: `magnet:${opts.ref}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
  const downloadId = await insertDownload({
    releaseId,
    client: opts.client ?? 'qbittorrent',
    clientRef: opts.ref,
  });
  await updateDownload(downloadId, {
    status: opts.status ?? 'failed',
    error: opts.error === undefined ? 'stalled-30m' : opts.error,
  });
  return { downloadId, releaseId };
}

async function adminBearer(): Promise<string> {
  const u = await insertUser({
    username: 'admin-retry',
    passwordHash: await hashPassword('pw-pw-pw-pw'),
    role: 'admin',
    mustChangePassword: false,
  });
  return (await issueMobileToken(u.id)).token;
}

async function userBearer(): Promise<string> {
  const u = await insertUser({
    username: 'user-retry',
    passwordHash: await hashPassword('pw-pw-pw-pw'),
    role: 'user',
    mustChangePassword: false,
  });
  return (await issueMobileToken(u.id)).token;
}

function oneReq(hash: string, token: string | null): Request {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`http://localhost:3000/api/downloads/${encodeURIComponent(hash)}/retry`, {
    method: 'POST',
    headers,
  });
}

function bulkReq(token: string | null, body?: unknown): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request('http://localhost:3000/api/downloads/retry-failed', {
    method: 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = (hash: string) => ({ params: Promise.resolve({ hash: encodeURIComponent(hash) }) });

async function searchJobsFor(seriesId: number): Promise<number> {
  const rows = await getDb().select().from(jobs).where(eq(jobs.kind, 'series_release_search'));
  return rows.filter((r) => JSON.parse(r.payloadJson).seriesId === seriesId).length;
}

describe('POST /api/downloads/{hash}/retry', () => {
  it('stalled: keeps the release (the watcher rejects on a second stall), removes without files', async () => {
    const { downloadId, releaseId } = await seedDownload({ ref: 'aaa', seriesId: h.seriesId });
    const res = await retryOne(oneReq('aaa', await adminBearer()), params('aaa'));
    expect(res.status).toBe(200);
    await expectShape(DownloadRetryResponse, res.clone(), 'POST /api/downloads/{hash}/retry');
    expect(await res.json()).toEqual({ queued: true, rejected: false });
    expect((await getRelease(releaseId))?.rejectedAt).toBeNull();
    expect((await getDownload(downloadId))?.status).toBe('superseded');
    expect(await searchJobsFor(h.seriesId)).toBe(1);
    expect(removeCalls).toEqual([{ kind: 'qbittorrent', ref: 'aaa', deleteFiles: false }]);
  });

  it('stalled twice: the watcher already rejected the release; retry reports it', async () => {
    const { releaseId } = await seedDownload({
      ref: 'rrr',
      seriesId: h.seriesId,
      client: 'rtorrent',
    });
    await markReleaseRejected(releaseId, 'stalled 2 times');
    const res = await retryOne(oneReq('rrr', await adminBearer()), params('rrr'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: true, rejected: true });
    expect((await getRelease(releaseId))?.rejectionReason).toBe('stalled 2 times');
    expect(removeCalls).toEqual([{ kind: 'rtorrent', ref: 'rrr', deleteFiles: false }]);
  });

  it('health_rejected: rejects the release and removes with files', async () => {
    const { downloadId, releaseId } = await seedDownload({
      ref: 'hhh',
      seriesId: h.seriesId,
      error: 'health check rejected release: wrong series',
    });
    const res = await retryOne(oneReq('hhh', await adminBearer()), params('hhh'));
    expect(await res.json()).toEqual({ queued: true, rejected: true });
    expect((await getRelease(releaseId))?.rejectionReason).toBe('retry: health_rejected');
    expect((await getDownload(downloadId))?.status).toBe('superseded');
    expect(removeCalls).toEqual([{ kind: 'qbittorrent', ref: 'hhh', deleteFiles: true }]);
  });

  it('keeps an existing rejection reason', async () => {
    const { releaseId } = await seedDownload({
      ref: 'rrr',
      seriesId: h.seriesId,
      error: 'health check rejected release: wrong series',
    });
    await markReleaseRejected(releaseId, 'health check: wrong series (detailed)');
    const before = (await getRelease(releaseId))?.rejectedAt;
    const res = await retryOne(oneReq('rrr', await adminBearer()), params('rrr'));
    expect(await res.json()).toEqual({ queued: true, rejected: true });
    const after = await getRelease(releaseId);
    expect(after?.rejectionReason).toBe('health check: wrong series (detailed)');
    expect(after?.rejectedAt).toEqual(before);
  });

  it('missing: no rejection, removes without files', async () => {
    const { downloadId, releaseId } = await seedDownload({
      ref: 'bbb',
      seriesId: h.seriesId,
      error: 'torrent missing from qbittorrent',
    });
    const res = await retryOne(oneReq('bbb', await adminBearer()), params('bbb'));
    expect(await res.json()).toEqual({ queued: true, rejected: false });
    expect((await getRelease(releaseId))?.rejectedAt).toBeNull();
    expect((await getDownload(downloadId))?.status).toBe('superseded');
    expect(removeCalls).toEqual([{ kind: 'qbittorrent', ref: 'bbb', deleteFiles: false }]);
  });

  it('suwayomi: decodes the ref and removes via the suwayomi client', async () => {
    const { downloadId } = await seedDownload({
      ref: '12:34',
      seriesId: h.seriesId,
      client: 'suwayomi',
      error: 'suwayomi download failed',
    });
    const res = await retryOne(oneReq('12:34', await adminBearer()), params('12:34'));
    expect(await res.json()).toEqual({ queued: true, rejected: false });
    expect((await getDownload(downloadId))?.status).toBe('superseded');
    expect(removeCalls).toEqual([{ kind: 'suwayomi', ref: '12:34', deleteFiles: false }]);
  });

  it('suwayomi stalled: does not reject, removes without files, supersedes, queues a search', async () => {
    const { downloadId, releaseId } = await seedDownload({
      ref: '56:78',
      seriesId: h.seriesId,
      client: 'suwayomi',
      error: 'stalled-15m',
    });
    const res = await retryOne(oneReq('56:78', await adminBearer()), params('56:78'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: true, rejected: false });
    expect((await getRelease(releaseId))?.rejectedAt).toBeNull();
    expect((await getDownload(downloadId))?.status).toBe('superseded');
    expect(removeCalls).toEqual([{ kind: 'suwayomi', ref: '56:78', deleteFiles: false }]);
    expect(await searchJobsFor(h.seriesId)).toBe(1);
  });

  it('non-reject kinds clear the release grab backoff', async () => {
    const { releaseId } = await seedDownload({
      ref: 'bo1',
      seriesId: h.seriesId,
      error: 'torrent missing from qbittorrent',
    });
    await recordGrabFailure(releaseId);
    expect((await getRelease(releaseId))?.grabFailedAt).not.toBeNull();
    await retryOne(oneReq('bo1', await adminBearer()), params('bo1'));
    const after = await getRelease(releaseId);
    expect(after?.grabFailedAt).toBeNull();
    expect(after?.grabAttempts).toBe(0);
  });

  it('skips a row detached from its client', async () => {
    const { downloadId } = await seedDownload({ ref: 'detached', seriesId: h.seriesId });
    const row = { ...(await getDownload(downloadId))!, detachedAt: new Date() };
    const out = await retryFailedDownload(row, { enqueue: true });
    expect(out.skipped).toBe(true);
    expect((await getDownload(downloadId))?.status).toBe('failed');
  });

  it('claims the row atomically: a second retry of the same row is skipped', async () => {
    const { downloadId } = await seedDownload({ ref: 'twice', seriesId: h.seriesId });
    const row = (await getDownload(downloadId))!;
    const first = await retryFailedDownload(row, { enqueue: true });
    expect(first).toEqual({ seriesId: h.seriesId, rejected: false, skipped: false });
    const second = await retryFailedDownload(row, { enqueue: true });
    expect(second).toEqual({ seriesId: null, rejected: false, skipped: true });
    expect(removeCalls).toHaveLength(1);
    expect(await searchJobsFor(h.seriesId)).toBe(1);
  });

  it('unmonitored series: retires the row without queueing a search', async () => {
    await updateSeries(h.seriesId, { monitoring: 'none' });
    const { downloadId } = await seedDownload({
      ref: 'unmon',
      seriesId: h.seriesId,
      error: 'torrent missing from qbittorrent',
    });
    const res = await retryOne(oneReq('unmon', await adminBearer()), params('unmon'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: false, rejected: false });
    expect((await getDownload(downloadId))?.status).toBe('superseded');
    expect(await searchJobsFor(h.seriesId)).toBe(0);
  });

  it('a client remove failure is ignored', async () => {
    __setDownloadClientForTests('qbittorrent', {
      ...fakeClient('qbittorrent'),
      remove: async () => {
        throw new Error('qbt down');
      },
    });
    const { downloadId } = await seedDownload({ ref: 'ccc', seriesId: h.seriesId });
    const res = await retryOne(oneReq('ccc', await adminBearer()), params('ccc'));
    expect(res.status).toBe(200);
    expect((await getDownload(downloadId))?.status).toBe('superseded');
  });

  it('409 and untouched for a row that is not failed', async () => {
    const { downloadId, releaseId } = await seedDownload({
      ref: 'ddd',
      seriesId: h.seriesId,
      status: 'downloading',
      error: null,
    });
    const res = await retryOne(oneReq('ddd', await adminBearer()), params('ddd'));
    expect(res.status).toBe(409);
    await expectShape(MessageResponse, res, 'POST /api/downloads/{hash}/retry 409');
    expect((await getDownload(downloadId))?.status).toBe('downloading');
    expect((await getRelease(releaseId))?.rejectedAt).toBeNull();
    expect(removeCalls).toEqual([]);
    expect(await searchJobsFor(h.seriesId)).toBe(0);
  });

  it('404 for an unknown ref', async () => {
    const res = await retryOne(oneReq('nope', await adminBearer()), params('nope'));
    expect(res.status).toBe(404);
    await expectShape(MessageResponse, res, 'POST /api/downloads/{hash}/retry 404');
  });

  it('orphaned release (series deleted): supersedes without queueing a search', async () => {
    const { downloadId } = await seedDownload({
      ref: 'eee',
      seriesId: null,
      error: 'torrent missing from qbittorrent',
    });
    const res = await retryOne(oneReq('eee', await adminBearer()), params('eee'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: false, rejected: false });
    expect((await getDownload(downloadId))?.status).toBe('superseded');
    const all = await getDb().select().from(jobs).where(eq(jobs.kind, 'series_release_search'));
    expect(all).toHaveLength(0);
  });

  it('403 for a non-admin Bearer, 401 without auth', async () => {
    await seedDownload({ ref: 'fff', seriesId: h.seriesId });
    const forbidden = await retryOne(oneReq('fff', await userBearer()), params('fff'));
    expect(forbidden.status).toBe(403);
    await expectShape(MessageResponse, forbidden, 'POST /api/downloads/{hash}/retry 403');
    const anon = await retryOne(oneReq('fff', null), params('fff'));
    expect(anon.status).toBe(401);
    await expectShape(MessageResponse, anon, 'POST /api/downloads/{hash}/retry 401');
    expect(removeCalls).toEqual([]);
  });
});

describe('POST /api/downloads/retry-failed', () => {
  async function seedThree(): Promise<number> {
    const otherSeries = await insertSeries({
      anilistId: 2,
      status: 'releasing',
      rootPath: '/media/comics/Other',
      qualityProfileId: h.qpId,
      titleEnglish: 'Other',
    });
    await seedDownload({ ref: 's1', seriesId: h.seriesId });
    await seedDownload({ ref: 's2', seriesId: otherSeries });
    await seedDownload({
      ref: 'm1',
      seriesId: h.seriesId,
      error: 'torrent missing from qbittorrent',
    });
    // Not failed: never touched by bulk retry.
    await seedDownload({ ref: 'd1', seriesId: h.seriesId, status: 'downloading', error: null });
    return otherSeries;
  }

  it('retries every failed row and queues one search per series', async () => {
    const otherSeries = await seedThree();
    const token = await adminBearer();
    const res = await retryBulk(bulkReq(token));
    expect(res.status).toBe(200);
    await expectShape(
      DownloadsRetryFailedResponse,
      res.clone(),
      'POST /api/downloads/retry-failed',
    );
    expect(await res.json()).toEqual({ retried: 3, searches: 2 });
    expect(await searchJobsFor(h.seriesId)).toBe(1);
    expect(await searchJobsFor(otherSeries)).toBe(1);
    const active = await getDb().select().from(downloads).where(eq(downloads.clientRef, 'd1'));
    expect(active[0]?.status).toBe('downloading');

    const again = await retryBulk(bulkReq(token, {}));
    expect(await again.json()).toEqual({ retried: 0, searches: 0 });
  });

  it('filters by kind', async () => {
    await seedThree();
    const res = await retryBulk(bulkReq(await adminBearer(), { kind: 'stalled' }));
    expect(await res.json()).toEqual({ retried: 2, searches: 2 });
    const missing = await getDb().select().from(downloads).where(eq(downloads.clientRef, 'm1'));
    expect(missing[0]?.status).toBe('failed');
  });

  it('does not count a search for an unmonitored series', async () => {
    const otherSeries = await seedThree();
    await updateSeries(otherSeries, { monitoring: 'none' });
    const res = await retryBulk(bulkReq(await adminBearer()));
    expect(await res.json()).toEqual({ retried: 3, searches: 1 });
    expect(await searchJobsFor(h.seriesId)).toBe(1);
    expect(await searchJobsFor(otherSeries)).toBe(0);
  });

  it('400 for invalid JSON', async () => {
    const token = await adminBearer();
    const res = await retryBulk(
      new Request('http://localhost:3000/api/downloads/retry-failed', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: '{not json',
      }),
    );
    expect(res.status).toBe(400);
    await expectShape(MessageResponse, res, 'POST /api/downloads/retry-failed 400');
  });

  it('a failing row is skipped and the other rows still get their search', async () => {
    const otherSeries = await seedThree();
    const bad = await getDb().select().from(downloads).where(eq(downloads.clientRef, 's2'));
    failSupersede.id = bad[0]!.id;
    const res = await retryBulk(bulkReq(await adminBearer()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ retried: 2, searches: 1 });
    expect(await searchJobsFor(h.seriesId)).toBe(1);
    expect(await searchJobsFor(otherSeries)).toBe(0);
    expect((await getDownload(bad[0]!.id))?.status).toBe('failed');
  });

  it('400 for an unknown kind', async () => {
    const res = await retryBulk(bulkReq(await adminBearer(), { kind: 'bogus' }));
    expect(res.status).toBe(400);
  });

  it('403 for a non-admin Bearer, 401 without auth', async () => {
    await seedThree();
    expect((await retryBulk(bulkReq(await userBearer()))).status).toBe(403);
    expect((await retryBulk(bulkReq(null))).status).toBe(401);
    expect(removeCalls).toEqual([]);
  });
});

describe('retry routes behind the auth gate', () => {
  it('lets a Bearer token through and rejects anonymous calls', async () => {
    const token = await userBearer();
    for (const url of [
      'http://localhost:3000/api/downloads/abc/retry',
      'http://localhost:3000/api/downloads/retry-failed',
    ]) {
      const anon = await proxy(new NextRequest(url, { method: 'POST' }));
      expect(anon.status).toBe(401);
      const withToken = await proxy(
        new NextRequest(url, { method: 'POST', headers: { authorization: `Bearer ${token}` } }),
      );
      expect(withToken.status).toBe(200);
    }
  });
});
