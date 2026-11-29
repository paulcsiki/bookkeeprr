import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as linkApi from '@/server/suwayomi/link-api';
import * as links from '@/server/db/suwayomi-links';
import { seedDb, type SeedHandle } from '../../../integration/helpers/seed';
import { POST } from '@/app/api/series/route';
import { __resetSuwayomiForTests } from '@/server/integrations/suwayomi';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { getLink } from '@/server/db/suwayomi-links';
import { listJobsByKind } from '@/server/db/jobs';
import { getSeries, listSeriesPaginated } from '@/server/db/series';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';

let h: SeedHandle;
let admin: Record<string, string>;
let member: Record<string, string>;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const a = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const u = await insertUser({
    username: 'member',
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  admin = { authorization: `Bearer ${(await issueMobileToken(a.id)).token}` };
  member = { authorization: `Bearer ${(await issueMobileToken(u.id)).token}` };
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: 'http://suwayomi:4567',
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [{ id: '100', name: 'Source A' }],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  __resetSuwayomiForTests();
  h.cleanup();
});

const LINK = {
  sourceId: '100',
  sourceName: 'Source A',
  mangaId: 42,
  mangaTitle: 'Solo Leveling',
  mangaUrl: '/manga/42',
  thumbnailUrl: null,
  chapterCount: 180,
};

