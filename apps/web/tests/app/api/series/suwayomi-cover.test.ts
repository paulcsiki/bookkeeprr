import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../../integration/helpers/seed';
import { expectShape } from '../../../helpers/assert-spec';
import { ErrorResponse } from '@/server/openapi/schemas/common';
import { GET } from '@/app/api/series/[id]/suwayomi-cover/route';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
} from '@/server/integrations/suwayomi';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { insertSeries } from '@/server/db/series';
import { confirmLink, upsertProposedLink } from '@/server/db/suwayomi-links';
import { insertUser } from '@/server/db/users';
import { issueMobileToken } from '@/server/mobile/tokens';
import { hashPassword } from '@/server/auth/password';

const ORIGIN = 'http://suwayomi:4567';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

let h: SeedHandle;
let member: Record<string, string>;
let fetched: string[];
let upstreamType: string | null;

async function configure(): Promise<void> {
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: ORIGIN,
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
}

async function chapterSeries(): Promise<number> {
  return insertSeries({
    status: 'releasing',
    rootPath: `/media/comics/S${Math.random()}`,
    qualityProfileId: h.qpId,
    titleEnglish: 'Linked',
    granularity: 'chapter',
  });
}

const TARGET = {
  sourceId: '100',
  sourceName: 'Source A',
  mangaId: 42,
  mangaTitle: 'Linked',
  mangaUrl: '/manga/42',
  thumbnailUrl: '/api/v1/manga/42/thumbnail',
  chapterCount: 10,
};

function call(id: number | string, qs = ''): Promise<Response> {
  return GET(new Request(`http://t/api/series/${id}/suwayomi-cover${qs}`, { headers: member }), {
    params: Promise.resolve({ id: String(id) }),
  });
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const u = await insertUser({
    username: 'bob',
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  member = { authorization: `Bearer ${(await issueMobileToken(u.id)).token}` };
  fetched = [];
  upstreamType = 'image/png';
  __setSuwayomiFetcherForTests(async (url) => {
    fetched.push(url);
    return {
      ok: true,
      status: 200,
      text: async () => '',
      arrayBuffer: async () => PNG.buffer as ArrayBuffer,
      headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? upstreamType : null) },
    };
  });
});
afterEach(() => {
  __resetSuwayomiForTests();
  h.cleanup();
});

describe('GET /api/series/[id]/suwayomi-cover', () => {
  it("streams a linked series' thumbnail to a non-admin", async () => {
    await configure();
    const id = await chapterSeries();
    expect(await confirmLink(id, TARGET)).not.toBeNull();
    const res = await call(id);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    expect(fetched).toEqual([`${ORIGIN}/api/v1/manga/42/thumbnail`]);
  });

  it('ignores any query string (not an open proxy)', async () => {
    await configure();
    const id = await chapterSeries();
    await confirmLink(id, TARGET);
    const res = await call(id, `?u=${encodeURIComponent('http://evil.example/x.png')}`);
    expect(res.status).toBe(200);
    expect(fetched).toEqual([`${ORIGIN}/api/v1/manga/42/thumbnail`]);
  });

  it('falls back to the manga id when the link has no usable thumbnail', async () => {
    await configure();
    const id = await chapterSeries();
    await confirmLink(id, { ...TARGET, thumbnailUrl: 'http://evil.example/x.png' });
    const res = await call(id);
    expect(res.status).toBe(200);
    expect(fetched).toEqual([`${ORIGIN}/api/v1/manga/42/thumbnail`]);
  });

  it('404 for a series without a link', async () => {
    await configure();
    const id = await chapterSeries();
    const res = await call(id);
    expect(res.status).toBe(404);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}/suwayomi-cover');
    expect(fetched).toEqual([]);
  });

  it('404 for a link that is only proposed', async () => {
    await configure();
    const id = await chapterSeries();
    await upsertProposedLink({ ...TARGET, seriesId: id, score: 0.9 });
    const res = await call(id);
    expect(res.status).toBe(404);
    expect(fetched).toEqual([]);
  });

  it('400 for a non-numeric id', async () => {
    const res = await call('abc');
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}/suwayomi-cover');
  });

  it('503 when Suwayomi is not configured', async () => {
    const id = await chapterSeries();
    await confirmLink(id, TARGET);
    const res = await call(id);
    expect(res.status).toBe(503);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}/suwayomi-cover');
  });

  it('502 when upstream does not return an image', async () => {
    await configure();
    const id = await chapterSeries();
    await confirmLink(id, TARGET);
    upstreamType = 'text/html';
    const res = await call(id);
    expect(res.status).toBe(502);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}/suwayomi-cover');
  });
});
