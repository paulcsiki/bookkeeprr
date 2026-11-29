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
import * as anilistClient from '@/server/integrations/anilist/client';
import { installFakeSuwayomi } from '../../../helpers/fake-suwayomi';
import { GET as browseGET } from '@/app/api/discover/browse/route';
import { GET as categoryGET } from '@/app/api/discover/category/route';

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

function req(route: 'browse' | 'category', qs: string, cookie?: string): Request {
  return new Request(`http://localhost/api/discover/${route}?${qs}`, {
    headers: cookie ? { cookie } : {},
  });
}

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

function fake(hasNextPage = false) {
  return installFakeSuwayomi({
    search: { '11': { null: [{ id: 1, title: 'One' }] } },
    chapters: {},
    hasNextPage,
    sources: [
      { id: '0', displayName: 'Local source', lang: 'localsourcelang' },
      { id: '11', displayName: 'Eleven', lang: 'en' },
    ],
  });
}

beforeEach(async () => {
  delete process.env.BOOKKEEPRR_DB_PATH;
  await closeDb();
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-browse-suwayomi-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpDir;
  process.env.BOOKKEEPRR_DB_PATH = join(tmpDir, 'test.db');
  migrate(getDb(), { migrationsFolder: path.resolve(__dirname, '../../../../drizzle') });
  vi.restoreAllMocks();
});

afterEach(async () => {
  vi.restoreAllMocks();
  __resetSuwayomiForTests();
  await closeDb();
  delete process.env.BOOKKEEPRR_DB_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /api/discover/browse - provider=suwayomi', () => {
  it('403 for a non-admin', async () => {
    await configure();
    fake();
    const res = await browseGET(
      req('browse', 'provider=suwayomi&sourceId=11', await cookieFor('user')),
    );
    expect(res.status).toBe(403);
  });

  it('409 when not configured', async () => {
    const res = await browseGET(
      req('browse', 'provider=suwayomi&sourceId=11', await cookieFor('admin')),
    );
    expect(res.status).toBe(409);
  });

  it('400 when sourceId is missing or unknown', async () => {
    await configure();
    fake();
    const cookie = await cookieFor('admin');
    expect((await browseGET(req('browse', 'provider=suwayomi', cookie))).status).toBe(400);
    expect((await browseGET(req('browse', 'provider=suwayomi&sourceId=0', cookie))).status).toBe(
      400,
    );
    expect((await browseGET(req('browse', 'provider=suwayomi&sourceId=99', cookie))).status).toBe(
      400,
    );
  });

  it('400 for an incompatible provider/contentType pair', async () => {
    const res = await browseGET(req('browse', 'contentType=ebook&provider=anilist'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'provider does not serve this content type' });
  });

  it('returns Popular and Latest rows for the source', async () => {
    await configure();
    fake();
    const res = await browseGET(
      req('browse', 'provider=suwayomi&sourceId=11', await cookieFor('admin')),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: { id: string; items: { title: string }[] }[] };
    expect(body.rows.map((r) => r.id)).toEqual(['suwayomi-popular', 'suwayomi-latest']);
    expect(body.rows[0]!.items[0]!.title).toBe('One');
  });

  it('filters metadata rows by provider', async () => {
    const hit = {
      anilistId: 1,
      titleEnglish: 'M',
      titleRomaji: 'M',
      titleNative: null,
      coverUrl: null,
      status: 'releasing' as const,
      format: 'MANGA',
      startYear: 2020,
    };
    vi.spyOn(anilistClient, 'trendingManga').mockResolvedValue([hit]);
    vi.spyOn(anilistClient, 'recentManga').mockResolvedValue([hit]);
    vi.spyOn(anilistClient, 'popularManga').mockResolvedValue([hit]);
    const res = await browseGET(req('browse', 'provider=anilist'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: { id: string }[] };
    expect(body.rows.map((r) => r.id)).toEqual(['trending', 'popular', 'fresh']);
  });
});

describe('Suwayomi failures surface as 502', () => {
  const failing = () =>
    installFakeSuwayomi({
      search: {},
      chapters: {},
      graphqlErrorSources: new Set(['11']),
      sources: [{ id: '11', displayName: 'Eleven', lang: 'en' }],
    });

  it('browse: every row failing -> 502 with the message', async () => {
    await configure();
    failing();
    const res = await browseGET(
      req('browse', 'provider=suwayomi&sourceId=11', await cookieFor('admin')),
    );
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain('source exploded');
  });

  it('category: a Suwayomi error -> 502, not 500', async () => {
    await configure();
    failing();
    const res = await categoryGET(
      req(
        'category',
        'contentType=manga&row=suwayomi-popular&sourceId=11',
        await cookieFor('admin'),
      ),
    );
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain('source exploded');
  });
});

describe('GET /api/discover/category - suwayomi rows', () => {
  it('passes the page and reports hasMore', async () => {
    await configure();
    const calls = fake(true);
    const res = await categoryGET(
      req(
        'category',
        'contentType=manga&row=suwayomi-latest&page=3&sourceId=11',
        await cookieFor('admin'),
      ),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: unknown[]; hasMore: boolean };
    expect(body.hasMore).toBe(true);
    expect(body.items).toHaveLength(1);
    const fetchCall = calls.find((c) => c.op === 'FetchSourceManga')!;
    expect(fetchCall.variables).toMatchObject({ type: 'LATEST', page: 3 });
  });

  it('403 for a non-admin, 400 without sourceId', async () => {
    await configure();
    fake();
    const q = 'contentType=manga&row=suwayomi-popular';
    expect(
      (await categoryGET(req('category', `${q}&sourceId=11`, await cookieFor('user')))).status,
    ).toBe(403);
    expect((await categoryGET(req('category', q, await cookieFor('admin')))).status).toBe(400);
  });
});
