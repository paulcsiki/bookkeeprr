import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { closeDb, getDb } from '@/server/db/client.js';
import { seedDefaultQualityProfile } from '@/server/db/quality-profiles.js';
import { GET as listGet, POST as listPost } from '@/app/api/series/route.js';
import { getSeries, insertSeries } from '@/server/db/series.js';
import {
  GET as singleGet,
  PATCH as singlePatch,
  DELETE as singleDel,
} from '@/app/api/series/[id]/route.js';
import { enqueueJob, listJobsByKind } from '@/server/db/jobs.js';
import { expectShape } from '../../helpers/assert-spec';
import {
  SeriesConflictResponse,
  SeriesCreateResponse,
  SeriesDetailResponse,
  SeriesListResponse,
  SeriesRow,
  SeriesRowWithGroupPath,
} from '@/server/openapi/schemas/series';
import { ErrorResponse } from '@/server/openapi/schemas/common';
import { createGroup } from '@/server/db/library-groups';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';

let tmp: string;
let qpId: number;
/** PATCH / DELETE /api/series/{id} are admin-only. */
let adminCookie: string;

beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'bk-api-'));
  process.env.BOOKKEEPRR_DB_PATH = join(tmp, 'test.db');
  migrate(getDb(), { migrationsFolder: './drizzle' });
  qpId = await seedDefaultQualityProfile();
  const admin = await insertUser({
    username: 'admin',
    passwordHash: 'x',
    role: 'admin',
    mustChangePassword: false,
  });
  const session = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  adminCookie = `bookkeeprr_session=${session.token}`;
});
afterEach(() => {
  closeDb();
  rmSync(tmp, { recursive: true, force: true });
});

