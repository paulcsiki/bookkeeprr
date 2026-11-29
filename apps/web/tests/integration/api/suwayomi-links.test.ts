import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { expectShape } from '../../helpers/assert-spec';
import { installFakeSuwayomi } from '../../helpers/fake-suwayomi';
import { ErrorResponse, MessageResponse } from '@/server/openapi/schemas/common';
import {
  NeedsGranularityChoiceResponse,
  SeriesSuwayomiLinkResponse,
  SuwayomiConfirmConflictResponse,
  SuwayomiLinkResponse,
  SuwayomiLinksResponse,
  SuwayomiProposeResponse,
  SuwayomiSearchResponse,
  SuwayomiUnlinkResponse,
  SuwayomiUnlinkedResponse,
} from '@/server/openapi/schemas/suwayomi';
import { GET as LIST } from '@/app/api/suwayomi/links/route';
import { GET as UNLINKED } from '@/app/api/suwayomi/unlinked/route';
import { POST as CONFIRM } from '@/app/api/suwayomi/links/[seriesId]/confirm/route';
import { POST as REJECT } from '@/app/api/suwayomi/links/[seriesId]/reject/route';
import { POST as PROPOSE } from '@/app/api/suwayomi/links/[seriesId]/propose/route';
import { GET as SEARCH } from '@/app/api/series/[id]/suwayomi/search/route';
import {
  DELETE as UNLINK,
  GET as GET_LINK,
  PUT as SET_LINK,
} from '@/app/api/series/[id]/suwayomi/link/route';
import { POST as CREATE_SERIES } from '@/app/api/series/route';
import { PATCH as PATCH_SERIES } from '@/app/api/series/[id]/route';
import { __resetSuwayomiForTests } from '@/server/integrations/suwayomi';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { deleteSeries, getSeries, insertSeries, updateSeries } from '@/server/db/series';
import { insertVolume, listVolumesBySeries } from '@/server/db/volumes';
import { insertLibraryFile } from '@/server/db/library-files';
import { queryAuditEvents } from '@/server/db/audit';
import { SeriesRowWithGroupPath } from '@/server/openapi/schemas/series';
import { insertChapter } from '@/server/db/chapters';
import { getLink, markLinkBroken, upsertProposedLink } from '@/server/db/suwayomi-links';
import { listJobsByKind } from '@/server/db/jobs';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { suwayomiLinkProposeDescriptor } from '@/server/jobs/kinds/suwayomi-link-propose';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';

const SOURCE = { id: '100', name: 'Source A' };

let h: SeedHandle;
let bearer: Record<string, string>;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const { token } = await issueMobileToken(admin.id);
  bearer = { authorization: `Bearer ${token}` };
});
afterEach(() => {
  __resetSuwayomiForTests();
  h.cleanup();
});

async function configure(): Promise<void> {
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: 'http://suwayomi:4567',
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [SOURCE],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
}

/** A manga series; `mapped` gives it a chapter mapped to a volume. */
async function mkSeries(opts: {
  granularity?: 'volume' | 'chapter';
  mapped?: boolean;
  title?: string;
}): Promise<number> {
  const id = await insertSeries({
    contentType: 'manga',
    status: 'releasing',
    rootPath: `/media/manga/${opts.title ?? 'Solo Leveling'}`,
    qualityProfileId: h.qpId,
    titleEnglish: opts.title ?? 'Solo Leveling',
    granularity: opts.granularity ?? 'volume',
    totalChapters: 200,
  });
  const volumeId = await insertVolume({ seriesId: id, number: 1, title: 'v1' });
  await insertChapter({
    seriesId: id,
    numberText: '1',
    numberSort: 1,
    volumeId: opts.mapped ? volumeId : null,
  });
  return id;
}

async function propose(seriesId: number, mangaId = 1): Promise<void> {
  await upsertProposedLink({
    seriesId,
    sourceId: SOURCE.id,
    sourceName: SOURCE.name,
    mangaId,
    mangaTitle: 'Solo Leveling',
    mangaUrl: `/manga/${mangaId}`,
    thumbnailUrl: `/api/v1/manga/${mangaId}/thumbnail`,
    chapterCount: 200,
    score: 1,
  });
}

