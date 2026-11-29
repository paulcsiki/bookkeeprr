import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { mcpRpc } from '../helpers/mcp';
import { insertUser } from '@/server/db/users';
import { createGrant, issueManualAccessToken, registerClient } from '@/server/oauth/store';
import type { OauthAccess } from '@/server/oauth/store';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { findReleaseByIndexerGuid, upsertReleaseByGuid } from '@/server/db/releases';
import { offeredResultFor } from '@/server/search/offered-results';
import { insertDownload, updateDownload } from '@/server/db/downloads';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { __setNyaaFetcherForTests, __resetNyaaForTests } from '@/server/integrations/nyaa/client';
import {
  __setQbtFetcherForTests,
  __resetQbtForTests,
} from '@/server/integrations/qbittorrent/client';

let h: SeedHandle;
let releaseId: number;

const HASH = 'abcdef0123456789abcdef0123456789abcdef01';

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
  __resetNyaaForTests();
  __resetQbtForTests();
  releaseId = await upsertReleaseByGuid({
    indexerId: 1,
    indexerGuid: 'g1',
    seriesId: h.seriesId,
    title: 'Test Series v01',
    link: `magnet:?xt=urn:btih:${HASH}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
});
afterEach(() => h.cleanup());

async function makeUser(username: string, role: 'admin' | 'user' = 'admin') {
  return insertUser({ username, passwordHash: 'x', role, mustChangePassword: false });
}

async function agentToken(userId: number, access: OauthAccess = 'full') {
  const client = await registerClient({
    clientName: 'Test Agent',
    redirectUris: ['http://localhost/cb'],
  });
  const grant = await createGrant({ userId, clientId: client.id, access, days: 30 });
  return issueManualAccessToken(grant);
}

async function listTools(token: string) {
  const r = await mcpRpc(token, 'tools/list');
  return r.body.result.tools as Array<{ name: string; annotations?: Record<string, unknown> }>;
}

async function call(token: string, name: string, args: object) {
  const r = await mcpRpc(token, 'tools/call', { name, arguments: args });
  const failed = r.body.error !== undefined || r.body.result?.isError === true;
  const text: string = r.body.result?.content?.[0]?.text ?? '';
  return { failed, text, raw: r.body };
}

const ITEM = `<item>
  <title>[Group] Test Series v01</title>
  <link>https://nyaa.si/download/1.torrent</link>
  <guid isPermaLink="true">https://nyaa.si/view/1</guid>
  <pubDate>Mon, 22 May 2026 12:00:00 +0000</pubDate>
  <nyaa:seeders>50</nyaa:seeders><nyaa:leechers>1</nyaa:leechers><nyaa:downloads>100</nyaa:downloads>
  <nyaa:infoHash>${'a'.repeat(40)}</nyaa:infoHash><nyaa:categoryId>3_1</nyaa:categoryId>
  <nyaa:size>100 MiB</nyaa:size><nyaa:comments>0</nyaa:comments>
  <nyaa:trusted>No</nyaa:trusted><nyaa:remake>No</nyaa:remake>
</item>`;

function mockQbt(): void {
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

describe('acquisition tools', () => {
  it('list_downloads returns seeded downloads', async () => {
    await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH });
    const u = await makeUser('root');
    const token = await agentToken(u.id, 'read');
    const r = await call(token, 'list_downloads', {});
    expect(r.failed).toBe(false);
    const out = JSON.parse(r.text);
    expect(JSON.stringify(out)).toContain(HASH);
    const counts = await call(token, 'list_downloads', { section: 'counts' });
    expect(counts.failed).toBe(false);
    expect(Object.keys(JSON.parse(counts.text)).length).toBeGreaterThan(0);
  });

  it('grab_release is hidden from and refused for a read grant', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id, 'read');
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).not.toContain('interactive_search');
    expect(names).not.toContain('grab_release');
    const r = await call(token, 'grab_release', { action: 'release', id: releaseId });
    expect(r.failed).toBe(true);
  });

  it('grab_release downloads a release for a full grant', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    mockQbt();
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'grab_release', { action: 'release', id: releaseId });
    expect(r.failed).toBe(false);
    expect(JSON.parse(r.text).qbtHash).toBe(HASH);
    const bad = await call(token, 'grab_magnet', { seriesId: h.seriesId });
    expect(bad.failed).toBe(true);
  });

  it('interactive_search is hidden from a read grant and works for a full grant', async () => {
    __setNyaaFetcherForTests(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        `<?xml version="1.0"?><rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa" version="2.0"><channel>${ITEM}</channel></rss>`,
    }));
    const u = await makeUser('root');
    const readToken = await agentToken(u.id, 'read');
    const denied = await call(readToken, 'interactive_search', { seriesId: h.seriesId });
    expect(denied.failed).toBe(true);
    const token = await agentToken(u.id);
    const r = await call(token, 'interactive_search', { seriesId: h.seriesId });
    expect(r.failed).toBe(false);
    const out = JSON.parse(r.text);
    expect(out.results).toHaveLength(1);
    expect(out.results[0].matchResult.matches).toBe(true);
  });

  it('a member agent grabs what interactive_search offered, never a hand-made link', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    mockQbt();
    // The fixture's .torrent URL is unreachable (offline), never fetched for real.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    onTestFinished(() => fetchSpy.mockRestore());
    __setNyaaFetcherForTests(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        `<?xml version="1.0"?><rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa" version="2.0"><channel>${ITEM}</channel></rss>`,
    }));
    const u = await makeUser('bob', 'user');
    const token = await agentToken(u.id);
    const found = JSON.parse(
      (await call(token, 'interactive_search', { seriesId: h.seriesId })).text,
    );
    const offered = found.results[0];
    // The search remembers every result it returned, matching or not, for
    // the user it ran as and the series it searched.
    const remembered = (userId: number, seriesId: number) =>
      offeredResultFor(
        `user:${userId}`,
        seriesId,
        offered.item.indexerId,
        offered.item.guid,
        offered.item.link,
      );
    expect(remembered(u.id, h.seriesId)).not.toBeNull();
    expect(remembered(u.id + 1, h.seriesId)).toBeNull();
    expect(remembered(u.id, h.seriesId + 1)).toBeNull();
    const forged = {
      seriesId: h.seriesId,
      item: { ...offered.item, guid: 'hand-made', link: `magnet:?xt=urn:btih:${'c'.repeat(40)}` },
      parsed: offered.parsed,
    };
    const refused = await call(token, 'grab_release', { action: 'interactive', ...forged });
    expect(refused.failed).toBe(true);
    expect(refused.text).toMatch(/Only admins can grab a link that no search returned/);
    const ok = await call(token, 'grab_release', {
      action: 'interactive',
      seriesId: h.seriesId,
      item: offered.item,
      parsed: offered.parsed,
    });
    // Past the permission check: the fixture's .torrent URL is not fetchable
    // here, so the download client step fails, but never with a 403.
    expect(ok.text).not.toMatch(/Only admins|Forbidden/);
    expect(await findReleaseByIndexerGuid(1, offered.item.guid)).not.toBeNull();
  });

  it('hides admin-only acquisition tools from a user-role agent', async () => {
    const u = await makeUser('bob', 'user');
    const token = await agentToken(u.id);
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).toContain('list_downloads');
    expect(names).toContain('grab_release');
    expect(names).not.toContain('manage_download');
    expect(names).not.toContain('run_job');
    expect(names).not.toContain('import_library_files');
    // A free-form magnet is admin-only; grabbing indexer releases is not.
    expect(names).not.toContain('grab_magnet');
    expect(names).not.toContain('manage_scan');
    expect(names).not.toContain('list_scan_groups');
  });

  it('manage_download is destructive and cancel needs a hash', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const t = (await listTools(token)).find((x) => x.name === 'manage_download');
    expect(t?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
    const bad = await call(token, 'manage_download', { action: 'cancel' });
    expect(bad.failed).toBe(true);
    const id = await insertDownload({ releaseId, client: 'qbittorrent', clientRef: HASH });
    await updateDownload(id, { status: 'failed' });
    const ok = await call(token, 'manage_download', { action: 'clear_history' });
    expect(ok.failed).toBe(false);
    expect(JSON.parse(ok.text)).toMatchObject({ ok: true, deleted: 1 });
  });

  it('run_job runs a real job and get_job reports a scan job', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const run = await call(token, 'run_job', { kind: 'import' });
    expect(run.failed).toBe(false);
    expect(JSON.parse(run.text)).toMatchObject({ ok: true, kind: 'import' });
    const t = (await listTools(token)).find((x) => x.name === 'run_job');
    expect(t?.annotations).toMatchObject({ destructiveHint: true });

    const dir = mkdtempSync(join(tmpdir(), 'mcp-scan-'));
    try {
      const start = await call(token, 'manage_scan', { action: 'start', rootPath: dir });
      expect(start.failed).toBe(false);
      const { jobId } = JSON.parse(start.text);
      const job = await call(token, 'get_job', { id: jobId });
      expect(job.failed).toBe(false);
      expect(JSON.parse(job.text)).toMatchObject({ id: jobId, kind: 'library_scan' });
      expect(['pending', 'running', 'done', 'succeeded', 'failed']).toContain(
        JSON.parse(job.text).status,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('discover -> add: add_series creates a manga series visible in search_library', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const sources = await call(token, 'discover', { section: 'sources' });
    expect(sources.failed).toBe(false);
    const add = await call(token, 'add_series', {
      series: {
        anilistId: 424242,
        status: 'releasing',
        rootPath: '/media/manga/Mcp Added',
        qualityProfileId: h.qpId,
        titleEnglish: 'Mcp Added Series',
      },
    });
    expect(add.failed).toBe(false);
    const created = JSON.parse(add.text);
    const found = await call(token, 'search_library', { q: 'Mcp Added' });
    expect(JSON.parse(found.text).rows.map((r: { id: number }) => r.id)).toContain(created.id);
  });

  it('get_calendar and discover sources read for a read grant', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id, 'read');
    const cal = await call(token, 'get_calendar', { from: '2026-01-01', to: '2026-02-01' });
    expect(cal.failed).toBe(false);
    expect(JSON.parse(cal.text).entries).toBeInstanceOf(Array);
    const src = await call(token, 'discover', { section: 'sources' });
    expect(src.failed).toBe(false);
  });
});