function reqJson(method: string, body?: unknown): Request {
  return new Request('http://localhost/api/series', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function reqIdJson(id: number, method: string, body?: unknown): NextRequest {
  // NextRequest (not bare Request) so the GET handler's requireUserId() can read
  // cookies. Unauthenticated here → userId null → empty read states.
  // PATCH / DELETE are admin-only, so those carry an admin session.
  const auth: Record<string, string> = method === 'GET' ? {} : { cookie: adminCookie };
  return new NextRequest(`http://localhost/api/series/${id}`, {
    method,
    headers: { 'content-type': 'application/json', ...auth },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('/api/series', () => {
  it('GET returns empty list initially', async () => {
    const res = await listGet(new NextRequest('http://localhost/api/series'));
    expect(res.status).toBe(200);
    await expectShape(SeriesListResponse, res, 'GET /api/series');
    const body = (await res.json()) as { rows: unknown[]; total: number };
    expect(body.rows).toEqual([]);
    expect(body.total).toBe(0);
  });

  it('POST creates and returns 201', async () => {
    const res = await listPost(
      reqJson('POST', {
        anilistId: 1,
        status: 'releasing',
        rootPath: '/media/comics/Test',
        qualityProfileId: qpId,
        titleEnglish: 'Test',
      }),
    );
    expect(res.status).toBe(201);
    await expectShape(SeriesCreateResponse, res, 'POST /api/series');
    const body = await res.json();
    expect(body.id).toBeGreaterThan(0);
    expect(body.titleEnglish).toBe('Test');
  });

  it('POST 400 on invalid payload', async () => {
    const res = await listPost(reqJson('POST', { anilistId: 'nope' }));
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'POST /api/series');
  });

  it('GET /[id] returns the series', async () => {
    const create = await listPost(
      reqJson('POST', {
        anilistId: 2,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const { id } = await create.json();
    const res = await singleGet(reqIdJson(id, 'GET'), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(200);
    await expectShape(SeriesDetailResponse, res, 'GET /api/series/{id}');
    expect((await res.json()).id).toBe(id);
  });

  it('GET /[id] returns each volume cover proxied through /api/img', async () => {
    const create = await listPost(
      reqJson('POST', {
        anilistId: 3,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const { id } = await create.json();
    const { insertVolume } = await import('@/server/db/volumes.js');
    const cover = 'https://uploads.mangadex.org/covers/xyz/v1.jpg';
    await insertVolume({
      seriesId: id,
      number: 1,
      title: 'Volume 1',
      releaseDate: new Date('2005-04-01T00:00:00Z'),
      metadataJson: JSON.stringify({ coverUrl: cover }),
    });
    const res = await singleGet(reqIdJson(id, 'GET'), {
      params: Promise.resolve({ id: String(id) }),
    });
    const body = await res.json();
    const vol = body.volumesList[0];
    expect(vol.coverUrl).toBe(`/api/img?u=${encodeURIComponent(cover)}`);
    expect(vol.publishedAt).toBe('2005-04-01T00:00:00.000Z');
    // No library file yet -> not owned, no readable file id.
    expect(vol.status).toBe('wanted');
    expect(vol.libraryFileId).toBeNull();
  });

  it('GET /[id] returns 404 for missing id', async () => {
    const res = await singleGet(reqIdJson(9999, 'GET'), {
      params: Promise.resolve({ id: '9999' }),
    });
    expect(res.status).toBe(404);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}');
  });

  it('PATCH /[id] mutates fields', async () => {
    const create = await listPost(
      reqJson('POST', {
        anilistId: 3,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const { id } = await create.json();
    const res = await singlePatch(reqIdJson(id, 'PATCH', { monitoring: 'missing' }), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(200);
    await expectShape(SeriesRow, res, 'PATCH /api/series/{id}');
    expect((await res.json()).monitoring).toBe('missing');
  });

  it('PATCH coerces missing -> all and future -> none for single books', async () => {
    const create = await listPost(
      reqJson('POST', {
        contentType: 'audiobook',
        title: 'Single',
        author: 'A',
        qualityProfileId: qpId,
      }),
    );
    const { id } = (await create.json()) as { id: number };
    const p = (monitoring: string) =>
      singlePatch(reqIdJson(id, 'PATCH', { monitoring }), {
        params: Promise.resolve({ id: String(id) }),
      });
    expect((await (await p('future')).json()).monitoring).toBe('none');
    expect((await (await p('missing')).json()).monitoring).toBe('all');
  });

  it('PATCH monitoring clears an automatic monitoring switch', async () => {
    const id = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Auto',
      status: 'finished',
      rootPath: '/m/auto',
      qualityProfileId: qpId,
      monitoring: 'none',
    });
    getDb()
      .$client.prepare('UPDATE series SET monitoring_auto_disabled_at = ? WHERE id = ?')
      .run(Date.now(), id);
    const res = await singlePatch(reqIdJson(id, 'PATCH', { monitoring: 'all' }), {
      params: Promise.resolve({ id: String(id) }),
    });
    const body = await expectShape(SeriesRow, res, 'PATCH /api/series/{id}');
    expect(body.monitoringAutoDisabledAt).toBeNull();
  });

  describe('PATCH monitoring change queues the release search', () => {
    async function seed(monitoring: 'future' | 'all' | 'none'): Promise<number> {
      const create = await listPost(
        reqJson('POST', {
          anilistId: 70,
          status: 'releasing',
          rootPath: '/x',
          qualityProfileId: qpId,
        }),
      );
      const { id } = await create.json();
      await singlePatch(reqIdJson(id, 'PATCH', { monitoring }), {
        params: Promise.resolve({ id: String(id) }),
      });
      // Start from a clean queue so only the PATCH under test counts.
      getDb().$client.prepare(`DELETE FROM jobs WHERE kind = 'series_release_search'`).run();
      return id;
    }
    const patch = (id: number, body: unknown) =>
      singlePatch(reqIdJson(id, 'PATCH', body), { params: Promise.resolve({ id: String(id) }) });
    const searches = async () => (await listJobsByKind('series_release_search')).length;

    it('future -> all enqueues exactly one search (and dedupes a repeat)', async () => {
      const id = await seed('future');
      expect((await patch(id, { monitoring: 'all' })).status).toBe(200);
      expect(await searches()).toBe(1);
      await patch(id, { monitoring: 'future' });
      await patch(id, { monitoring: 'all' });
      expect(await searches()).toBe(1);
    });

    it('a title-only PATCH enqueues nothing', async () => {
      const id = await seed('all');
      await patch(id, { titleEnglish: 'Renamed' });
      expect(await searches()).toBe(0);
    });

    it('a PATCH that keeps the same monitoring enqueues nothing', async () => {
      const id = await seed('all');
      await patch(id, { monitoring: 'all' });
      expect(await searches()).toBe(0);
    });

    it('a change to none enqueues nothing', async () => {
      const id = await seed('all');
      await patch(id, { monitoring: 'none' });
      expect(await searches()).toBe(0);
    });
  });

  it('PATCH rejects immutable fields', async () => {
    const create = await listPost(
      reqJson('POST', {
        anilistId: 4,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const { id } = await create.json();
    const res = await singlePatch(reqIdJson(id, 'PATCH', { anilistId: 999 }), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'PATCH /api/series/{id}');
  });

  it('POST 409 on duplicate anilistId', async () => {
    await listPost(
      reqJson('POST', {
        anilistId: 42,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const res = await listPost(
      reqJson('POST', {
        anilistId: 42,
        status: 'releasing',
        rootPath: '/y',
        qualityProfileId: qpId,
      }),
    );
    expect(res.status).toBe(409);
    await expectShape(SeriesConflictResponse, res, 'POST /api/series');
  });

  it('POST 409 names the existing series id', async () => {
    const first = await listPost(
      reqJson('POST', {
        contentType: 'audiobook',
        asin: 'B0DUPE0001',
        title: 'Dupe',
        author: 'A',
        qualityProfileId: qpId,
      }),
    );
    const { id } = (await first.json()) as { id: number };
    const res = await listPost(
      reqJson('POST', {
        contentType: 'audiobook',
        asin: 'B0DUPE0001',
        title: 'Dupe again',
        author: 'A',
        qualityProfileId: qpId,
      }),
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; id?: number };
    expect(body.error).toBe('series already exists');
    expect(body.id).toBe(id);
  });

  describe('POST 409 for identities without a unique index', () => {
    async function twice(body: Record<string, unknown>, second?: Record<string, unknown>) {
      const first = await listPost(reqJson('POST', { qualityProfileId: qpId, ...body }));
      expect(first.status).toBe(201);
      const { id } = (await first.json()) as { id: number };
      const res = await listPost(reqJson('POST', { qualityProfileId: qpId, ...(second ?? body) }));
      return { id, res };
    }

    it('MangaDex-only manga', async () => {
      const { id, res } = await twice({
        contentType: 'manga',
        mangadexId: 'md-dupe',
        titleEnglish: 'Md',
        status: 'releasing',
      });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { id: number }).id).toBe(id);
    });

    it('NovelUpdates-only light novel', async () => {
      // Different AniList ids, same NovelUpdates slug (an AniList id avoids the
      // create-time NovelUpdates scrape).
      const { id, res } = await twice(
        {
          contentType: 'light_novel',
          anilistId: 801,
          novelUpdatesSlug: 'nu-dupe',
          titleEnglish: 'N',
        },
        {
          contentType: 'light_novel',
          anilistId: 802,
          novelUpdatesSlug: 'nu-dupe',
          titleEnglish: 'N',
        },
      );
      expect(res.status).toBe(409);
      expect(((await res.json()) as { id: number }).id).toBe(id);
    });

    it('audiobook without ASIN by title + author (case-insensitive)', async () => {
      const { id, res } = await twice(
        { contentType: 'audiobook', title: 'Quiet Book', author: 'Jane Doe' },
        { contentType: 'audiobook', title: 'quiet book ', author: 'JANE DOE' },
      );
      expect(res.status).toBe(409);
      await expectShape(SeriesConflictResponse, res, 'POST /api/series');
      void id;
    });

    it('allows a same-title audiobook by another author', async () => {
      const { res } = await twice(
        { contentType: 'audiobook', title: 'Shared Title', author: 'A' },
        { contentType: 'audiobook', title: 'Shared Title', author: 'B' },
      );
      expect(res.status).toBe(201);
    });
  });

  it('POST 422 on bad qualityProfileId', async () => {
    const res = await listPost(
      reqJson('POST', {
        anilistId: 43,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: 99999,
      }),
    );
    expect(res.status).toBe(422);
    await expectShape(ErrorResponse, res, 'POST /api/series');
  });

  it('DELETE /[id] removes the series', async () => {
    const create = await listPost(
      reqJson('POST', {
        anilistId: 5,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const { id } = await create.json();
    const res = await singleDel(reqIdJson(id, 'DELETE'), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(204);
    const after = await singleGet(reqIdJson(id, 'GET'), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(after.status).toBe(404);
  });

  it('GET /[id] returns hydrating:false when no active job', async () => {
    // Insert directly (no POST route) so no hydrate jobs are enqueued.
    const id = await insertSeries({
      contentType: 'manga',
      anilistId: 600,
      status: 'releasing',
      rootPath: '/x',
      qualityProfileId: qpId,
    });
    const res = await singleGet(reqIdJson(id, 'GET'), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(200);
    await expectShape(SeriesDetailResponse, res, 'GET /api/series/{id}');
    const body = await res.json();
    expect(body.hydrating).toBe(false);
  });

  it('GET /[id] returns hydrating:true when a pending metadata-hydrate job exists', async () => {
    const id = await insertSeries({
      contentType: 'manga',
      anilistId: 700,
      status: 'releasing',
      rootPath: '/x',
      qualityProfileId: qpId,
    });
    await enqueueJob('metadata_hydrate', { seriesId: id });
    const res = await singleGet(reqIdJson(id, 'GET'), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(200);
    await expectShape(SeriesDetailResponse, res, 'GET /api/series/{id}');
    const body = await res.json();
    expect(body.hydrating).toBe(true);
  });

  it('GET /[id] returns hydrating:false for a job belonging to a different series', async () => {
    const id1 = await insertSeries({
      contentType: 'manga',
      anilistId: 800,
      status: 'releasing',
      rootPath: '/x',
      qualityProfileId: qpId,
    });
    const id2 = await insertSeries({
      contentType: 'manga',
      anilistId: 900,
      status: 'releasing',
      rootPath: '/y',
      qualityProfileId: qpId,
    });
    // Enqueue a job for id2 only; id1 should still report hydrating:false.
    await enqueueJob('metadata_hydrate', { seriesId: id2 });
    const res = await singleGet(reqIdJson(id1, 'GET'), {
      params: Promise.resolve({ id: String(id1) }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hydrating).toBe(false);
  });
});

describe('/api/series — library groups', () => {
  /** Seed 'Engineering / Architecture' and return the leaf (Architecture) id. */
  async function seedNestedGroup(): Promise<{ rootId: number; leafId: number }> {
    const root = await createGroup('Engineering', null);
    const leaf = await createGroup('Architecture', root.id);
    return { rootId: root.id, leafId: leaf.id };
  }

  it('POST with groupId persists it and returns groupId + groupPath', async () => {
    const { leafId } = await seedNestedGroup();
    const res = await listPost(
      reqJson('POST', {
        anilistId: 101,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
        titleEnglish: 'Grouped',
        groupId: leafId,
      }),
    );
    expect(res.status).toBe(201);
    const body = await expectShape(SeriesCreateResponse, res, 'POST /api/series');
    expect(body).toMatchObject({ groupId: leafId, groupPath: 'Engineering / Architecture' });
    const row = await getSeries((body as { id: number }).id);
    expect(row?.groupId).toBe(leafId);
  });

  it('POST with unknown groupId → 422', async () => {
    const res = await listPost(
      reqJson('POST', {
        anilistId: 102,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
        groupId: 9999,
      }),
    );
    expect(res.status).toBe(422);
    await expectShape(ErrorResponse, res, 'POST /api/series');
  });

  it('PATCH {groupId} moves the series into the group', async () => {
    const { leafId } = await seedNestedGroup();
    const create = await listPost(
      reqJson('POST', {
        anilistId: 103,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const { id } = await create.json();
    const res = await singlePatch(reqIdJson(id, 'PATCH', { groupId: leafId }), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(200);
    const body = await expectShape(SeriesRowWithGroupPath, res, 'PATCH /api/series/{id}');
    expect(body.groupId).toBe(leafId);
    expect(body.groupPath).toBe('Engineering / Architecture');
    const row = await getSeries(id);
    expect(row?.groupId).toBe(leafId);
  });

  it('PATCH {groupId: null} ungroups the series', async () => {
    const { leafId } = await seedNestedGroup();
    const create = await listPost(
      reqJson('POST', {
        anilistId: 104,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
        groupId: leafId,
      }),
    );
    const { id } = await create.json();
    const res = await singlePatch(reqIdJson(id, 'PATCH', { groupId: null }), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(200);
    const body = await expectShape(SeriesRowWithGroupPath, res, 'PATCH /api/series/{id}');
    expect(body.groupId).toBeNull();
    expect(body.groupPath).toBe('');
    const row = await getSeries(id);
    expect(row?.groupId).toBeNull();
  });

  it('PATCH with unknown groupId → 422 (no fields applied)', async () => {
    const create = await listPost(
      reqJson('POST', {
        anilistId: 105,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
      }),
    );
    const { id } = await create.json();
    const res = await singlePatch(reqIdJson(id, 'PATCH', { groupId: 9999 }), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(422);
    await expectShape(ErrorResponse, res, 'PATCH /api/series/{id}');
    const row = await getSeries(id);
    expect(row?.groupId).toBeNull();
  });

  it('GET list rows carry groupId + groupPath (grouped and ungrouped)', async () => {
    const { leafId } = await seedNestedGroup();
    const grouped = await listPost(
      reqJson('POST', {
        anilistId: 106,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
        titleEnglish: 'In Group',
        groupId: leafId,
      }),
    );
    const { id: groupedId } = await grouped.json();
    const ungrouped = await listPost(
      reqJson('POST', {
        anilistId: 107,
        status: 'releasing',
        rootPath: '/y',
        qualityProfileId: qpId,
        titleEnglish: 'No Group',
      }),
    );
    const { id: ungroupedId } = await ungrouped.json();
    const res = await listGet(new NextRequest('http://localhost/api/series'));
    expect(res.status).toBe(200);
    const body = await expectShape(SeriesListResponse, res, 'GET /api/series');
    const inGroup = body.rows.find((r) => r.id === groupedId);
    const noGroup = body.rows.find((r) => r.id === ungroupedId);
    expect(inGroup).toMatchObject({ groupId: leafId, groupPath: 'Engineering / Architecture' });
    expect(noGroup).toMatchObject({ groupId: null, groupPath: '' });
  });

  it('GET detail carries groupId + groupPath', async () => {
    const { leafId } = await seedNestedGroup();
    const create = await listPost(
      reqJson('POST', {
        anilistId: 108,
        status: 'releasing',
        rootPath: '/x',
        qualityProfileId: qpId,
        groupId: leafId,
      }),
    );
    const { id } = await create.json();
    const res = await singleGet(reqIdJson(id, 'GET'), {
      params: Promise.resolve({ id: String(id) }),
    });
    expect(res.status).toBe(200);
    const body = await expectShape(SeriesDetailResponse, res, 'GET /api/series/{id}');
    expect(body.groupId).toBe(leafId);
    expect(body.groupPath).toBe('Engineering / Architecture');
  });
});

describe('POST /api/series — content-type', () => {
  it('omitted contentType defaults to manga', async () => {
    const res = await listPost(
      reqJson('POST', {
        anilistId: 12345,
        qualityProfileId: qpId,
        status: 'releasing',
        rootPath: '/x',
      }),
    );
    expect(res.status).toBeLessThan(400);
    const body = await res.json();
    const row = await getSeries(body.id);
    expect(row?.contentType).toBe('manga');
  });

  it('accepts contentType=ebook single book via new ebook arm', async () => {
    const res = await listPost(
      reqJson('POST', {
        contentType: 'ebook',
        flow: 'single',
        olid: 'OL99999W',
        title: 'X',
        author: 'Author',
        qualityProfileId: qpId,
      }),
    );
    expect(res.status).toBeLessThan(400);
  });

  it('derives an ebook root path under the configured media root', async () => {
    const prev = process.env.BOOKKEEPRR_MEDIA_ROOT;
    process.env.BOOKKEEPRR_MEDIA_ROOT = '/data';
    try {
      const res = await listPost(
        reqJson('POST', {
          contentType: 'ebook',
          flow: 'single',
          olid: 'OL123W',
          title: 'Dune',
          author: 'Frank Herbert',
          qualityProfileId: qpId,
        }),
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as { id: number };
      const row = await getSeries(body.id);
      expect(row?.rootPath).toBe('/data/books/Frank Herbert/Dune');
    } finally {
      if (prev === undefined) delete process.env.BOOKKEEPRR_MEDIA_ROOT;
      else process.env.BOOKKEEPRR_MEDIA_ROOT = prev;
    }
  });

  it('derives a manga root under the per-type library root when none is sent', async () => {
    const { contentTypePathsSetting } = await import('@/server/db/settings/library');
    const current = await contentTypePathsSetting.get();
    await contentTypePathsSetting.set({
      ...current,
      manga: { libraryRoot: '/mnt/manga', qbtCategory: '' },
    });
    const res = await listPost(
      reqJson('POST', {
        contentType: 'manga',
        anilistId: 9911,
        titleEnglish: 'Berserk',
        status: 'releasing',
        qualityProfileId: qpId,
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { rootPath: string };
    expect(body.rootPath).toBe('/mnt/manga/Berserk');
  });

  it('rejects unknown contentType with 400', async () => {
    const res = await listPost(
      reqJson('POST', {
        contentType: 'novel',
        anilistId: null,
        qualityProfileId: qpId,
        status: 'releasing',
        rootPath: '/x',
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe('members manage the series they added', () => {
  async function member(name: string): Promise<string> {
    const u = await insertUser({
      username: name,
      passwordHash: 'x',
      role: 'user',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    return `bookkeeprr_session=${s.token}`;
  }
  function withCookie(url: string, method: string, cookie: string, body?: unknown): NextRequest {
    return new NextRequest(url, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const p = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

  it('the adder may PATCH, refresh and DELETE; another member gets 403', async () => {
    const alice = await member('alice');
    const bob = await member('bob');
    const create = await listPost(
      withCookie('http://localhost/api/series', 'POST', alice, {
        contentType: 'audiobook',
        title: 'Alice Book',
        author: 'A',
        qualityProfileId: qpId,
      }),
    );
    expect(create.status).toBe(201);
    const row = (await create.json()) as { id: number; addedByUserId: number | null };
    expect(row.addedByUserId).toBeTypeOf('number');
    const url = `http://localhost/api/series/${row.id}`;

    const bobPatch = await singlePatch(
      withCookie(url, 'PATCH', bob, { monitoring: 'none' }),
      p(row.id),
    );
    expect(bobPatch.status).toBe(403);

    const alicePatch = await singlePatch(
      withCookie(url, 'PATCH', alice, { monitoring: 'none' }),
      p(row.id),
    );
    expect(alicePatch.status).toBe(200);

    const { POST: refresh } = await import('@/app/api/series/[id]/refresh-metadata/route');
    const r = await refresh(withCookie(`${url}/refresh-metadata`, 'POST', alice), p(row.id));
    expect(r.status).toBe(202);

    const bobDel = await singleDel(withCookie(url, 'DELETE', bob), p(row.id));
    expect(bobDel.status).toBe(403);
    const aliceDel = await singleDel(withCookie(url, 'DELETE', alice), p(row.id));
    expect(aliceDel.status).toBeLessThan(300);
  });

  it('a series without an adder stays admin only', async () => {
    const carol = await member('carol');
    const id = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Legacy',
      status: 'releasing',
      rootPath: '/m/legacy',
      qualityProfileId: qpId,
    });
    const res = await singlePatch(
      withCookie(`http://localhost/api/series/${id}`, 'PATCH', carol, { monitoring: 'none' }),
      p(id),
    );
    expect(res.status).toBe(403);
  });
});
