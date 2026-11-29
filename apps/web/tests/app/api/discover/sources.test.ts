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
import { searchProvidersSetting } from '@/server/db/settings/search-providers';
import { __resetSuwayomiForTests } from '@/server/integrations/suwayomi';
import { installFakeSuwayomi } from '../../../helpers/fake-suwayomi';
import { GET } from '@/app/api/discover/sources/route';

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

const req = (cookie?: string): Request =>
  new Request('http://localhost/api/discover/sources', { headers: cookie ? { cookie } : {} });

async function configure(preferred: string[]): Promise<void> {
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: 'http://suwayomi.test',
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: preferred.map((id) => ({ id, name: id })),
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
}

function fake(unreachable = false): void {
  installFakeSuwayomi({
    search: {},
    chapters: {},
    unreachable,
    sources: [
      { id: '0', displayName: 'Local source', lang: 'localsourcelang' },
      { id: '11', displayName: 'Eleven', lang: 'en' },
      { id: '22', displayName: 'TwentyTwo', lang: 'en' },
    ],
  });
}

beforeEach(async () => {
  delete process.env.BOOKKEEPRR_DB_PATH;
  await closeDb();
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-discover-sources-'));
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

describe('GET /api/discover/sources', () => {
  it('lists every metadata provider, including mal and novelupdates, with enabled from settings', async () => {
    await searchProvidersSetting.set({
      anilist: true,
      mal: false,
      mangadex: true,
      comicvine: true,
      openlibrary: true,
      audnex: true,
      novelupdates: false,
    });
    const body = (await (await GET(req(await cookieFor('user')))).json()) as {
      sources: { id: string; configured: boolean; enabled: boolean; contentTypes: string[] }[];
      suwayomi?: unknown;
    };
    const byId = Object.fromEntries(body.sources.map((s) => [s.id, s]));
    expect(Object.keys(byId).sort()).toEqual(
      ['anilist', 'audnex', 'comicvine', 'mal', 'mangadex', 'novelupdates', 'openlibrary'].sort(),
    );
    expect(byId.mal).toMatchObject({ enabled: false, contentTypes: ['manga'] });
    expect(byId.novelupdates).toMatchObject({ enabled: false, contentTypes: ['light_novel'] });
    expect(byId.anilist).toMatchObject({ enabled: true, contentTypes: ['manga', 'light_novel'] });
  });

  it('gives a non-admin no suwayomi key', async () => {
    await configure([]);
    fake();
    const body = (await (await GET(req(await cookieFor('user')))).json()) as Record<
      string,
      unknown
    >;
    expect('suwayomi' in body).toBe(false);
  });

  it('gives an unauthenticated caller no suwayomi key', async () => {
    await configure([]);
    fake();
    const res = await GET(req());
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect('suwayomi' in body).toBe(false);
  });

  it('gives an admin the sources with preferredRank and no Local source', async () => {
    await configure(['22', '11']);
    fake();
    const body = (await (await GET(req(await cookieFor('admin')))).json()) as {
      suwayomi: {
        sources: { id: string; preferredRank: number | null; supportsLatest: boolean }[];
      };
    };
    expect(body.suwayomi.sources.map((s) => s.id).sort()).toEqual(['11', '22']);
    const byId = Object.fromEntries(body.suwayomi.sources.map((s) => [s.id, s]));
    expect(byId['22']!.preferredRank).toBe(0);
    expect(byId['11']!.preferredRank).toBe(1);
    expect(byId['11']!.supportsLatest).toBe(true);
  });

  it('gives a null preferredRank to a non-preferred source', async () => {
    await configure(['11']);
    fake();
    const body = (await (await GET(req(await cookieFor('admin')))).json()) as {
      suwayomi: { sources: { id: string; preferredRank: number | null }[] };
    };
    expect(body.suwayomi.sources.find((s) => s.id === '22')!.preferredRank).toBeNull();
  });

  it('omits suwayomi when it is not configured', async () => {
    const body = (await (await GET(req(await cookieFor('admin')))).json()) as Record<
      string,
      unknown
    >;
    expect('suwayomi' in body).toBe(false);
  });

  it('reports a listing failure as { sources: [], error }', async () => {
    await configure([]);
    fake(true);
    const body = (await (await GET(req(await cookieFor('admin')))).json()) as {
      suwayomi: { sources: unknown[]; error?: string };
    };
    expect(body.suwayomi.sources).toEqual([]);
    expect(body.suwayomi.error).toBeTruthy();
  });
});