function req(
  url: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = bearer,
): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}
const sCtx = (seriesId: number) => ({ params: Promise.resolve({ seriesId: String(seriesId) }) });
const iCtx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

async function pollJobs(): Promise<number[]> {
  return (await listJobsByKind('indexer_poll')).map(
    (j) => (JSON.parse(j.payloadJson) as { indexerId: number }).indexerId,
  );
}

describe('POST /api/suwayomi/links/{seriesId}/confirm', () => {
  it('confirms a mapped volume series directly and queues a Suwayomi poll', async () => {
    await configure();
    const id = await mkSeries({ mapped: true });
    await propose(id);
    const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST'), sCtx(id));
    expect(res.status).toBe(200);
    const body = await expectShape(
      SuwayomiLinkResponse,
      res,
      'POST /api/suwayomi/links/{seriesId}/confirm',
    );
    expect(body.link.status).toBe('confirmed');
    expect(body.link.confirmedAt).not.toBeNull();
    expect(body.needsGranularityChoice).toBe(false);
    expect(await pollJobs()).toEqual([await ensureSuwayomiIndexer()]);
  });

  it('confirm returns the queued poll job id', async () => {
    await configure();
    const id = await mkSeries({ mapped: true });
    await propose(id);
    const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST'), sCtx(id));
    const body = (await res.json()) as { pollJobId?: number | null };
    const jobs = await listJobsByKind('indexer_poll');
    expect(jobs).toHaveLength(1);
    expect(body.pollJobId).toBe(jobs[0]!.id);
  });

  it('409 needs-granularity-choice for an unmapped volume series without a body', async () => {
    const id = await mkSeries({ mapped: false });
    await propose(id);
    const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST'), sCtx(id));
    expect(res.status).toBe(409);
    const body = await expectShape(
      NeedsGranularityChoiceResponse,
      res,
      'POST /api/suwayomi/links/{seriesId}/confirm',
    );
    expect(body).toEqual({ error: 'needs-granularity-choice', ownedVolumeFiles: 0 });
    expect((await getLink(id))?.status).toBe('proposed');
  });

  it('the 409 body counts the volume files the series owns', async () => {
    const id = await mkSeries({ mapped: false });
    const [vol] = await listVolumesBySeries(id);
    await insertLibraryFile({ seriesId: id, volumeId: vol!.id, path: '/v1.cbz', sizeBytes: 1 });
    await insertLibraryFile({ seriesId: id, volumeId: vol!.id, path: '/v1b.cbz', sizeBytes: 1 });
    await propose(id);
    const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST'), sCtx(id));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'needs-granularity-choice', ownedVolumeFiles: 2 });
  });

  it('switching with ownedThroughChapter stores the floor and audits series.update', async () => {
    const id = await mkSeries({ mapped: false });
    await propose(id);
    const res = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', {
        switchToChapters: true,
        ownedThroughChapter: 52,
      }),
      sCtx(id),
    );
    expect(res.status).toBe(200);
    const s = await getSeries(id);
    expect(s).toMatchObject({ granularity: 'chapter', ownedThroughChapter: 52 });
    const { rows } = await queryAuditEvents({ action: 'series.update' }, { limit: 5, offset: 0 });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.targetId).toBe(String(id));
  });

  it('400 for ownedThroughChapter without switchToChapters: true', async () => {
    const id = await mkSeries({ mapped: false });
    await propose(id);
    for (const body of [
      { ownedThroughChapter: 5 },
      { switchToChapters: false, ownedThroughChapter: 5 },
    ]) {
      const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST', body), sCtx(id));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { detail: string }).detail).toMatch(/switchToChapters: true/);
    }
    expect((await getLink(id))?.status).toBe('proposed');
  });

  it('409 when confirming a broken link without a pick', async () => {
    const id = await mkSeries({ mapped: true });
    await propose(id);
    await markLinkBroken(id, 'manga gone');
    const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST'), sCtx(id));
    expect(res.status).toBe(409);
    const body = await expectShape(SuwayomiConfirmConflictResponse, res, 'POST .../confirm 409');
    expect(body.error).toBe('link-not-confirmable');
    expect((await getLink(id))?.status).toBe('broken');
  });

  it('409 proposal-changed when the expected mangaId is stale', async () => {
    const id = await mkSeries({ mapped: true });
    await propose(id, 7);
    const stale = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', { mangaId: 6 }),
      sCtx(id),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: 'proposal-changed' });
    expect((await getLink(id))?.status).toBe('proposed');
    const ok = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', { mangaId: 7 }),
      sCtx(id),
    );
    expect(ok.status).toBe(200);
  });

  it('switch + confirm leaves no half-state when the link is gone', async () => {
    const id = await mkSeries({ mapped: false });
    const res = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', {
        switchToChapters: true,
        ownedThroughChapter: 10,
      }),
      sCtx(id),
    );
    expect(res.status).toBe(404);
    expect(await getSeries(id)).toMatchObject({ granularity: 'volume', ownedThroughChapter: null });
  });

  it('switchToChapters: true makes the series chapter-granularity and confirms', async () => {
    const id = await mkSeries({ mapped: false });
    await propose(id);
    const res = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', { switchToChapters: true }),
      sCtx(id),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(SuwayomiLinkResponse, res, 'POST .../confirm');
    expect(body.needsGranularityChoice).toBe(false);
    expect((await getSeries(id))?.granularity).toBe('chapter');
    expect((await getLink(id))?.status).toBe('confirmed');
  });

  it('switchToChapters: false confirms and leaves the granularity alone', async () => {
    const id = await mkSeries({ mapped: false });
    await propose(id);
    const res = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', { switchToChapters: false }),
      sCtx(id),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(SuwayomiLinkResponse, res, 'POST .../confirm');
    expect(body.needsGranularityChoice).toBe(true);
    expect((await getSeries(id))?.granularity).toBe('volume');
    expect((await getLink(id))?.status).toBe('confirmed');
  });

  it('a chapter-granularity series never needs the choice', async () => {
    const id = await mkSeries({ granularity: 'chapter', mapped: false });
    await propose(id);
    const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST'), sCtx(id));
    expect(res.status).toBe(200);
  });

  it('404 when there is no link; 400 on a bad body', async () => {
    const id = await mkSeries({ mapped: true });
    const res = await CONFIRM(req(`/api/suwayomi/links/${id}/confirm`, 'POST'), sCtx(id));
    expect(res.status).toBe(404);
    await expectShape(ErrorResponse, res, 'POST .../confirm 404');
    await propose(id);
    const bad = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', { switchToChapters: 'yes' }),
      sCtx(id),
    );
    expect(bad.status).toBe(400);
  });

  it('is admin-only (403 for a non-admin session)', async () => {
    const user = await insertUser({
      username: 'reader',
      passwordHash: await hashPassword('hunter22'),
      role: 'user',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
    const id = await mkSeries({ mapped: true });
    await propose(id);
    const res = await CONFIRM(
      req(`/api/suwayomi/links/${id}/confirm`, 'POST', undefined, {
        cookie: `bookkeeprr_session=${s.token}`,
      }),
      sCtx(id),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'POST .../confirm 403');
  });
});

