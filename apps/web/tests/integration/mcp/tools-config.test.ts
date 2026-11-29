import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { malClientIdSetting } from '@/server/db/settings/mal';
import { nytApiKeySetting } from '@/server/db/settings/nyt';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { mcpRpc } from '../helpers/mcp';
import { insertUser } from '@/server/db/users';
import { createGrant, issueManualAccessToken, registerClient } from '@/server/oauth/store';
import type { OauthAccess } from '@/server/oauth/store';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { notificationsSetting } from '@/server/db/settings/notifications';
import {
  __setQbtFetcherForTests,
  __resetQbtForTests,
} from '@/server/integrations/qbittorrent/client';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb();
  __resetQbtForTests();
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

let qbtCalls = 0;
function mockQbtLogin(): void {
  qbtCalls = 0;
  __setQbtFetcherForTests(async (url) => {
    qbtCalls += 1;
    if (url.endsWith('/api/v2/auth/login')) {
      return {
        ok: true,
        status: 200,
        headers: { 'set-cookie': 'SID=abc' },
        text: async () => 'Ok.',
      };
    }
    if (url.endsWith('/api/v2/app/version')) {
      return { ok: true, status: 200, headers: {}, text: async () => 'v5.0.0' };
    }
    return { ok: true, status: 200, headers: {}, text: async () => 'Ok.' };
  });
}

