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
import * as anilistCache from '@/server/integrations/anilist/cache';
import * as openlibrary from '@/server/integrations/openlibrary';
import * as googlebooks from '@/server/integrations/googlebooks';
import { installFakeSuwayomi, type FakeCall } from '../../../helpers/fake-suwayomi';
import { GET } from '@/app/api/discover/search/route';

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

function req(qs: string, cookie?: string): Request {
  return new Request(`http://localhost/api/discover/search?${qs}`, {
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
    preferredSources: [{ id: '11', name: 'Eleven' }],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
}

beforeEach(async () => {
  delete process.env.BOOKKEEPRR_DB_PATH;
  await closeDb();
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-discover-suwayomi-'));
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

function fake(over: Partial<Parameters<typeof installFakeSuwayomi>[0]> = {}): FakeCall[] {
  return installFakeSuwayomi({
    search: { '11': { x: [{ id: 1, title: 'One' }] }, '22': { x: [{ id: 2, title: 'Two' }] } },
    chapters: {},
    sources: [
      { id: '0', displayName: 'Local source', lang: 'localsourcelang' },
      { id: '11', displayName: 'Eleven', lang: 'en' },
      { id: '22', displayName: 'TwentyTwo', lang: 'ja' },
    ],
    ...over,
  });
}

describe('GET /api/discover/search - provider=suwayomi', () => {
  it('rejects non-admins with 403', async () => {
    await configure();
    fake();
    const res = await GET(req('q=x&provider=suwayomi', await cookieFor('user')));
    expect(res.status).toBe(403);
    expect(await res.json()).toHaveProperty('message');
  });

  it('returns 409 when Suwayomi is not configured', async () => {
    fake();
    const res = await GET(req('q=x&provider=suwayomi', await cookieFor('admin')));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Suwayomi is not configured' });
  });

  it('returns 400 for a content type Suwayomi does not serve', async () => {
    await configure();
    fake();
    const res = await GET(req('q=x&provider=suwayomi&contentType=ebook', await cookieFor('admin')));
    expect(res.status).toBe(400);
  });

  it('returns 400 for the Local source and for unknown sources', async () => {
    await configure();
    fake();
    const cookie = await cookieFor('admin');
    expect((await GET(req('q=x&provider=suwayomi&sourceId=0', cookie))).status).toBe(400);
    expect((await GET(req('q=x&provider=suwayomi&sourceId=999', cookie))).status).toBe(400);
  });

  it('searches preferred sources without sourceId', async () => {
    await configure();
    const calls = fake();
    const res = await GET(req('q=x&provider=suwayomi', await cookieFor('admin')));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { title: string }[]; hasNextPage?: boolean };
    expect(body.results.map((r) => r.title)).toEqual(['One']);
    expect(body.hasNextPage).toBeUndefined();
    expect(calls.filter((c) => c.op === 'FetchSourceManga')).toHaveLength(1);
  });

  it('with sourceId and page=2 passes the page and returns hasNextPage', async () => {
    await configure();
    const calls = fake({ hasNextPage: true });
    const res = await GET(
      req('q=x&provider=suwayomi&sourceId=22&page=2', await cookieFor('admin')),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { title: string }[]; hasNextPage: boolean };
    expect(body.results.map((r) => r.title)).toEqual(['Two']);
    expect(body.hasNextPage).toBe(true);
    const fetches = calls.filter((c) => c.op === 'FetchSourceManga');
    expect(fetches).toHaveLength(1);
    expect(fetches[0]!.variables).toMatchObject({ source: '22', page: 2, query: 'x' });
  });

  it('provider=all never calls fetchSourceManga', async () => {
    await configure();
    const calls = fake();
    vi.spyOn(anilistCache, 'searchMangaCached').mockResolvedValue([]);
    // The ebook search is OpenLibrary + Google Books: stub both.
    vi.spyOn(openlibrary, 'searchBooks').mockResolvedValue([]);
    vi.spyOn(googlebooks, 'searchVolumes').mockResolvedValue([]);
    await GET(req('q=x&provider=all&contentType=ebook'));
    expect(calls.filter((c) => c.op === 'FetchSourceManga')).toHaveLength(0);
  });
});