describe('POST /api/suwayomi/links/{seriesId}/reject', () => {
  it('sets rejected, and a later propose run skips the series', async () => {
    await configure();
    const id = await mkSeries({ mapped: true });
    await propose(id);
    const res = await REJECT(req(`/api/suwayomi/links/${id}/reject`, 'POST'), sCtx(id));
    expect(res.status).toBe(200);
    const body = await expectShape(SuwayomiLinkResponse, res, 'POST .../reject');
    expect(body.link.status).toBe('rejected');

    const calls = installFakeSuwayomi({
      search: { '100': { 'Solo Leveling': [{ id: 5, title: 'Solo Leveling' }] } },
      chapters: { 5: 200 },
    });
    const r = await suwayomiLinkProposeDescriptor.handler({ seriesId: id }, 1);
    expect(r.skipped).toBe(1);
    expect(calls).toHaveLength(0);
    expect(await getLink(id)).toMatchObject({ status: 'rejected', mangaId: 1 });
  });
});

describe('POST /api/suwayomi/links/{seriesId}/propose', () => {
  it('202 and enqueues a proposal for that series', async () => {
    await configure();
    const id = await mkSeries({});
    const res = await PROPOSE(req(`/api/suwayomi/links/${id}/propose`, 'POST'), sCtx(id));
    expect(res.status).toBe(202);
    await expectShape(SuwayomiProposeResponse, res, 'POST .../propose');
    const jobs = await listJobsByKind('suwayomi_link_propose');
    expect(jobs.map((j) => JSON.parse(j.payloadJson))).toEqual([{ seriesId: id }]);
  });

  it('409 when Suwayomi is not configured', async () => {
    const id = await mkSeries({});
    const res = await PROPOSE(req(`/api/suwayomi/links/${id}/propose`, 'POST'), sCtx(id));
    expect(res.status).toBe(409);
    await expectShape(ErrorResponse, res, 'POST .../propose 409');
  });
});

