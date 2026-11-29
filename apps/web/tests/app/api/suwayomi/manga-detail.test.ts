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
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { __resetSuwayomiForTests } from '@/server/integrations/suwayomi';
import { installFakeSuwayomi } from '../../../helpers/fake-suwayomi';
import { expectShape } from '../../../helpers/assert-spec';
import { SuwayomiMangaDetailResponse } from '@/server/openapi/schemas/suwayomi';
import { GET, __clearMangaDetailCacheForTests } from '@/app/api/suwayomi/manga/[mangaId]/route';

let tmpDir: string;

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

const call = (id: string, cookie?: string): Promise<Response> =>
  GET(
    new Request(`http://localhost/api/suwayomi/manga/${id}`, {
      headers: cookie ? { cookie } : {},
    }),
    { params: Promise.resolve({ mangaId: id }) },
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

const details = { 5: { title: 'Five', sourceId: '11', sourceName: 'Eleven', chapters: 3 } };

beforeEach(async () => {
  delete process.env.BOOKKEEPRR_DB_PATH;
  await closeDb();
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-manga-detail-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpDir;
  process.env.BOOKKEEPRR_DB_PATH = join(tmpDir, 'test.db');
  migrate(getDb(), { migrationsFolder: path.resolve(__dirname, '../../../../drizzle') });
  vi.restoreAllMocks();
  __clearMangaDetailCacheForTests();
});

afterEach(async () => {
  vi.restoreAllMocks();
  __resetSuwayomiForTests();
  __clearMangaDetailCacheForTests();
  await closeDb();
  delete process.env.BOOKKEEPRR_DB_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /api/suwayomi/manga/[mangaId]', () => {
  it('403 for a non-admin', async () => {
    await configure();
    installFakeSuwayomi({ search: {}, chapters: {}, details });
    expect((await call('5', await cookieFor('user'))).status).toBe(403);
  });

  it('409 when not configured', async () => {
    expect((await call('5', await cookieFor('admin'))).status).toBe(409);
  });

  it('400 for a non-numeric id', async () => {
    await configure();
    expect((await call('abc', await cookieFor('admin'))).status).toBe(400);
  });

  it('returns the detail and caches it for the second call', async () => {
    await configure();
    const calls = installFakeSuwayomi({ search: {}, chapters: {}, details });
    const cookie = await cookieFor('admin');
    const res = await call('5', cookie);
    expect(res.status).toBe(200);
    const body = await expectShape(
      SuwayomiMangaDetailResponse,
      res,
      'GET /api/suwayomi/manga/{mangaId}',
    );
    expect(body).toMatchObject({ mangaId: 5, title: 'Five', sourceId: '11', chapterCount: 3 });
    await call('5', cookie);
    expect(calls.filter((c) => c.op === 'FetchMangaDetail')).toHaveLength(1);
  });

  it('404 when Suwayomi does not know the manga', async () => {
    await configure();
    installFakeSuwayomi({ search: {}, chapters: {}, details });
    expect((await call('99', await cookieFor('admin'))).status).toBe(404);
  });

  it('502 when Suwayomi is unreachable', async () => {
    await configure();
    installFakeSuwayomi({ search: {}, chapters: {}, unreachable: true });
    expect((await call('5', await cookieFor('admin'))).status).toBe(502);
  });
});
