import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { mcpRpc } from '../helpers/mcp';
import { insertUser } from '@/server/db/users';
import { createGrant, issueManualAccessToken, registerClient } from '@/server/oauth/store';
import type { OauthAccess } from '@/server/oauth/store';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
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

describe('library tools', () => {
  it('search_library finds the seeded series', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'search_library', { q: 'Test Series' });
    expect(r.failed).toBe(false);
    const out = JSON.parse(r.text);
    expect(out.rows.map((s: { id: number }) => s.id)).toContain(h.seriesId);
  });

  it('get_series returns the volumes list', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'get_series', { id: h.seriesId });
    expect(r.failed).toBe(false);
    const out = JSON.parse(r.text);
    expect(out.volumesList).toHaveLength(1);
    expect(out.volumesList[0].number).toBe(1);
  });

  it('manage_series update changes the series for a full grant', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'manage_series', {
      action: 'update',
      id: h.seriesId,
      monitoring: 'none',
    });
    expect(r.failed).toBe(false);
    const after = JSON.parse((await call(token, 'get_series', { id: h.seriesId })).text);
    expect(after.monitoring).toBe('none');
  });

  it('hides write tools from a read grant and refuses to call them', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id, 'read');
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).toContain('search_library');
    expect(names).not.toContain('manage_series');
    const r = await call(token, 'manage_series', {
      action: 'update',
      id: h.seriesId,
      monitoring: 'none',
    });
    expect(r.failed).toBe(true);
  });

  it('marks manage_series destructive', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const del = (await listTools(token)).find((t) => t.name === 'manage_series');
    expect(del).toBeDefined();
    expect(del?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
  });

  it('hides admin-only library tools from a user-role agent', async () => {
    const u = await makeUser('bob', 'user');
    const token = await agentToken(u.id);
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).toContain('get_series');
    expect(names).not.toContain('manage_library_group');
    expect(names).not.toContain('manage_book_series');
    // Every operation moves or deletes files on disk (reroute_file included).
    expect(names).not.toContain('library_maintenance');
  });

  it('get_series reads a section and rejects missing fields', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id, 'read');
    const vols = await call(token, 'get_series', { id: h.seriesId, section: 'volumes' });
    expect(vols.failed).toBe(false);
    expect(JSON.parse(vols.text).volumes).toHaveLength(1);
    const bad = await call(token, 'get_series', { section: 'volumes' });
    expect(bad.failed).toBe(true);
  });

  it('a read grant sees exactly the read library tools', async () => {
    const { LIBRARY_TOOLS } = await import('@/server/mcp/tools/library');
    const u = await makeUser('root');
    const token = await agentToken(u.id, 'read');
    const names = new Set((await listTools(token)).map((t) => t.name));
    const expected = LIBRARY_TOOLS.filter((t) => t.routes.every((r) => r.safe)).map((t) => t.name);
    expect(expected.sort()).toEqual([
      'find_book_series_candidates',
      'get_book_series',
      'get_dashboard',
      'get_library_summary',
      'get_series',
      'get_user_profile',
      'list_book_series',
      'list_library_groups',
      'search_library',
    ]);
    for (const n of expected) expect(names.has(n)).toBe(true);
    for (const t of LIBRARY_TOOLS) {
      if (!expected.includes(t.name)) expect(names.has(t.name)).toBe(false);
    }
  });

  it('get_library_summary works for an agent (no bearer header)', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const r = await call(token, 'get_library_summary', {});
    expect(r.failed).toBe(false);
    expect(JSON.parse(r.text).total).toBe(1);
  });

  it('create_library_group then list_library_groups round-trips', async () => {
    const u = await makeUser('root');
    const token = await agentToken(u.id);
    const created = await call(token, 'manage_library_group', {
      action: 'create',
      name: 'Fantasy',
    });
    expect(created.failed).toBe(false);
    const listed = await call(token, 'list_library_groups', {});
    expect(listed.text).toContain('Fantasy');
  });
});