describe('GET /api/suwayomi/links', () => {
  it('lists links filtered by status, with series info', async () => {
    const a = await mkSeries({ mapped: false, title: 'Alpha' });
    const b = await mkSeries({ mapped: true, title: 'Beta' });
    await propose(a);
    await propose(b, 2);
    await REJECT(req(`/api/suwayomi/links/${b}/reject`, 'POST'), sCtx(b));

    const res = await LIST(req('/api/suwayomi/links?status=proposed', 'GET'));
    expect(res.status).toBe(200);
    const body = await expectShape(SuwayomiLinksResponse, res, 'GET /api/suwayomi/links');
    expect(body.links.map((l) => l.seriesId)).toEqual([a]);
    expect(body.links[0]).toMatchObject({
      series: { id: a, title: 'Alpha', contentType: 'manga', granularity: 'volume' },
      needsGranularityChoice: true,
    });

    const all = await expectShape(
      SuwayomiLinksResponse,
      await LIST(req('/api/suwayomi/links', 'GET')),
      'GET /api/suwayomi/links',
    );
    expect(all.links).toHaveLength(2);
    expect((await LIST(req('/api/suwayomi/links?status=nope', 'GET'))).status).toBe(400);
  });

  it('carries the series title and cover, the match score and a match reason', async () => {
    const a = await mkSeries({ mapped: true, title: 'Solo Leveling' });
    await updateSeries(a, { coverUrl: 'https://example.org/c.jpg' });
    await propose(a);
    const b = await mkSeries({ mapped: true, title: 'Gamma' });
    await propose(b, 2);
    await markLinkBroken(b, 'Manga 2 not found');

    const body = await expectShape(
      SuwayomiLinksResponse,
      await LIST(req('/api/suwayomi/links', 'GET')),
      'GET /api/suwayomi/links',
    );
    const byId = new Map(body.links.map((l) => [l.seriesId, l]));
    expect(byId.get(a)).toMatchObject({
      mangaTitle: 'Solo Leveling',
      thumbnailUrl: '/api/v1/manga/1/thumbnail',
      score: 1,
      matchReason: 'Same title, chapter count lines up',
      series: { title: 'Solo Leveling', coverUrl: 'https://example.org/c.jpg' },
    });
    expect(byId.get(b)).toMatchObject({ status: 'broken', matchReason: 'Manga 2 not found' });
  });
});

