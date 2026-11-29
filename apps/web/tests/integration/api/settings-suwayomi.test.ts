import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { expectShape } from '../../helpers/assert-spec';
import { ErrorResponse, MessageResponse } from '@/server/openapi/schemas/common';
import {
  ConnectionTestFailureResponse,
  SettingsOkResponse,
  SuwayomiSettingsResponse,
  SuwayomiSourcesResponse,
  SuwayomiTestResponse,
} from '@/server/openapi/schemas/settings';
import {
  suwayomiSetting,
  isSuwayomiConfigured,
  toConnection,
  type SuwayomiSettings,
} from '@/server/db/settings/suwayomi';
import { GET, PUT } from '@/app/api/settings/suwayomi/route';
import { POST as TEST } from '@/app/api/settings/suwayomi/test/route';
import { GET as SOURCES } from '@/app/api/settings/suwayomi/sources/route';
import { DELETE as DELETE_INDEXER } from '@/app/api/indexers/[id]/route';
import { GET as LIST_INDEXERS, POST as CREATE_INDEXER } from '@/app/api/indexers/route';
import { listIndexers, parseIndexerConfig } from '@/server/db/indexers';
import { listJobsByKind } from '@/server/db/jobs';
import { queryAuditEvents } from '@/server/db/audit';
import { getDb } from '@/server/db/client';
import { indexers } from '@/server/db/schema';
import { buildIndexerInfoUrl } from '@/server/integrations/indexers';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
} from '@/server/integrations/suwayomi';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';

const FIX = join(__dirname, '../../fixtures/suwayomi');
const fx = (n: string): string => readFileSync(join(FIX, `${n}.json`), 'utf8');
const op = (q: string): string => /(?:query|mutation) (\w+)/.exec(q)?.[1] ?? '';

/** Q_SOURCES fixture plus one online source, so the Local-source filter is observable. */
function sourcesBody(): string {
  const base = JSON.parse(fx('Q_SOURCES')) as {
    data: { sources: { totalCount: number; nodes: Record<string, unknown>[] } };
  };
  base.data.sources.nodes.push({
    id: '2499283573021220255',
    name: 'Example Source',
    displayName: 'Example Source (EN)',
    lang: 'en',
    contentWarning: 'NSFW',
    iconUrl: '/api/v1/extension/icon/x',
  });
  base.data.sources.totalCount = 2;
  return JSON.stringify(base);
}

type Call = { url: string; headers: Record<string, string> };
const calls: Call[] = [];

function installFixtures(): void {
  __setSuwayomiFetcherForTests(async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const q = init?.body ? (JSON.parse(init.body) as { query: string }).query : '';
    const name = op(q);
    const body =
      name === 'AboutServer'
        ? fx('Q_ABOUT_SERVER')
        : name === 'Sources'
          ? sourcesBody()
          : fx('Q_SERVER_SETTINGS');
    const bytes = new TextEncoder().encode(body);
    return {
      ok: true,
      status: 200,
      text: async () => body,
      arrayBuffer: async () => bytes.buffer as ArrayBuffer,
    };
  });
}

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  calls.length = 0;
});
afterEach(() => {
  __resetSuwayomiForTests();
  h.cleanup();
});

