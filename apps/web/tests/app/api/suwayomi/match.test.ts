import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { closeDb, getDb } from '@/server/db/client';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { insertSeries } from '@/server/db/series';
import { seedDefaultQualityProfile } from '@/server/db/quality-profiles';
import { confirmLink } from '@/server/db/suwayomi-links';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { searchProvidersSetting } from '@/server/db/settings/search-providers';
import { __resetSuwayomiForTests } from '@/server/integrations/suwayomi';
import * as discoverSearch from '@/server/discover/search';
import { installFakeSuwayomi } from '../../../helpers/fake-suwayomi';
import { expectShape } from '../../../helpers/assert-spec';
import { SuwayomiMatchResponse } from '@/server/openapi/schemas/suwayomi';
import { GET } from '@/app/api/suwayomi/match/route';

let tmpDir: string;
let qpId: number;

async function cookieFor(role: 'admin' | 'user'): Promise<string> {
  const u = await insertUser({
    username: `${role}${crypto.randomUUID().slice(0, 8)}`,
    passwordHash: await hashPassword('hunter22'),
    role,
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

const call = (qs: string, cookie?: string): Promise<Response> =>
  GET(
    new Request(`http://localhost/api/suwayomi/match?${qs}`, { headers: cookie ? { cookie } : {} }),
  );

async function configure(): Promise<void> {
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: 'http://suwayomi.test',
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
}

function result(over: Partial<discoverSearch.DiscoverResult>): discoverSearch.DiscoverResult {
  return {
    contentType: 'manga',
    sourceId: '1',
    title: 'Berserk',
    source: 'anilist',
    detail: null,
    inLib: false,
    ...over,
  };
}

beforeEach(async () => {
  delete process.env.BOOKKEEPRR_DB_PATH;
  await closeDb();
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-match-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpDir;
  process.env.BOOKKEEPRR_DB_PATH = join(tmpDir, 'test.db');
  migrate(getDb(), { migrationsFolder: path.resolve(__dirname, '../../../../drizzle') });
  qpId = await seedDefaultQualityProfile();
  vi.restoreAllMocks();
  installFakeSuwayomi({ search: {}, chapters: {} });
});

afterEach(async () => {
  vi.restoreAllMocks();
  __resetSuwayomiForTests();
  await closeDb();
  delete process.env.BOOKKEEPRR_DB_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /api/suwayomi/match', () => {
  it('403 for a non-admin and 409 when not configured', async () => {
    expect((await call('contentType=manga&q=x', await cookieFor('user'))).status).toBe(403);
    expect((await call('contentType=manga&q=x', await cookieFor('admin'))).status).toBe(409);
  });

  it('400 for an invalid query', async () => {
    await configure();
    expect((await call('contentType=ebook&q=x', await cookieFor('admin'))).status).toBe(400);
    expect((await call('contentType=manga', await cookieFor('admin'))).status).toBe(400);
  });

  it('manga candidates search the three manga providers only and carry the library match', async () => {
    await configure();
    const libId = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Berserk',
      malId: 2,
      status: 'releasing',
      rootPath: '/media/berserk',
      qualityProfileId: qpId,
    });
    await searchProvidersSetting.set({
      anilist: true,
      mal: true,
      mangadex: false,
      comicvine: true,
      openlibrary: true,
      audnex: true,
      novelupdates: true,
    });
    const spy = vi.spyOn(discoverSearch, 'searchDiscover').mockResolvedValue({
      results: [
        result({ sources: { anilist: 30002, mal: 2 } }),
        result({ sourceId: '2', title: 'Other', sources: { anilist: 9 } }),
      ],
      errors: {},
      providerErrors: [],
      notConfigured: [],
    });
    const res = await call('contentType=manga&q=Berserk', await cookieFor('admin'));
    expect(res.status).toBe(200);
    const body = await expectShape(SuwayomiMatchResponse, res, 'GET /api/suwayomi/match');
    expect(spy).toHaveBeenCalledWith('Berserk', 'manga', {
      anilist: true,
      mal: true,
      mangadex: false,
      comicvine: false,
      openlibrary: false,
      audnex: false,
      novelupdates: false,
    });
    expect(body.candidates[0]!.library).toEqual({ seriesId: libId, title: 'Berserk', kind: 'id' });
    expect(body.candidates[1]!.library).toBeNull();
    expect(body.linkedSeries).toBeNull();
  });

  it('comic candidates search comicvine only', async () => {
    await configure();
    const spy = vi
      .spyOn(discoverSearch, 'searchDiscover')
      .mockResolvedValue({ results: [], errors: {}, providerErrors: [], notConfigured: [] });
    await call('contentType=comic&q=Saga', await cookieFor('admin'));
    expect(spy.mock.calls[0]![1]).toBe('comic');
    expect(spy.mock.calls[0]![2]).toMatchObject({ comicvine: true, anilist: false, mal: false });
  });

  it('caps candidates at 8', async () => {
    await configure();
    vi.spyOn(discoverSearch, 'searchDiscover').mockResolvedValue({
      results: Array.from({ length: 12 }, (_, i) =>
        result({ sourceId: String(i), title: `T${i}` }),
      ),
      errors: {},
      providerErrors: [],
      notConfigured: [],
    });
    const body = (await (await call('contentType=manga&q=T', await cookieFor('admin'))).json()) as {
      candidates: unknown[];
    };
    expect(body.candidates).toHaveLength(8);
  });

  it('returns linkedSeries for a manga with a confirmed link', async () => {
    await configure();
    vi.spyOn(discoverSearch, 'searchDiscover').mockResolvedValue({
      results: [],
      errors: {},
      providerErrors: [],
      notConfigured: [],
    });
    const seriesId = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Berserk',
      status: 'releasing',
      rootPath: '/media/berserk',
      qualityProfileId: qpId,
    });
    const { upsertProposedLink } = await import('@/server/db/suwayomi-links');
    await upsertProposedLink({
      seriesId,
      score: 0.9,
      sourceId: '11',
      sourceName: 'Eleven',
      mangaId: 5,
      mangaTitle: 'Berserk',
      mangaUrl: '/manga/5',
      thumbnailUrl: null,
      chapterCount: 3,
    });
    await confirmLink(seriesId);
    const cookie = await cookieFor('admin');
    const linked = (await (
      await call('contentType=manga&q=Berserk&sourceId=11&mangaId=5', cookie)
    ).json()) as { linkedSeries: unknown };
    expect(linked.linkedSeries).toEqual({ seriesId, title: 'Berserk' });
    const other = (await (
      await call('contentType=manga&q=Berserk&sourceId=11&mangaId=6', cookie)
    ).json()) as { linkedSeries: unknown };
    expect(other.linkedSeries).toBeNull();
  });
});