function post(body: object, headers: Record<string, string> = admin): Request {
  return new Request('http://localhost/api/series', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function manga(extra: object = {}): object {
  return {
    contentType: 'manga',
    titleEnglish: 'Solo Leveling',
    status: 'releasing',
    rootPath: '/media/manga/Solo Leveling',
    qualityProfileId: h.qpId,
    ...extra,
  };
}

async function seriesCount(): Promise<number> {
  return (await listSeriesPaginated({ page: 1, limit: 100, sort: 'added_at:desc' })).total;
}

describe('POST /api/series with suwayomiLink', () => {
  it('links a chapter-granularity manga on create and skips the propose job', async () => {
    const res = await POST(post(manga({ granularity: 'chapter', suwayomiLink: LINK })));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.suwayomiLink).toMatchObject({ ok: true, needsGranularityChoice: false });
    expect(typeof body.suwayomiLink.pollJobId).toBe('number');
    expect(await getLink(body.id)).toMatchObject({ status: 'confirmed', mangaId: 42 });
    expect(await listJobsByKind('suwayomi_link_propose')).toHaveLength(0);
  });

  it('403 for a non-admin and creates nothing', async () => {
    const res = await POST(post(manga({ granularity: 'chapter', suwayomiLink: LINK }), member));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ message: 'Forbidden' });
    expect(await seriesCount()).toBe(0);
    expect(await listJobsByKind('suwayomi_link_propose')).toHaveLength(0);
  });

  it('creates a volume-granularity series but reports the granularity choice', async () => {
    const res = await POST(post(manga({ granularity: 'volume', suwayomiLink: LINK })));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.suwayomiLink).toEqual({
      ok: false,
      error: 'needs-granularity-choice',
      ownedVolumeFiles: 0,
    });
    expect(await seriesCount()).toBe(1);
    expect(await getLink(body.id)).toBeNull();
  });

  it('400 for the Local source and creates nothing', async () => {
    const res = await POST(
      post(manga({ granularity: 'chapter', suwayomiLink: { ...LINK, sourceId: '0' } })),
    );
    expect(res.status).toBe(400);
    expect(await seriesCount()).toBe(0);
  });

  it('400 for ownedThroughChapter without switchToChapters and creates nothing', async () => {
    const res = await POST(
      post(manga({ granularity: 'chapter', suwayomiLink: { ...LINK, ownedThroughChapter: 3 } })),
    );
    expect(res.status).toBe(400);
    expect(await seriesCount()).toBe(0);
  });

  it('links a comic on create', async () => {
    const res = await POST(
      post({
        contentType: 'comic',
        comicvineId: 18847,
        titleEnglish: 'Watchmen',
        qualityProfileId: h.qpId,
        rootPath: '/media/comics/Watchmen',
        suwayomiLink: LINK,
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.suwayomiLink).toMatchObject({ ok: true });
    expect(await getLink(body.id)).toMatchObject({ status: 'confirmed', mangaId: 42 });
  });

  it('does not link an ebook body that carries suwayomiLink', async () => {
    const res = await POST(
      post({
        contentType: 'ebook',
        flow: 'single',
        olid: 'OL1W',
        title: 'Some Book',
        qualityProfileId: h.qpId,
        suwayomiLink: LINK,
      }),
    );
    expect(res.status).toBeLessThan(400);
    const body = await res.json();
    expect(body.suwayomiLink).toBeUndefined();
    expect(await getLink(body.id)).toBeNull();
  });

  it('without suwayomiLink the response has no suwayomiLink key', async () => {
    const res = await POST(post(manga({ granularity: 'chapter' }), member));
    expect(res.status).toBe(201);
    expect((await res.json()).suwayomiLink).toBeUndefined();
    expect(await listJobsByKind('suwayomi_link_propose')).toHaveLength(1);
  });

  it('a throw while confirming still returns 201 with link-failed', async () => {
    vi.spyOn(links, 'confirmLinkChecked').mockRejectedValue(new Error('db boom'));
    const res = await POST(post(manga({ granularity: 'chapter', suwayomiLink: LINK })));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.suwayomiLink).toEqual({ ok: false, error: 'link-failed' });
    expect(await seriesCount()).toBe(1);
  });

  it('a throw after the confirm still reports the link as made', async () => {
    vi.spyOn(linkApi, 'enqueueSuwayomiPoll').mockRejectedValue(new Error('queue boom'));
    vi.spyOn(linkApi, 'auditConfirm').mockRejectedValue(new Error('audit boom'));
    const res = await POST(post(manga({ granularity: 'chapter', suwayomiLink: LINK })));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.suwayomiLink).toEqual({ ok: true, pollJobId: null, needsGranularityChoice: false });
    expect(await getLink(body.id)).toMatchObject({ status: 'confirmed', mangaId: 42 });
  });

  it('points a proxy cover at the series Suwayomi cover route', async () => {
    const res = await POST(
      post(
        manga({
          granularity: 'chapter',
          coverUrl: '/api/suwayomi/thumbnail?u=%2Fapi%2Fv1%2Fmanga%2F42%2Fthumbnail',
          suwayomiLink: LINK,
        }),
      ),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.suwayomiLink).toMatchObject({ ok: true });
    expect((await getSeries(body.id))?.coverUrl).toBe(`/api/series/${body.id}/suwayomi-cover`);
  });

  it('gives a coverless linked series the Suwayomi cover route', async () => {
    const res = await POST(post(manga({ granularity: 'chapter', suwayomiLink: LINK })));
    const body = await res.json();
    expect((await getSeries(body.id))?.coverUrl).toBe(`/api/series/${body.id}/suwayomi-cover`);
  });

  it('keeps a metadata cover', async () => {
    const cover = 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/x.jpg';
    const res = await POST(
      post(
        manga({ granularity: 'chapter', anilistId: 105398, coverUrl: cover, suwayomiLink: LINK }),
      ),
    );
    const body = await res.json();
    expect(body.suwayomiLink).toMatchObject({ ok: true });
    expect((await getSeries(body.id))?.coverUrl).toBe(cover);
  });

  it('leaves the cover alone when the link is not made', async () => {
    const res = await POST(post(manga({ granularity: 'volume', suwayomiLink: LINK })));
    const body = await res.json();
    expect(body.suwayomiLink).toMatchObject({ ok: false });
    expect((await getSeries(body.id))?.coverUrl).toBeNull();
  });
});
