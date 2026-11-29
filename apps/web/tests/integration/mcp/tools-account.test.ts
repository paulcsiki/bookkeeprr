import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { mcpRpc } from '../helpers/mcp';
import { getUser, insertUser } from '@/server/db/users';
import { createGrant, issueManualAccessToken, registerClient } from '@/server/oauth/store';
import type { OauthAccess } from '@/server/oauth/store';
import { generateApiKey, listApiKeysForUser } from '@/server/db/api-keys';
import { createSession, hashSessionToken, listSessionsForUser } from '@/server/db/sessions';
import { oidcConfigSetting } from '@/server/db/settings/oidc';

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

describe('account, user and auth-config tools', () => {
  it('manage_user creates a user (non-destructive); delete_user and auth config tools are destructive', async () => {
    const admin = await makeUser('root');
    const token = await agentToken(admin.id);
    const tools = await listTools(token);
    const by = (n: string) => tools.find((t) => t.name === n);
    expect(by('manage_user')?.annotations).toMatchObject({ destructiveHint: false });
    expect(by('delete_user')?.annotations).toMatchObject({ destructiveHint: true });
    expect(by('reset_user_password')?.annotations).toMatchObject({ destructiveHint: true });
    // Sign-in settings are read-only for agents: there is no update tool.
    expect(by('update_auth_config')).toBeUndefined();
    expect(by('test_auth_config')?.annotations).toMatchObject({ readOnlyHint: true });

    const created = await call(token, 'manage_user', {
      action: 'create',
      username: 'newbie',
      password: 'correct-horse-9',
      role: 'user',
    });
    expect(created.failed).toBe(false);
    const id = JSON.parse(created.text).user.id as number;
    expect((await getUser(id))?.username).toBe('newbie');

    const list = await call(token, 'list_users', {});
    expect(JSON.parse(list.text).users.map((u: { username: string }) => u.username)).toContain(
      'newbie',
    );

    const del = await call(token, 'delete_user', { id });
    expect(del.failed).toBe(false);
    expect(await getUser(id)).toBeNull();
  });

  it('OIDC settings are read-only for agents; the secret stays masked', async () => {
    const admin = await makeUser('root');
    const token = await agentToken(admin.id);
    await oidcConfigSetting.set({ ...(await oidcConfigSetting.get()), clientSecret: 's3cret' });
    const test = await call(token, 'test_auth_config', {
      area: 'oidc',
      issuer: 'https://idp.example',
      clientId: 'cid',
    });
    expect(test.failed).toBe(true);
    const got = await call(token, 'get_auth_config', { area: 'oidc' });
    expect(got.failed).toBe(false);
    expect(got.text).not.toContain('s3cret');
  });

  it('user-role agents do not see admin tools; routes would 403 anyway', async () => {
    const u = await makeUser('plain', 'user');
    const token = await agentToken(u.id);
    const names = (await listTools(token)).map((t) => t.name);
    for (const n of [
      'list_users',
      'manage_user',
      'delete_user',
      'reset_user_password',
      'get_auth_config',
      'test_auth_config',
    ]) {
      expect(names).not.toContain(n);
    }
    const r = await call(token, 'delete_user', { id: 1 });
    expect(r.failed).toBe(true);
  });

  it('get_account lists API keys without secrets; delete via manage_account_credentials', async () => {
    const u = await makeUser('plain', 'user');
    const gen = await generateApiKey(u.id, 'ci key');
    const token = await agentToken(u.id);
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).not.toContain('create_api_key');
    const r = await call(token, 'get_account', { section: 'api_keys' });
    expect(r.failed).toBe(false);
    const keys = JSON.parse(r.text).keys as Array<Record<string, unknown>>;
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({ id: gen.id, name: 'ci key' });
    expect(r.text).not.toContain(gen.plaintext);
    expect(Object.keys(keys[0]!)).not.toContain('keyHash');

    const del = await call(token, 'manage_account_credentials', {
      action: 'delete_api_key',
      id: gen.id,
    });
    expect(del.failed).toBe(false);
    expect(await listApiKeysForUser(u.id)).toHaveLength(0);
  });

  it('update_account edits the profile; per-user notification prefs are not offered', async () => {
    const u = await makeUser('plain', 'user');
    const token = await agentToken(u.id);
    const p = await call(token, 'update_account', {
      action: 'update_profile',
      displayName: 'Plain Person',
    });
    expect(p.failed).toBe(false);
    expect((await getUser(u.id))?.displayName).toBe('Plain Person');
    const n = await call(token, 'update_account', {
      action: 'update_notifications',
      eventFailure: false,
    });
    expect(n.failed).toBe(true);
    const got = await call(token, 'get_account', { section: 'notifications' });
    expect(got.failed).toBe(true);
  });

  it('read grants cannot write reading progress or goals', async () => {
    const u = await makeUser('plain', 'user');
    const token = await agentToken(u.id, 'read');
    const names = (await listTools(token)).map((t) => t.name);
    expect(names).toContain('get_reading');
    expect(names).toContain('get_account');
    for (const n of [
      'update_reading',
      'delete_reading_progress',
      'update_account',
      'manage_account_credentials',
    ]) {
      expect(names).not.toContain(n);
    }
    const w = await call(token, 'update_reading', { action: 'set_goals', yearlyBooks: 5 });
    expect(w.failed).toBe(true);
    const d = await call(token, 'delete_reading_progress', { readableKey: 'page:file:1' });
    expect(d.failed).toBe(true);
  });

  it('get_reading stats works for a user role; goals round trip', async () => {
    const u = await makeUser('plain', 'user');
    const token = await agentToken(u.id);
    const s = await call(token, 'get_reading', { section: 'stats' });
    expect(s.failed).toBe(false);
    expect(JSON.parse(s.text).days).toHaveLength(7);
    const pace = await call(token, 'get_reading', { section: 'pace' });
    expect(JSON.parse(pace.text).pagesPerDay).toBeNull();
    const set = await call(token, 'update_reading', { action: 'set_goals', yearlyBooks: 12 });
    expect(set.failed).toBe(false);
    const g = await call(token, 'get_reading', { section: 'goals' });
    expect(JSON.parse(g.text).yearlyBooks).toBe(12);
    const missing = await call(token, 'get_reading', { section: 'progress' });
    expect(missing.failed).toBe(true);
    expect(missing.text).toContain('readableKey');
  });

  it('get_account sessions lists the user sessions', async () => {
    const u = await makeUser('plain', 'user');
    const token = await agentToken(u.id);
    const r = await call(token, 'get_account', { section: 'sessions' });
    expect(r.failed).toBe(false);
    expect(JSON.parse(r.text).sessions).toEqual([]);
  });

  it('agents cannot reset their own password; created users and resets force a password change', async () => {
    const admin = await makeUser('root');
    const other = await makeUser('other', 'user');
    const token = await agentToken(admin.id);
    const own = await call(token, 'reset_user_password', {
      id: admin.id,
      newPassword: 'correct-horse-9',
    });
    expect(own.failed).toBe(true);
    expect(own.text).toContain('Not available to AI agents for your own account');
    expect((await getUser(admin.id))?.passwordHash).toBe('x');

    const created = await call(token, 'manage_user', {
      action: 'create',
      username: 'fresh',
      password: 'correct-horse-9',
      role: 'user',
      mustChangePassword: false,
    });
    expect(created.failed).toBe(false);
    expect((await getUser(JSON.parse(created.text).user.id))?.mustChangePassword).toBe(true);

    const reset = await call(token, 'reset_user_password', {
      id: other.id,
      newPassword: 'correct-horse-9',
      mustChangePassword: false,
    });
    expect(reset.failed).toBe(false);
    const after = await getUser(other.id);
    expect(after?.passwordHash).not.toBe('x');
    expect(after?.mustChangePassword).toBe(true);
  });

  it('manage_account_credentials revokes a session by prefix', async () => {
    const u = await makeUser('plain', 'user');
    const s = await createSession({ userId: u.id, userAgent: 'test', ipAddress: null });
    const token = await agentToken(u.id);
    const list = await call(token, 'get_account', { section: 'sessions' });
    const id = JSON.parse(list.text).sessions[0].id as string;
    expect(id).toBe(hashSessionToken(s.token).slice(0, 12));
    const r = await call(token, 'manage_account_credentials', {
      action: 'revoke_session',
      tokenPrefix: id,
    });
    expect(r.failed).toBe(false);
    expect(await listSessionsForUser(u.id)).toHaveLength(0);
  });
});
