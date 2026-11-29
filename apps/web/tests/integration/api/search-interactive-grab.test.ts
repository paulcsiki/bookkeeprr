import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { adminCookie } from '../../helpers/auth';
import { listDownloads } from '@/server/db/downloads';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { MessageResponse } from '@/server/openapi/schemas/common';
import {
  __resetOfferedResultsForTests,
  rememberOfferedResult,
  type OfferedResult,
} from '@/server/search/offered-results';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { insertSeries } from '@/server/db/series';
import { insertDownload } from '@/server/db/downloads';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { findReleaseByIndexerGuid } from '@/server/db/releases';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { POST } from '@/app/api/search/interactive/grab/route';
import {
  __setQbtFetcherForTests,
  __resetQbtForTests,
} from '@/server/integrations/qbittorrent/client';
import { expectShape } from '../../helpers/assert-spec';
import { ErrorResponse } from '@/server/openapi/schemas/common';
import { ReleaseGrabResponse } from '@/server/openapi/schemas/releases';

let h: SeedHandle;
let admin: string;

const HASH = 'abcdef0123456789abcdef0123456789abcdef01';

beforeEach(async () => {
  h = await seedDb();
  admin = await adminCookie();
  __resetOfferedResultsForTests();
  await seedDefaultIndexer();
  await qbtConnectionSetting.set({
    host: 'x',
    port: 1,
    username: 'u',
    password: 'p',
    useHttps: false,
  });
  __resetQbtForTests();
});

afterEach(() => h.cleanup());

function mockQbtHappy(): void {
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

function body(overrides: Record<string, unknown> = {}): object {
  return {
    seriesId: h.seriesId,
    item: {
      guid: 'forced-1',
      title: '[Group] Test Series v01',
      link: `magnet:?xt=urn:btih:${HASH}`,
      seeders: 50,
      leechers: 1,
      sizeBytes: 100,
      publishedAt: new Date().toISOString(),
      indexerId: 1,
    },
    parsed: {
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      group: 'Group',
      language: 'en',
      isBatch: false,
    },
    score: null,
    ...overrides,
  };
}

function req(b: object, cookie: string | null = admin): Request {
  return new Request('http://t/api/search/interactive/grab', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie === null ? {} : { cookie }) },
    body: JSON.stringify(b),
  });
}