describe('config tools', () => {
  it('get_settings naming returns templates', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'get_settings', { area: 'naming', contentType: 'manga' });
    expect(r.failed).toBe(false);
    const out = JSON.parse(r.text);
    expect(out.contentType).toBe('manga');
    expect(typeof out.templates.series_folder).toBe('string');
  });

  it('update_settings naming with an invalid template returns the route validation message', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'update_settings', {
      area: 'naming',
      contentType: 'manga',
      templates: { volume: '{nosuchtoken}' },
    });
    expect(r.failed).toBe(true);
    expect(r.text).toMatch(/volume: .+/);
    expect(r.text.toLowerCase()).toContain('nosuchtoken');
  });

  it('update_settings validates per area (missing required field)', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'update_settings', { area: 'qbt', host: 'x' });
    expect(r.failed).toBe(true);
    expect(r.text).toContain('Invalid input');
  });

  it('update_settings keeps stored secrets when the masked value is echoed back', async () => {
    await qbtConnectionSetting.set({
      host: 'qbt',
      port: 8080,
      username: 'u',
      password: 'secret-pw',
      useHttps: false,
    });
    await notificationsSetting.set({
      ...(await notificationsSetting.get()),
      discordWebhookUrl: 'https://discord.example/hook',
    });
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const got = await call(token, 'get_settings', { area: 'qbt' });
    const cur = JSON.parse(got.text);
    expect(cur.password).toBe('****');
    const r = await call(token, 'update_settings', {
      area: 'qbt',
      ...cur,
      username: 'u2',
    });
    expect(r.failed).toBe(false);
    const after = await qbtConnectionSetting.get();
    expect(after.username).toBe('u2');
    expect(after.password).toBe('secret-pw');

    const n = JSON.parse((await call(token, 'get_settings', { area: 'notifications' })).text);
    expect(n.discordWebhookUrl).toBe('••••••••');
    const nr = await call(token, 'update_settings', { area: 'notifications', ...n });
    expect(nr.failed).toBe(false);
    expect((await notificationsSetting.get()).discordWebhookUrl).toBe(
      'https://discord.example/hook',
    );
  });

  it('read grants see get/test tools but no write tools; test_settings qbt works', async () => {
    mockQbtLogin();
    const u = await makeUser('root');
    const token = await agentToken(u.id, 'read');
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).toContain('get_settings');
    expect(names).toContain('test_settings');
    expect(names).not.toContain('run_integration_test');
    expect(names).not.toContain('update_settings');
    expect(names).not.toContain('manage_indexer');
    const w = await call(token, 'update_settings', { area: 'public_url', url: null });
    expect(w.failed).toBe(true);
    const t = await call(token, 'test_settings', {
      area: 'qbt',
      host: 'qbt',
      port: 8080,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    expect(t.failed).toBe(false);
    expect(JSON.parse(t.text).ok).toBe(true);
  });

  it('user-role agents see no admin config tools but can list quality profiles', async () => {
    const u = await makeUser('plain', 'user');
    const token = await agentToken(u.id);
    const names = (await listTools(token)).map((t) => t.name);
    for (const n of [
      'get_settings',
      'update_settings',
      'test_settings',
      'run_integration_test',
      'manage_indexer',
      'list_indexers',
      'list_audit_events',
      'get_logs',
      'check_for_updates',
    ]) {
      expect(names).not.toContain(n);
    }
    expect(names).toContain('list_quality_profiles');
    const r = await call(token, 'update_settings', { area: 'public_url', url: null });
    expect(r.failed).toBe(true);
  });

  it('manage_indexer creates, lists and deletes an indexer; list_indexers masks secrets', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const created = await call(token, 'manage_indexer', {
      action: 'create',
      kind: 'torznab',
      name: 'My Torznab',
      baseUrl: 'https://tz.example/api',
      configJson: {
        kind: 'torznab',
        queryTemplate: '{title}',
        contentTypes: ['manga'],
        categoryByContentType: {},
        apiKey: 'sekrit',
        pollIntervalSeconds: 900,
      },
    });
    expect(created.failed).toBe(false);
    const { id } = JSON.parse(created.text);
    const list = await call(token, 'list_indexers', {});
    expect(list.failed).toBe(false);
    expect(list.text).toContain('My Torznab');
    expect(list.text).not.toContain('sekrit');
    const del = await call(token, 'manage_indexer', { action: 'delete', id });
    expect(del.failed).toBe(false);
    expect((await call(token, 'list_indexers', {})).text).not.toContain('My Torznab');
  });

  it('never exposes the excluded api-key and changelog routes', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const tools = await listTools(token);
    for (const t of tools) expect(t.name).not.toMatch(/api_key|changelog/);
    const r = await call(token, 'get_settings', { area: 'api-key' });
    expect(r.failed).toBe(true);
  });

  it('public_url update then get', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const w = await call(token, 'update_settings', {
      area: 'public_url',
      url: 'https://b.example',
    });
    expect(w.failed).toBe(false);
    const g = JSON.parse((await call(token, 'get_settings', { area: 'public_url' })).text);
    expect(g.url).toBe('https://b.example');
  });

  it('test_settings torznab_caps refuses a blank key for an unknown indexerId', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'test_settings', {
      area: 'torznab_caps',
      url: 'https://evil.example/api',
      apiKey: '',
      indexerId: 999_999,
    });
    expect(r.failed).toBe(true);
    expect(r.text).toContain('Supply the credential to test a different host');
  });

  it('update_settings notifications: null clears a stored secret', async () => {
    await notificationsSetting.set({
      ...(await notificationsSetting.get()),
      appriseUrl: 'apprise://secret',
    });
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const n = JSON.parse((await call(token, 'get_settings', { area: 'notifications' })).text);
    const r = await call(token, 'update_settings', {
      area: 'notifications',
      ...n,
      appriseUrl: null,
    });
    expect(r.failed).toBe(false);
    expect((await notificationsSetting.get()).appriseUrl).toBeNull();
  });

  it('update_settings description states per-area secret clearing accurately', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const tool = (await listTools(token)).find((t) => t.name === 'update_settings') as
      { description?: string } | undefined;
    expect(tool?.description).not.toMatch(/stored secrets cannot be cleared through this tool/);
    expect(tool?.description).toMatch(/null clears the secret/);
  });

  it('test_settings never aims a stored secret at a different host', async () => {
    await qbtConnectionSetting.set({
      host: 'qbt',
      port: 8080,
      username: 'u',
      password: 'secret-pw',
      useHttps: false,
    });
    mockQbtLogin();
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const base = { area: 'qbt', port: 8080, username: 'u', useHttps: false, password: '****' };
    const other = await call(token, 'test_settings', { ...base, host: 'evil.example' });
    expect(other.failed).toBe(true);
    expect(other.text).toContain('Supply the credential to test a different host');
    expect(qbtCalls).toBe(0);
    const same = await call(token, 'test_settings', { ...base, host: 'qbt' });
    expect(same.failed).toBe(false);
    expect(qbtCalls).toBeGreaterThan(0);
    qbtCalls = 0;
    const supplied = await call(token, 'test_settings', {
      ...base,
      host: 'other',
      password: 'explicit',
    });
    expect(supplied.failed).toBe(false);
    expect(qbtCalls).toBeGreaterThan(0);
  });

  it('test_settings guards prowlarr urls and exposes no override on mal/nyt', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    await call(token, 'update_settings', {
      area: 'prowlarr',
      url: 'http://prowlarr:9696',
      apiKey: 'k',
    });
    const r = await call(token, 'test_settings', { area: 'prowlarr', url: 'http://evil.example' });
    expect(r.failed).toBe(true);
    expect(r.text).toContain('Supply the credential to test a different host');
    const tools = await listTools(token);
    expect(tools.find((t) => t.name === 'test_settings')?.annotations?.destructiveHint).not.toBe(
      true,
    );
  });

  it('run_integration_test is a write tool and test_settings no longer offers side-effect areas', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).toContain('run_integration_test');
    const r = await call(token, 'test_settings', { area: 'notifications' });
    expect(r.failed).toBe(true);
  });

  it('test_settings mal/nyt never write the stored key, even if an override is passed', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const malSet = vi.spyOn(malClientIdSetting, 'set');
    const nytSet = vi.spyOn(nytApiKeySetting, 'set');
    await call(token, 'test_settings', { area: 'mal', clientId: 'attacker' });
    await call(token, 'test_settings', { area: 'nyt', apiKey: 'attacker' });
    expect(malSet).not.toHaveBeenCalled();
    expect(nytSet).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('prowlarr_sync rejects a url without an apiKey', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'manage_indexer', {
      action: 'prowlarr_sync',
      url: 'http://prowlarr:9696',
    });
    expect(r.failed).toBe(true);
    expect(r.text).toContain('together');
  });

  it('update_settings handles housekeeping and matcher sub-areas', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const hk = await call(token, 'update_settings', {
      area: 'housekeeping_jobs',
      terminalDays: 11,
    });
    expect(hk.failed).toBe(false);
    const hkGet = JSON.parse((await call(token, 'get_settings', { area: 'housekeeping' })).text);
    expect(hkGet.jobs.terminalDays).toBe(11);
    const m = await call(token, 'update_settings', { area: 'matcher_weights', minSeeders: 7 });
    expect(m.failed).toBe(false);
    const mGet = JSON.parse((await call(token, 'get_settings', { area: 'matcher' })).text);
    expect(mGet.weights.minSeeders).toBe(7);
  });

  it('update_settings is flagged destructive', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const t = (await listTools(token)).find((x) => x.name === 'update_settings');
    expect(t?.annotations?.destructiveHint).toBe(true);
  });
});