async function mkUser(role: 'admin' | 'user', username = role): Promise<number> {
  const u = await insertUser({
    username,
    passwordHash: await hashPassword('hunter22'),
    role,
    mustChangePassword: false,
  });
  return u.id;
}
async function cookieFor(role: 'admin' | 'user'): Promise<string> {
  const id = await mkUser(role);
  const s = await createSession({ userId: id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

const VALID: SuwayomiSettings = {
  enabled: true,
  baseUrl: 'http://suwayomi:4567',
  authMode: 'basic',
  username: 'reader',
  password: 'sekrit-pw',
  preferredSources: [{ id: '2499283573021220255', name: 'Example Source (EN)' }],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};

function putReq(headers: Record<string, string>, body: unknown): Request {
  return new Request('http://t/api/settings/suwayomi', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function suwayomiRows() {
  return getDb().select().from(indexers).where(eq(indexers.kind, 'suwayomi'));
}

describe('suwayomi settings DAL', () => {
  it('defaults to disabled with the documented caps', async () => {
    const s = await suwayomiSetting.get();
    expect(s.enabled).toBe(false);
    expect(s.baseUrl).toBe('');
    expect(s.authMode).toBe('none');
    expect(s.preferredSources).toEqual([]);
    expect(s.maxEnqueuePerSeriesPerCycle).toBe(5);
    expect(s.maxConcurrentDownloads).toBe(3);
    expect(isSuwayomiConfigured(s)).toBe(false);
  });

  it('isSuwayomiConfigured needs enabled and a base URL; toConnection maps the fields', () => {
    expect(isSuwayomiConfigured(VALID)).toBe(true);
    expect(isSuwayomiConfigured({ ...VALID, enabled: false })).toBe(false);
    expect(isSuwayomiConfigured({ ...VALID, baseUrl: '' })).toBe(false);
    expect(toConnection(VALID)).toEqual({
      baseUrl: 'http://suwayomi:4567',
      authMode: 'basic',
      username: 'reader',
      password: 'sekrit-pw',
    });
  });
});

describe('GET/PUT /api/settings/suwayomi', () => {
  it('GET masks the password', async () => {
    await suwayomiSetting.set(VALID);
    const res = await GET(
      new Request('http://l/x', { headers: { cookie: await cookieFor('admin') } }),
    );
    await expectShape(SuwayomiSettingsResponse, res, 'GET /api/settings/suwayomi');
    const body = await res.json();
    expect(body.password).toBe('****');
    expect(body.username).toBe('reader');
    expect(JSON.stringify(body)).not.toContain('sekrit-pw');
  });

  it('GET returns an empty password when unset', async () => {
    const body = await (
      await GET(new Request('http://l/x', { headers: { cookie: await cookieFor('admin') } }))
    ).json();
    expect(body.password).toBe('');
  });

  it('PUT is 403 for a non-admin and 401 without credentials', async () => {
    const res = await PUT(putReq({ cookie: await cookieFor('user') }, VALID));
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'PUT /api/settings/suwayomi (403)');
    const anon = await PUT(putReq({}, VALID));
    expect(anon.status).toBe(401);
    await expectShape(MessageResponse, anon, 'PUT /api/settings/suwayomi (401)');
  });

  it('PUT accepts a mobile Bearer token', async () => {
    const id = await mkUser('admin');
    const { token } = await issueMobileToken(id);
    const res = await PUT(putReq({ authorization: `Bearer ${token}` }, VALID));
    expect(res.status).toBe(200);
    await expectShape(SettingsOkResponse, res, 'PUT /api/settings/suwayomi');
  });

  it('PUT with a blank (or masked) password keeps the stored one', async () => {
    const cookie = await cookieFor('admin');
    await suwayomiSetting.set(VALID);
    expect(
      (await PUT(putReq({ cookie }, { ...VALID, username: 'other', password: '' }))).status,
    ).toBe(200);
    let stored = await suwayomiSetting.get();
    expect(stored.username).toBe('other');
    expect(stored.password).toBe('sekrit-pw');
    expect((await PUT(putReq({ cookie }, { ...VALID, password: '****' }))).status).toBe(200);
    stored = await suwayomiSetting.get();
    expect(stored.password).toBe('sekrit-pw');
  });

  it('PUT changing the base URL origin without a new password clears the stored one', async () => {
    const cookie = await cookieFor('admin');
    await suwayomiSetting.set(VALID);
    const moved = { ...VALID, baseUrl: 'http://elsewhere.example:4567', password: '' };
    expect((await PUT(putReq({ cookie }, moved))).status).toBe(200);
    expect((await suwayomiSetting.get()).password).toBe('');

    // Same origin (path change only) keeps it; a new password is stored.
    await suwayomiSetting.set(VALID);
    const samePath = { ...VALID, baseUrl: `${VALID.baseUrl}/`, password: '****' };
    expect((await PUT(putReq({ cookie }, samePath))).status).toBe(200);
    expect((await suwayomiSetting.get()).password).toBe('sekrit-pw');
    const withNew = { ...moved, password: 'brand-new' };
    expect((await PUT(putReq({ cookie }, withNew))).status).toBe(200);
    expect((await suwayomiSetting.get()).password).toBe('brand-new');
  });

  it('PUT 400 on a bad shape or a base URL carrying credentials', async () => {
    const cookie = await cookieFor('admin');
    const bad = await PUT(putReq({ cookie }, { enabled: 'yes' }));
    expect(bad.status).toBe(400);
    await expectShape(ErrorResponse, bad, 'PUT /api/settings/suwayomi (400)');
    const creds = await PUT(putReq({ cookie }, { ...VALID, baseUrl: 'http://u:p@suwayomi:4567' }));
    expect(creds.status).toBe(400);
    const notHttp = await PUT(putReq({ cookie }, { ...VALID, baseUrl: 'ftp://suwayomi' }));
    expect(notHttp.status).toBe(400);
  });

  it('the first enable creates one suwayomi indexer row and enqueues one propose job', async () => {
    const cookie = await cookieFor('admin');
    expect((await PUT(putReq({ cookie }, VALID))).status).toBe(200);
    // A second save while still enabled neither duplicates the row nor re-enqueues.
    expect((await PUT(putReq({ cookie }, { ...VALID, password: '' }))).status).toBe(200);

    const rows = await suwayomiRows();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.name).toBe('Suwayomi');
    expect(row.enabled).toBe(true);
    const cfg = parseIndexerConfig(row.configJson, 'suwayomi');
    expect(cfg).toEqual({
      kind: 'suwayomi',
      queryTemplate: '',
      contentTypes: ['manga', 'comic'],
      categoryByContentType: {},
      pollIntervalSeconds: 900,
    });

    const jobs = await listJobsByKind('suwayomi_link_propose');
    expect(jobs).toHaveLength(1);
    expect(JSON.parse(jobs[0]!.payloadJson)).toEqual({ all: true });
  });

  it('queues another proposal pass when the preferred sources change while enabled', async () => {
    const cookie = await cookieFor('admin');
    const a = { id: '1', name: 'A' };
    const b = { id: '2', name: 'B' };
    const save = async (sources: { id: string; name: string }[]): Promise<void> => {
      const r = await PUT(
        putReq({ cookie }, { ...VALID, password: '', preferredSources: sources }),
      );
      expect(r.status).toBe(200);
    };
    const count = async (): Promise<number> =>
      (await listJobsByKind('suwayomi_link_propose')).length;
    // First enable with no sources yet (the setup flow): one pass, proposes nothing.
    await save([]);
    expect(await count()).toBe(1);
    // Sources go from empty to non-empty: another pass.
    await save([a]);
    expect(await count()).toBe(2);
    // Same sources (even renamed): nothing new.
    await save([{ id: '1', name: 'A renamed' }]);
    expect(await count()).toBe(2);
    // Set and order changes each queue a pass.
    await save([a, b]);
    expect(await count()).toBe(3);
    await save([b, a]);
    expect(await count()).toBe(4);
    // Emptying the list proposes nothing, so nothing is queued.
    await save([]);
    expect(await count()).toBe(4);
  });

  it('returns the queued proposal job id, or null when nothing was queued', async () => {
    const cookie = await cookieFor('admin');
    const first = (await (await PUT(putReq({ cookie }, VALID))).json()) as {
      ok: boolean;
      proposeJobId: number | null;
    };
    const jobs = await listJobsByKind('suwayomi_link_propose');
    expect(first.proposeJobId).toBe(jobs[0]!.id);
    const again = (await (await PUT(putReq({ cookie }, { ...VALID, password: '' }))).json()) as {
      proposeJobId: number | null;
    };
    expect(again.proposeJobId).toBeNull();
  });

  it('one PUT that both first-enables and sets sources queues a single pass', async () => {
    const cookie = await cookieFor('admin');
    expect((await PUT(putReq({ cookie }, VALID))).status).toBe(200);
    expect(await listJobsByKind('suwayomi_link_propose')).toHaveLength(1);
  });

  it('disabling disables the row; re-enabling re-enables the same row', async () => {
    const cookie = await cookieFor('admin');
    await PUT(putReq({ cookie }, VALID));
    await PUT(putReq({ cookie }, { ...VALID, enabled: false, password: '' }));
    let rows = await suwayomiRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.enabled).toBe(false);
    await PUT(putReq({ cookie }, { ...VALID, password: '' }));
    rows = await suwayomiRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.enabled).toBe(true);
  });

  it('the audit event lists changed field names but never the password', async () => {
    const cookie = await cookieFor('admin');
    await PUT(putReq({ cookie }, VALID));
    const { rows } = await queryAuditEvents(
      { action: 'settings.update' },
      { limit: 10, offset: 0 },
    );
    const ev = rows.find((e) => e.targetId === 'suwayomi');
    expect(ev).toBeDefined();
    const serialized = JSON.stringify(ev);
    expect(serialized).toContain('password');
    expect(serialized).not.toContain('sekrit-pw');
  });
});

describe('POST /api/settings/suwayomi/test', () => {
  function testReq(cookie: string, body?: unknown): Request {
    return new Request('http://t/api/settings/suwayomi/test', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  it('returns the version, source count (Local hidden) and downloadAsCbz from the stored settings', async () => {
    installFixtures();
    await suwayomiSetting.set({ ...VALID, authMode: 'none' });
    const res = await TEST(testReq(await cookieFor('admin')));
    expect(res.status).toBe(200);
    await expectShape(SuwayomiTestResponse, res, 'POST /api/settings/suwayomi/test');
    const body = await res.json();
    expect(body).toEqual({ ok: true, version: 'v2.4.2366', sourceCount: 1, downloadAsCbz: false });
  });

  it('tests the submitted values and falls back to the stored password for the same origin', async () => {
    installFixtures();
    await suwayomiSetting.set(VALID);
    const res = await TEST(
      testReq(await cookieFor('admin'), {
        baseUrl: 'http://suwayomi:4567/',
        authMode: 'basic',
        username: 'reader',
        password: '',
      }),
    );
    expect(res.status).toBe(200);
    const expected = `Basic ${Buffer.from('reader:sekrit-pw').toString('base64')}`;
    expect(calls.some((c) => c.headers.authorization === expected)).toBe(true);
  });

  it('never sends the stored password to a different origin', async () => {
    installFixtures();
    await suwayomiSetting.set(VALID);
    await TEST(
      testReq(await cookieFor('admin'), {
        baseUrl: 'http://elsewhere:4567',
        authMode: 'basic',
        username: 'reader',
        password: '',
      }),
    );
    const leaked = `Basic ${Buffer.from('reader:sekrit-pw').toString('base64')}`;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.headers.authorization !== leaked)).toBe(true);
  });

  it('an unreachable server returns ok:false with an error naming the URL', async () => {
    __setSuwayomiFetcherForTests(async () => {
      throw new TypeError('fetch failed');
    });
    await suwayomiSetting.set(VALID);
    const res = await TEST(testReq(await cookieFor('admin')));
    expect(res.status).toBe(502);
    await expectShape(ConnectionTestFailureResponse, res, 'POST /api/settings/suwayomi/test (502)');
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toContain('http://suwayomi:4567');
    expect(body.error).not.toContain('sekrit-pw');
  });

  it('502 when no base URL is configured', async () => {
    const res = await TEST(testReq(await cookieFor('admin')));
    expect(res.status).toBe(502);
    expect((await res.json()).ok).toBe(false);
  });

  it('is admin only', async () => {
    const res = await TEST(testReq(await cookieFor('user')));
    expect(res.status).toBe(403);
  });
});

describe('GET /api/settings/suwayomi/sources', () => {
  function srcReq(cookie: string): Request {
    return new Request('http://t/api/settings/suwayomi/sources', { headers: { cookie } });
  }

  it('lists installed sources without the Local source', async () => {
    installFixtures();
    await suwayomiSetting.set({ ...VALID, authMode: 'none' });
    const res = await SOURCES(srcReq(await cookieFor('admin')));
    expect(res.status).toBe(200);
    await expectShape(SuwayomiSourcesResponse, res, 'GET /api/settings/suwayomi/sources');
    const body = await res.json();
    expect(body.sources).toEqual([
      {
        id: '2499283573021220255',
        displayName: 'Example Source (EN)',
        lang: 'en',
        isNsfw: true,
        supportsLatest: false,
      },
    ]);
  });

  it('lists sources for a saved connection that is turned off', async () => {
    installFixtures();
    await suwayomiSetting.set({ ...VALID, authMode: 'none', enabled: false });
    const res = await SOURCES(srcReq(await cookieFor('admin')));
    expect(res.status).toBe(200);
  });

  it('409 when Suwayomi is not configured', async () => {
    const res = await SOURCES(srcReq(await cookieFor('admin')));
    expect(res.status).toBe(409);
    await expectShape(ErrorResponse, res, 'GET /api/settings/suwayomi/sources (409)');
  });

  it('502 when the server is unreachable', async () => {
    __setSuwayomiFetcherForTests(async () => {
      throw new TypeError('fetch failed');
    });
    await suwayomiSetting.set(VALID);
    const res = await SOURCES(srcReq(await cookieFor('admin')));
    expect(res.status).toBe(502);
    await expectShape(ErrorResponse, res, 'GET /api/settings/suwayomi/sources (502)');
  });
});

describe('suwayomi sentinel indexer in the indexers API', () => {
  it('DELETE of the suwayomi indexer is 409 and the row survives', async () => {
    const cookie = await cookieFor('admin');
    await PUT(putReq({ cookie }, VALID));
    const [row] = await suwayomiRows();
    const res = await DELETE_INDEXER(
      new Request(`http://t/api/indexers/${row!.id}`, { method: 'DELETE', headers: { cookie } }),
      { params: Promise.resolve({ id: String(row!.id) }) },
    );
    expect(res.status).toBe(409);
    await expectShape(ErrorResponse, res, 'DELETE /api/indexers/{id} (409)');
    expect(await suwayomiRows()).toHaveLength(1);
  });

  it('POST with kind suwayomi is 400', async () => {
    const cookie = await cookieFor('admin');
    const res = await CREATE_INDEXER(
      new Request('http://t/api/indexers', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'suwayomi',
          name: 'x',
          baseUrl: 'http://x.test',
          enabled: true,
          configJson: {
            kind: 'suwayomi',
            queryTemplate: '',
            contentTypes: ['manga'],
            categoryByContentType: {},
            pollIntervalSeconds: 900,
          },
        }),
      }),
    );
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'POST /api/indexers (400)');
    expect((await listIndexers()).filter((r) => r.kind === 'suwayomi')).toHaveLength(0);
  });

  it('GET /api/indexers does not list the suwayomi row', async () => {
    const cookie = await cookieFor('admin');
    await PUT(putReq({ cookie }, VALID));
    const res = await LIST_INDEXERS(new Request('http://t/api/indexers', { headers: { cookie } }));
    const body = await res.json();
    expect(body.indexers.map((i: { kind: string }) => i.kind)).not.toContain('suwayomi');
  });

  it('buildIndexerInfoUrl returns null for suwayomi', () => {
    expect(buildIndexerInfoUrl('suwayomi', 'http://suwayomi:4567', 'suwayomi:1:2')).toBeNull();
  });
});
