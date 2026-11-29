import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { getDb } from '@/server/db/client';
import { downloads } from '@/server/db/schema';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';
import { proxy } from '@/proxy';
import { GET } from '@/app/api/downloads/counts/route';
import { expectShape } from '../../helpers/assert-spec';
import { DownloadsCountsResponse } from '@/server/openapi/schemas/downloads';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
});
afterEach(() => h.cleanup());

const HOUR = 3_600_000;

async function seedRow(
  guid: string,
  status: 'queued' | 'downloading' | 'failed' | 'imported',
  addedAt: Date,
  completedAt: Date | null = null,
): Promise<void> {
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
  await getDb()
    .insert(downloads)
    .values({ releaseId, client: 'qbittorrent', clientRef: guid, status, addedAt, completedAt });
}

describe('GET /api/downloads/counts', () => {
  it('counts active, failed and recent failures', async () => {
    const now = new Date();
    await seedRow('d1', 'downloading', now);
    await seedRow('d2', 'downloading', now);
    await seedRow('q1', 'queued', now);
    await seedRow('i1', 'imported', now);
    await seedRow(
      'f1',
      'failed',
      new Date(now.getTime() - 2 * HOUR),
      new Date(now.getTime() - HOUR),
    );
    await seedRow(
      'f2',
      'failed',
      new Date(now.getTime() - 73 * HOUR),
      new Date(now.getTime() - 72 * HOUR),
    );
    const res = await GET();
    await expectShape(DownloadsCountsResponse, res, 'GET /api/downloads/counts');
    expect(await res.json()).toEqual({ active: 3, failed: 2, failedRecent: 1 });
  });

  it('returns zeros when there are no downloads', async () => {
    const res = await GET();
    expect(await res.json()).toEqual({ active: 0, failed: 0, failedRecent: 0 });
  });
});

describe('GET /api/downloads/counts auth gate', () => {
  const url = 'http://localhost:3000/api/downloads/counts';

  it('401 without credentials', async () => {
    await insertUser({
      username: 'u',
      passwordHash: await hashPassword('pw-pw-pw-pw'),
      role: 'admin',
      mustChangePassword: false,
    });
    const r = await proxy(new NextRequest(url));
    expect(r.status).toBe(401);
  });

  it('200 with a Bearer token', async () => {
    const user = await insertUser({
      username: 'u',
      passwordHash: await hashPassword('pw-pw-pw-pw'),
      role: 'admin',
      mustChangePassword: false,
    });
    const { token } = await issueMobileToken(user.id);
    const r = await proxy(new NextRequest(url, { headers: { authorization: `Bearer ${token}` } }));
    expect(r.status).toBe(200);
    expect((await GET()).status).toBe(200);
  });
});