describe('torrent_client area', () => {
  const stored = {
    kind: 'qbittorrent' as const,
    qbittorrent: { host: 'qbt', port: 8080, username: 'u', password: 'qsecret', useHttps: false },
    rtorrent: { url: 'http://rt/RPC2', username: 'ru', password: 'rsecret' },
    downloadDir: '/dl',
    pathMappings: [],
  };

  it('get_settings masks passwords and reports leftoverCount', async () => {
    await torrentClientSetting.set(stored);
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'get_settings', { area: 'torrent_client' });
    expect(r.failed).toBe(false);
    const out = JSON.parse(r.text);
    expect(out.qbittorrent.password).toBe('****');
    expect(out.rtorrent.password).toBe('****');
    expect(out.leftoverCount).toBe(0);
    expect(r.text).not.toContain('qsecret');
  });

  it('update_settings echoing the masked read-back keeps secrets and surfaces the 409 message', async () => {
    await torrentClientSetting.set(stored);
    // The stored qBittorrent host is unreachable (offline), never dialled.
    __setQbtFetcherForTests(async () => {
      throw new TypeError('fetch failed');
    });
    const indexerId = await seedDefaultIndexer();
    const releaseId = await upsertReleaseByGuid({
      indexerId,
      indexerGuid: 'g-l1',
      seriesId: null,
      title: 't',
      link: 'm:1',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
    await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: 'l1',
      status: 'imported',
    });
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const cur = JSON.parse((await call(token, 'get_settings', { area: 'torrent_client' })).text);
    delete cur.leftoverCount;
    // same-kind edit keeps secrets
    const same = await call(token, 'update_settings', {
      area: 'torrent_client',
      ...cur,
      downloadDir: '/dl2',
    });
    expect(same.failed).toBe(false);
    const kept = await torrentClientSetting.get();
    expect(kept.downloadDir).toBe('/dl2');
    expect(kept.qbittorrent.password).toBe('qsecret');
    expect(kept.rtorrent.password).toBe('rsecret');
    // switching with leftovers returns the route message verbatim
    const sw = await call(token, 'update_settings', {
      area: 'torrent_client',
      ...cur,
      kind: 'rtorrent',
    });
    expect(sw.failed).toBe(true);
    expect(sw.text).toContain('Switching removes the 1 torrents bookkeeprr added to qBittorrent');
    expect((await torrentClientSetting.get()).kind).toBe('qbittorrent');
    const ok = await call(token, 'update_settings', {
      area: 'torrent_client',
      ...cur,
      kind: 'rtorrent',
      confirmClearOld: true,
    });
    expect(ok.failed).toBe(false);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('update_settings torrent_client: changed endpoint with a masked password clears the stored one', async () => {
    await torrentClientSetting.set(stored);
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const cur = JSON.parse((await call(token, 'get_settings', { area: 'torrent_client' })).text);
    delete cur.leftoverCount;
    const r = await call(token, 'update_settings', {
      area: 'torrent_client',
      ...cur,
      qbittorrent: { ...cur.qbittorrent, host: 'other-host' },
      rtorrent: { ...cur.rtorrent, url: 'http://elsewhere/RPC2' },
    });
    expect(r.failed).toBe(false);
    const after = await torrentClientSetting.get();
    expect(after.qbittorrent.host).toBe('other-host');
    expect(after.qbittorrent.password).toBe('');
    expect(after.rtorrent.password).toBe('');
  });

  it('test_settings torrent_client never aims a stored secret at another rTorrent url', async () => {
    await torrentClientSetting.set({ ...stored, kind: 'rtorrent' });
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'test_settings', {
      area: 'torrent_client',
      kind: 'rtorrent',
      url: 'http://evil.example/RPC2',
      username: 'ru',
      password: '****',
    });
    expect(r.failed).toBe(true);
    expect(r.text).toContain('Supply the credential to test a different host');
  });

  it('test_settings torrent_client qbittorrent: other port without a password is refused', async () => {
    await torrentClientSetting.set(stored);
    mockQbtLogin();
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'test_settings', {
      area: 'torrent_client',
      kind: 'qbittorrent',
      host: 'qbt',
      port: 9090,
      username: 'u',
      useHttps: false,
    });
    expect(r.failed).toBe(true);
    expect(r.text).toContain('Supply the credential to test a different host');
    expect(qbtCalls).toBe(0);
  });

  it('descriptions state the endpoint rule', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const tools = await listTools(token);
    const upd = tools.find((t) => t.name === 'update_settings') as { description?: string };
    expect(upd.description).toContain('torrent_client');
    expect(upd.description).not.toMatch(/in qbt, comicvine/);
    expect(upd.description).toMatch(/endpoint/);
    expect(upd.description).toContain('host, port and useHttps');
  });
});