describe('POST /api/search/interactive/grab', () => {
  describe('members may grab only what a search offered (free-form links are admin-only)', () => {
    let member: string;
    let memberId: number;
    beforeEach(async () => {
      const u = await insertUser({
        username: 'member',
        passwordHash: await hashPassword('hunter22'),
        role: 'user',
        mustChangePassword: false,
      });
      memberId = u.id;
      const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
      member = `bookkeeprr_session=${s.token}`;
      mockQbtHappy();
    });

    /** What the interactive search remembered for this caller and series. */
    function offer(overrides: Partial<OfferedResult> = {}, caller = `user:${memberId}`): void {
      rememberOfferedResult(caller, {
        seriesId: h.seriesId,
        indexerId: 1,
        guid: 'forced-1',
        title: '[Group] Test Series v01',
        link: `magnet:?xt=urn:btih:${HASH}`,
        sizeBytes: 100,
        seeders: 50,
        leechers: 1,
        publishedAt: new Date(),
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        group: 'Group',
        language: 'en',
        score: null,
        ...overrides,
      });
    }

    async function otherSeries(): Promise<number> {
      return insertSeries({
        anilistId: 777,
        status: 'releasing',
        rootPath: '/media/manga/Other',
        qualityProfileId: h.qpId,
        titleEnglish: 'Other Series',
      });
    }

    it('403 for an item no search returned (a hand-made magnet), nothing is added', async () => {
      const res = await POST(req(body(), member));
      expect(res.status).toBe(403);
      await expectShape(MessageResponse, res, 'POST /api/search/interactive/grab');
      expect(await findReleaseByIndexerGuid(1, 'forced-1')).toBeNull();
      expect(await listDownloads()).toHaveLength(0);
    });

    it('403 when an offered result comes back with a different link', async () => {
      offer({ link: 'magnet:?xt=urn:btih:' + 'f'.repeat(40) });
      const res = await POST(req(body(), member));
      expect(res.status).toBe(403);
      expect(await listDownloads()).toHaveLength(0);
    });

    it('201 for a result the interactive search offered', async () => {
      offer();
      const res = await POST(req(body(), member));
      expect(res.status).toBe(201);
    });

    it('files the grab as the search showed it, whatever title or target the client sends', async () => {
      offer();
      const res = await POST(
        req(
          body({
            item: { ...(body() as { item: object }).item, title: 'Something else v09' },
            parsed: {
              targetKind: 'batch',
              targetLow: 1,
              targetHigh: 99,
              group: 'Evil',
              language: 'jp',
              isBatch: true,
            },
            score: 9999,
          }),
          member,
        ),
      );
      expect(res.status).toBe(201);
      const row = await findReleaseByIndexerGuid(1, 'forced-1');
      expect(row?.seriesId).toBe(h.seriesId);
      expect(row?.title).toBe('[Group] Test Series v01');
      expect(row?.targetKind).toBe('volume');
      expect(row?.targetHigh).toBe(1);
      expect(row?.groupName).toBe('Group');
      expect(row?.score).toBeNull();
    });

    it('403 for a result offered for another series than the one in the request', async () => {
      const other = await otherSeries();
      offer();
      const res = await POST(req(body({ seriesId: other }), member));
      expect(res.status).toBe(403);
      expect(await findReleaseByIndexerGuid(1, 'forced-1')).toBeNull();
      expect(await listDownloads()).toHaveLength(0);
    });

    it("403 for a result another user's search offered", async () => {
      offer({}, 'user:999999');
      const res = await POST(req(body(), member));
      expect(res.status).toBe(403);
      expect(await listDownloads()).toHaveLength(0);
    });

    it('403 re-pointing a release filed under another series, and the row is left alone', async () => {
      const other = await otherSeries();
      await upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: 'forced-1',
        seriesId: h.seriesId,
        title: '[Group] Test Series v01',
        link: `magnet:?xt=urn:btih:${HASH}`,
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 100,
        publishedAt: new Date(),
      });
      // Even a genuine search of the other series cannot move it.
      offer({ seriesId: other });
      const res = await POST(req(body({ seriesId: other }), member));
      expect(res.status).toBe(403);
      await expectShape(MessageResponse, res, 'POST /api/search/interactive/grab 403');
      expect((await findReleaseByIndexerGuid(1, 'forced-1'))?.seriesId).toBe(h.seriesId);
    });

    it('keeps the stored score and trusted/remake flags the offer does not carry', async () => {
      await upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: 'forced-1',
        seriesId: h.seriesId,
        title: '[Group] Test Series v01',
        link: `magnet:?xt=urn:btih:${HASH}`,
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 100,
        publishedAt: new Date(),
        score: 42,
        trusted: true,
        remake: false,
      });
      offer({ score: null });
      const res = await POST(req(body(), member));
      expect(res.status).toBe(201);
      const row = await findReleaseByIndexerGuid(1, 'forced-1');
      expect(row?.score).toBe(42);
      expect(row?.trusted).toBe(true);
      expect(row?.remake).toBe(false);
    });

    it('a fresh score from the offer still replaces the stored one', async () => {
      await upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: 'forced-1',
        seriesId: h.seriesId,
        title: '[Group] Test Series v01',
        link: `magnet:?xt=urn:btih:${HASH}`,
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 100,
        publishedAt: new Date(),
        score: 42,
      });
      offer({ score: 77 });
      expect((await POST(req(body(), member))).status).toBe(201);
      expect((await findReleaseByIndexerGuid(1, 'forced-1'))?.score).toBe(77);
    });

    it('never rewrites a release whose download is in flight (409, row unchanged)', async () => {
      const id = await upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: 'forced-1',
        seriesId: h.seriesId,
        title: '[Group] Test Series v01',
        link: `magnet:?xt=urn:btih:${HASH}`,
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 100,
        publishedAt: new Date(),
      });
      await insertDownload({ releaseId: id, clientRef: HASH, status: 'downloading' });
      offer({ title: 'Renamed', targetLow: 5, targetHigh: 5 });
      const res = await POST(req(body(), member));
      expect(res.status).toBe(409);
      const row = await findReleaseByIndexerGuid(1, 'forced-1');
      expect(row?.title).toBe('[Group] Test Series v01');
      expect(row?.targetLow).toBe(1);
    });

    it('201 for a release the indexers already stored with that link', async () => {
      await upsertReleaseByGuid({
        indexerId: 1,
        indexerGuid: 'forced-1',
        seriesId: h.seriesId,
        title: '[Group] Test Series v01',
        link: `magnet:?xt=urn:btih:${HASH}`,
        targetKind: 'volume',
        targetLow: 1,
        targetHigh: 1,
        sizeBytes: 100,
        publishedAt: new Date(),
      });
      const res = await POST(
        req(body({ parsed: { ...(body() as { parsed: object }).parsed, targetLow: 7 } }), member),
      );
      expect(res.status).toBe(201);
      // Grabbed as stored: the client's target is ignored.
      expect((await findReleaseByIndexerGuid(1, 'forced-1'))?.targetLow).toBe(1);
    });

    it('401 signed out', async () => {
      const res = await POST(req(body(), null));
      expect(res.status).toBe(401);
      await expectShape(MessageResponse, res, 'POST /api/search/interactive/grab');
    });
  });

  it('upserts a previously non-matching result then grabs it (201)', async () => {
    // No release exists for this guid yet (it was a non-match in search).
    expect(await findReleaseByIndexerGuid(1, 'forced-1')).toBeNull();

    mockQbtHappy();
    const res = await POST(req(body()));
    expect(res.status).toBe(201);
    await expectShape(ReleaseGrabResponse, res, 'POST /api/search/interactive/grab');
    const json = await res.json();
    expect(json.qbtHash).toBe(HASH);
    expect(json.status).toBe('queued');
    expect(typeof json.downloadId).toBe('number');

    // The forced grab created/refreshed a release row for the guid.
    const release = await findReleaseByIndexerGuid(1, 'forced-1');
    expect(release).not.toBeNull();
    expect(release?.score).toBeNull();
  });

  it('returns 400 on invalid body', async () => {
    mockQbtHappy();
    const res = await POST(req(body({ item: { guid: 'x' } })));
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'POST /api/search/interactive/grab');
  });

  it('maps grabber malformed-link error to 400', async () => {
    mockQbtHappy();
    const res = await POST(
      req(
        body({
          item: {
            guid: 'forced-bad',
            title: '[Group] Test Series v01',
            link: 'not-a-magnet',
            seeders: 50,
            leechers: 1,
            sizeBytes: 100,
            publishedAt: new Date().toISOString(),
            indexerId: 1,
          },
        }),
      ),
    );
    expect(res.status).toBe(400);
  });

  it('maps qbt add failure to 502', async () => {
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
    const res = await POST(req(body()));
    expect(res.status).toBe(502);
    await expectShape(ErrorResponse, res, 'POST /api/search/interactive/grab');
  });
});