describe('GET /api/suwayomi/unlinked', () => {
  it('lists manga and comic series with no link or a rejected one', async () => {
    const none = await mkSeries({ title: 'Alpha' });
    const rejected = await mkSeries({ title: 'Beta' });
    await propose(rejected, 2);
    await REJECT(req(`/api/suwayomi/links/${rejected}/reject`, 'POST'), sCtx(rejected));
    const linked = await mkSeries({ title: 'Gamma' });
    await propose(linked, 3);
    await insertSeries({
      contentType: 'ebook',
      status: 'finished',
      rootPath: '/media/ebook/Dune',
      qualityProfileId: h.qpId,
      titleEnglish: 'Dune',
    });

    const res = await UNLINKED(req('/api/suwayomi/unlinked', 'GET'));
    expect(res.status).toBe(200);
    const body = await expectShape(SuwayomiUnlinkedResponse, res, 'GET /api/suwayomi/unlinked');
    expect(body.series).toEqual([
      expect.objectContaining({ id: none, title: 'Alpha', contentType: 'manga', rejected: false }),
      expect.objectContaining({ id: rejected, title: 'Beta', rejected: true }),
    ]);
  });

  it('is admin-only (403 for a non-admin session)', async () => {
    const user = await insertUser({
      username: 'reader',
      passwordHash: await hashPassword('hunter22'),
      role: 'user',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
    const res = await UNLINKED(
      req('/api/suwayomi/unlinked', 'GET', undefined, { cookie: `bookkeeprr_session=${s.token}` }),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'GET /api/suwayomi/unlinked 403');
  });
});

describe('/api/series/{id}/suwayomi/link', () => {
  const PICK = {
    sourceId: '100',
    sourceName: 'Source A',
    mangaId: 42,
    mangaTitle: 'Solo Leveling',
    mangaUrl: '/manga/42',
    thumbnailUrl: null,
    chapterCount: 180,
  };

  it('PUT applies the granularity rule, then confirms the pick', async () => {
    const id = await mkSeries({ mapped: false });
    const first = await SET_LINK(req(`/api/series/${id}/suwayomi/link`, 'PUT', PICK), iCtx(id));
    expect(first.status).toBe(409);
    const conflict = await expectShape(
      NeedsGranularityChoiceResponse,
      first,
      'PUT /api/series/{id}/suwayomi/link',
    );
    expect(conflict).toEqual({ error: 'needs-granularity-choice', ownedVolumeFiles: 0 });
    expect(await getLink(id)).toBeNull();

    const bad = await SET_LINK(
      req(`/api/series/${id}/suwayomi/link`, 'PUT', { ...PICK, ownedThroughChapter: 3 }),
      iCtx(id),
    );
    expect(bad.status).toBe(400);

    const res = await SET_LINK(
      req(`/api/series/${id}/suwayomi/link`, 'PUT', {
        ...PICK,
        switchToChapters: true,
        ownedThroughChapter: 52,
      }),
      iCtx(id),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(SuwayomiLinkResponse, res, 'PUT /api/series/{id}/suwayomi/link');
    expect(body.link).toMatchObject({ status: 'confirmed', mangaId: 42, score: null });
    expect(await getSeries(id)).toMatchObject({ granularity: 'chapter', ownedThroughChapter: 52 });
  });

  it('PUT returns the queued poll job id', async () => {
    await configure();
    const id = await mkSeries({ mapped: true });
    const res = await SET_LINK(req(`/api/series/${id}/suwayomi/link`, 'PUT', PICK), iCtx(id));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { pollJobId?: number | null };
    const jobs = await listJobsByKind('indexer_poll');
    expect(jobs).toHaveLength(1);
    expect(body.pollJobId).toBe(jobs[0]!.id);
  });

  it('PUT moves an empty or admin-only proxy cover onto the series cover route', async () => {
    const empty = await mkSeries({ mapped: true, title: 'Empty Cover' });
    const proxied = await mkSeries({ mapped: true, title: 'Proxied Cover' });
    const real = await mkSeries({ mapped: true, title: 'Real Cover' });
    await PATCH_SERIES(
      req(`/api/series/${proxied}`, 'PATCH', {
        coverUrl: '/api/suwayomi/thumbnail?url=%2Fapi%2Fv1%2Fmanga%2F42%2Fthumbnail',
      }),
      iCtx(proxied),
    );
    await PATCH_SERIES(
      req(`/api/series/${real}`, 'PATCH', { coverUrl: 'https://img.example/c.jpg' }),
      iCtx(real),
    );

    for (const id of [empty, proxied, real]) {
      const res = await SET_LINK(req(`/api/series/${id}/suwayomi/link`, 'PUT', PICK), iCtx(id));
      expect(res.status).toBe(200);
    }

    expect((await getSeries(empty))?.coverUrl).toBe(`/api/series/${empty}/suwayomi-cover`);
    expect((await getSeries(proxied))?.coverUrl).toBe(`/api/series/${proxied}/suwayomi-cover`);
    expect((await getSeries(real))?.coverUrl).toBe('https://img.example/c.jpg');
  });

  it('PUT re-links a broken link with a new pick', async () => {
    const id = await mkSeries({ mapped: true });
    await propose(id);
    await markLinkBroken(id, 'gone');
    const res = await SET_LINK(req(`/api/series/${id}/suwayomi/link`, 'PUT', PICK), iCtx(id));
    expect(res.status).toBe(200);
    expect(await getLink(id)).toMatchObject({
      status: 'confirmed',
      mangaId: 42,
      brokenReason: null,
    });
  });

  it('PUT replaces a rejected proposal with the manual pick', async () => {
    const id = await mkSeries({ mapped: true });
    await propose(id);
    await REJECT(req(`/api/suwayomi/links/${id}/reject`, 'POST'), sCtx(id));
    const res = await SET_LINK(req(`/api/series/${id}/suwayomi/link`, 'PUT', PICK), iCtx(id));
    expect(res.status).toBe(200);
    expect(await getLink(id)).toMatchObject({ status: 'confirmed', mangaId: 42 });
  });

  it('PUT refuses the Local source', async () => {
    const id = await mkSeries({ mapped: true });
    const res = await SET_LINK(
      req(`/api/series/${id}/suwayomi/link`, 'PUT', { ...PICK, sourceId: '0' }),
      iCtx(id),
    );
    expect(res.status).toBe(400);
  });

  it('GET returns the link (or null) and DELETE unlinks', async () => {
    const id = await mkSeries({ mapped: true });
    const empty = await expectShape(
      SeriesSuwayomiLinkResponse,
      await GET_LINK(req(`/api/series/${id}/suwayomi/link`, 'GET'), iCtx(id)),
      'GET /api/series/{id}/suwayomi/link',
    );
    expect(empty.link).toBeNull();

    await propose(id);
    const got = await expectShape(
      SeriesSuwayomiLinkResponse,
      await GET_LINK(req(`/api/series/${id}/suwayomi/link`, 'GET'), iCtx(id)),
      'GET /api/series/{id}/suwayomi/link',
    );
    expect(got.link?.status).toBe('proposed');

    const res = await UNLINK(req(`/api/series/${id}/suwayomi/link`, 'DELETE'), iCtx(id));
    expect(res.status).toBe(200);
    const body = await expectShape(
      SuwayomiUnlinkResponse,
      res,
      'DELETE /api/series/{id}/suwayomi/link',
    );
    expect(body).toEqual({ ok: true, deleted: true });
    expect(await getLink(id)).toBeNull();
  });
});

describe('GET /api/series/{id}/suwayomi/search', () => {
  it('proxies searchSource, defaulting q to the series title', async () => {
    await configure();
    const id = await mkSeries({});
    const calls = installFakeSuwayomi({
      search: { '100': { 'Solo Leveling': [{ id: 3, title: 'Solo Leveling' }] } },
      chapters: {},
    });
    const res = await SEARCH(
      req(`/api/series/${id}/suwayomi/search?sourceId=100`, 'GET'),
      iCtx(id),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(
      SuwayomiSearchResponse,
      res,
      'GET /api/series/{id}/suwayomi/search',
    );
    expect(body.results).toEqual([
      {
        mangaId: 3,
        title: 'Solo Leveling',
        url: '/manga/3',
        thumbnailUrl: '/api/v1/manga/3/thumbnail',
      },
    ]);
    expect(calls[0]?.variables).toMatchObject({ source: '100', query: 'Solo Leveling' });
  });

  it('400 for the Local source or a missing sourceId; 409 when not configured', async () => {
    const id = await mkSeries({});
    const local = await SEARCH(
      req(`/api/series/${id}/suwayomi/search?sourceId=0`, 'GET'),
      iCtx(id),
    );
    expect(local.status).toBe(400);
    const missing = await SEARCH(req(`/api/series/${id}/suwayomi/search`, 'GET'), iCtx(id));
    expect(missing.status).toBe(400);
    const res = await SEARCH(
      req(`/api/series/${id}/suwayomi/search?sourceId=100&q=x`, 'GET'),
      iCtx(id),
    );
    expect(res.status).toBe(409);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}/suwayomi/search 409');
  });

  it('is admin-only (403 for a non-admin session)', async () => {
    await configure();
    const user = await insertUser({
      username: 'reader',
      passwordHash: await hashPassword('hunter22'),
      role: 'user',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
    const id = await mkSeries({});
    const calls = installFakeSuwayomi({ search: {}, chapters: {} });
    const res = await SEARCH(
      req(`/api/series/${id}/suwayomi/search?sourceId=100`, 'GET', undefined, {
        cookie: `bookkeeprr_session=${s.token}`,
      }),
      iCtx(id),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'GET /api/series/{id}/suwayomi/search 403');
    expect(calls).toHaveLength(0);
  });

  it('502 when Suwayomi is unreachable', async () => {
    await configure();
    const id = await mkSeries({});
    installFakeSuwayomi({ search: {}, chapters: {}, unreachable: true });
    const res = await SEARCH(
      req(`/api/series/${id}/suwayomi/search?sourceId=100`, 'GET'),
      iCtx(id),
    );
    expect(res.status).toBe(502);
    await expectShape(ErrorResponse, res, 'GET /api/series/{id}/suwayomi/search 502');
  });
});

describe('cascade and enqueue hooks', () => {
  it('deleting the series deletes its link', async () => {
    const id = await mkSeries({});
    await propose(id);
    await deleteSeries(id);
    expect(await getLink(id)).toBeNull();
  });

  const MANGA_BODY = {
    contentType: 'manga',
    anilistId: 105398,
    titleEnglish: 'Solo Leveling',
    status: 'finished',
    rootPath: '/m/solo',
    granularity: 'volume',
    extraSearchTermsJson: '[]',
  };

  it('a manga add enqueues a proposal only when Suwayomi is configured', async () => {
    const r1 = await CREATE_SERIES(
      req('/api/series', 'POST', { ...MANGA_BODY, qualityProfileId: h.qpId }),
    );
    expect(r1.status).toBe(201);
    expect(await listJobsByKind('suwayomi_link_propose')).toHaveLength(0);

    await configure();
    const r2 = await CREATE_SERIES(
      req('/api/series', 'POST', {
        ...MANGA_BODY,
        anilistId: 1,
        rootPath: '/m/two',
        qualityProfileId: h.qpId,
      }),
    );
    expect(r2.status).toBe(201);
    const id = ((await r2.json()) as { id: number }).id;
    const jobs = await listJobsByKind('suwayomi_link_propose');
    expect(jobs.map((j) => JSON.parse(j.payloadJson))).toEqual([{ seriesId: id }]);
  });

  it('PATCH /api/series/{id} sets and clears ownedThroughChapter', async () => {
    const id = await mkSeries({ granularity: 'chapter' });
    const set = await PATCH_SERIES(
      req(`/api/series/${id}`, 'PATCH', { ownedThroughChapter: 52.5 }),
      iCtx(id),
    );
    expect(set.status).toBe(200);
    const row = await expectShape(SeriesRowWithGroupPath, set, 'PATCH /api/series/{id}');
    expect(row.ownedThroughChapter).toBe(52.5);
    const clear = await PATCH_SERIES(
      req(`/api/series/${id}`, 'PATCH', { ownedThroughChapter: null }),
      iCtx(id),
    );
    expect(clear.status).toBe(200);
    expect((await getSeries(id))?.ownedThroughChapter).toBeNull();
    const neg = await PATCH_SERIES(
      req(`/api/series/${id}`, 'PATCH', { ownedThroughChapter: -1 }),
      iCtx(id),
    );
    expect(neg.status).toBe(400);
  });

  it('turning monitoring on enqueues a proposal', async () => {
    await configure();
    const id = await insertSeries({
      contentType: 'manga',
      status: 'releasing',
      rootPath: '/m/x',
      qualityProfileId: h.qpId,
      titleEnglish: 'X',
      monitoring: 'none',
    });
    const patch = (monitoring: string) =>
      PATCH_SERIES(req(`/api/series/${id}`, 'PATCH', { monitoring }), iCtx(id));
    expect((await patch('all')).status).toBe(200);
    expect((await patch('future')).status).toBe(200); // still on: no second job
    expect(await listJobsByKind('suwayomi_link_propose')).toHaveLength(1);
  });
});
