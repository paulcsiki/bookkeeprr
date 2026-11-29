import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { oauthClients, oauthGrants } from '@/server/db/schema';
import { insertUser } from '@/server/db/users';
import {
  consumeAuthCode,
  createAuthCode,
  createGrant,
  issueManualAccessToken,
  issueTokenPair,
  listActiveGrantsForUser,
  purgeExpiredOauth,
  registerClient,
  resolveAccessToken,
  revokeAllGrantsForUser,
  revokeGrant,
  revokeToken,
  rotateRefreshToken,
  getClientByClientId,
} from '@/server/oauth/store';

const DAY = 24 * 60 * 60 * 1000;
let h: SeedHandle;
let userId: number;
let clientRowId: number;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const u = await insertUser({
    username: 'alice',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
  const c = await registerClient({ clientName: 'Agent', redirectUris: ['http://localhost/cb'] });
  clientRowId = c.id;
});
afterEach(() => h.cleanup());

describe('clients', () => {
  it('registers and looks up a client', async () => {
    const c = await getClientByClientId(
      (await getDb().select().from(oauthClients).limit(1))[0]!.clientId,
    );
    expect(c?.clientName).toBe('Agent');
    expect(JSON.parse(c!.redirectUrisJson)).toEqual(['http://localhost/cb']);
    expect(c!.clientId).toMatch(/^cid_/);
    expect(await getClientByClientId('nope')).toBeNull();
  });
});

describe('grants', () => {
  it('sets expiry from days', async () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const g = await createGrant({ userId, clientId: clientRowId, access: 'full', days: 30, now });
    expect(g.expiresAt.getTime()).toBe(now.getTime() + 30 * DAY);
  });

  it('rejects access values other than full/read', async () => {
    await expect(
      createGrant({ userId, clientId: clientRowId, access: 'admin' as 'full', days: 30 }),
    ).rejects.toThrow();
    await expect(
      createAuthCode({
        userId,
        clientId: clientRowId,
        redirectUri: 'http://localhost/cb',
        codeChallenge: 'c',
        access: 'write' as 'full',
        days: 30,
        resource: null,
      }),
    ).rejects.toThrow();
  });

  it('rejects days outside 7/30/90', async () => {
    await expect(
      createGrant({ userId, clientId: clientRowId, access: 'full', days: 45 as 30 }),
    ).rejects.toThrow();
    await expect(
      createAuthCode({
        userId,
        clientId: clientRowId,
        redirectUri: 'http://localhost/cb',
        codeChallenge: 'c',
        access: 'read',
        days: 45 as 30,
        resource: null,
      }),
    ).rejects.toThrow();
  });
});

describe('tokens', () => {
  it('caps access expiry at grant expiry', async () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const g = await createGrant({ userId, clientId: clientRowId, access: 'full', days: 7, now });
    const near = new Date(g.expiresAt.getTime() - 20 * 60 * 1000);
    const pair = await issueTokenPair(g, near);
    expect(pair.accessExpiresAt.getTime()).toBe(g.expiresAt.getTime());
    const early = await issueTokenPair(g, now);
    expect(early.accessExpiresAt.getTime()).toBe(now.getTime() + 60 * 60 * 1000);
  });

  it('resolves, then returns null after revokeGrant', async () => {
    const g = await createGrant({ userId, clientId: clientRowId, access: 'read', days: 7 });
    const pair = await issueTokenPair(g);
    const r = await resolveAccessToken(pair.accessToken);
    expect(r?.grant.id).toBe(g.id);
    expect(r?.client.id).toBe(clientRowId);
    expect(await resolveAccessToken(pair.refreshToken)).toBeNull();
    expect(await resolveAccessToken('bkm_unknown')).toBeNull();
    expect(await revokeGrant(g.id, userId + 99)).toBe(false);
    expect(await revokeGrant(g.id, userId)).toBe(true);
    expect(await resolveAccessToken(pair.accessToken)).toBeNull();
  });

  it('returns null for an expired access token', async () => {
    const g = await createGrant({ userId, clientId: clientRowId, access: 'read', days: 7 });
    const pair = await issueTokenPair(g);
    expect(
      await resolveAccessToken(pair.accessToken, new Date(Date.now() + 2 * 60 * 60 * 1000)),
    ).toBeNull();
  });

  it('throttles last_used_at bumps to once a minute', async () => {
    const g = await createGrant({ userId, clientId: clientRowId, access: 'read', days: 7 });
    const pair = await issueTokenPair(g);
    const t0 = new Date(Date.now() + 1000);
    await resolveAccessToken(pair.accessToken, t0);
    const read = async () =>
      (await getDb().select().from(oauthGrants).where(eq(oauthGrants.id, g.id)))[0]!.lastUsedAt;
    expect((await read())?.getTime()).toBe(t0.getTime());
    await resolveAccessToken(pair.accessToken, new Date(t0.getTime() + 30_000));
    expect((await read())?.getTime()).toBe(t0.getTime());
    await resolveAccessToken(pair.accessToken, new Date(t0.getTime() + 61_000));
    expect((await read())?.getTime()).toBe(t0.getTime() + 61_000);
  });

  it('manual access token expires at grant expiry; revokeToken revokes the grant', async () => {
    const g = await createGrant({ userId, clientId: clientRowId, access: 'read', days: 90 });
    const tok = await issueManualAccessToken(g);
    expect((await resolveAccessToken(tok))?.grant.id).toBe(g.id);
    await revokeToken(tok);
    expect(await resolveAccessToken(tok)).toBeNull();
  });

  it('revokeAllGrantsForUser revokes every active grant', async () => {
    await createGrant({ userId, clientId: clientRowId, access: 'read', days: 7 });
    await createGrant({ userId, clientId: clientRowId, access: 'full', days: 30 });
    expect(await revokeAllGrantsForUser(userId)).toBe(2);
    expect(await listActiveGrantsForUser(userId)).toHaveLength(0);
  });
});

describe('auth codes', () => {
  const mk = (now?: Date) =>
    createAuthCode({
      userId,
      clientId: clientRowId,
      redirectUri: 'http://localhost/cb',
      codeChallenge: 'chal',
      access: 'full',
      days: 30,
      resource: null,
      now,
    });

  it('is single use', async () => {
    const code = await mk();
    const row = await consumeAuthCode(code);
    expect(row?.codeChallenge).toBe('chal');
    expect(await consumeAuthCode(code)).toBeNull();
  });

  it('expires after 60 s', async () => {
    const t = new Date('2026-01-01T00:00:00Z');
    const code = await mk(t);
    expect(await consumeAuthCode(code, new Date(t.getTime() + 61_000))).toBeNull();
    expect(await consumeAuthCode('code_unknown')).toBeNull();
  });
});

describe('refresh rotation', () => {
  it('allows a retry within 10 s and revokes on later reuse', async () => {
    const t0 = new Date('2026-01-01T00:00:00Z');
    const g = await createGrant({
      userId,
      clientId: clientRowId,
      access: 'full',
      days: 30,
      now: t0,
    });
    const pair = await issueTokenPair(g, t0);
    const r1 = await rotateRefreshToken(pair.refreshToken, new Date(t0.getTime() + 1000));
    expect(r1.kind).toBe('ok');
    const retry = await rotateRefreshToken(pair.refreshToken, new Date(t0.getTime() + 6000));
    expect(retry.kind).toBe('ok');
    const reuse = await rotateRefreshToken(pair.refreshToken, new Date(t0.getTime() + 12_000));
    expect(reuse.kind).toBe('reuse_revoked');
    const row = (await getDb().select().from(oauthGrants).where(eq(oauthGrants.id, g.id)))[0]!;
    expect(row.revokedAt).not.toBeNull();
    if (r1.kind === 'ok') {
      expect(await resolveAccessToken(r1.accessToken, new Date(t0.getTime() + 13_000))).toBeNull();
    }
  });

  it('returns invalid for unknown tokens, access tokens and expired grants', async () => {
    const t0 = new Date('2026-01-01T00:00:00Z');
    const g = await createGrant({
      userId,
      clientId: clientRowId,
      access: 'full',
      days: 7,
      now: t0,
    });
    const pair = await issueTokenPair(g, t0);
    expect((await rotateRefreshToken('bkmr_unknown', t0)).kind).toBe('invalid');
    expect((await rotateRefreshToken(pair.accessToken, t0)).kind).toBe('invalid');
    expect(
      (await rotateRefreshToken(pair.refreshToken, new Date(t0.getTime() + 8 * DAY))).kind,
    ).toBe('invalid');
  });
});

describe('listing and purge', () => {
  it('lists only active grants with client info', async () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const live = await createGrant({
      userId,
      clientId: clientRowId,
      access: 'read',
      days: 30,
      now,
    });
    const revoked = await createGrant({
      userId,
      clientId: clientRowId,
      access: 'read',
      days: 30,
      now,
    });
    await createGrant({ userId, clientId: clientRowId, access: 'read', days: 7, now });
    await revokeGrant(revoked.id);
    const list = await listActiveGrantsForUser(userId, new Date(now.getTime() + 10 * DAY));
    expect(list.map((g) => g.id)).toEqual([live.id]);
    expect(list[0]!.clientName).toBe('Agent');
    expect(list[0]!.isManual).toBe(false);
  });

  it('purges expired rows and stale dynamic clients', async () => {
    const t0 = new Date('2026-01-01T00:00:00Z');
    const manual = await registerClient({
      clientName: 'Manual',
      redirectUris: [],
      isManual: true,
    });
    const g = await createGrant({
      userId,
      clientId: clientRowId,
      access: 'full',
      days: 7,
      now: t0,
    });
    await issueTokenPair(g, t0);
    await createAuthCode({
      userId,
      clientId: clientRowId,
      redirectUri: 'http://localhost/cb',
      codeChallenge: 'c',
      access: 'full',
      days: 7,
      resource: null,
      now: t0,
    });
    const later = new Date(t0.getTime() + 8 * DAY);
    const mid = await purgeExpiredOauth(later);
    expect(mid.codes).toBe(1);
    expect(mid.tokens).toBe(2);
    expect(mid.grants).toBe(0);
    expect(mid.clients).toBe(0);
    const muchLater = new Date(t0.getTime() + 60 * DAY);
    // age the clients so they predate the cutoff
    await getDb().update(oauthClients).set({ createdAt: t0 });
    const end = await purgeExpiredOauth(muchLater);
    expect(end.grants).toBe(1);
    expect(end.clients).toBe(1);
    const remaining = await getDb().select().from(oauthClients);
    expect(remaining.map((c) => c.id)).toEqual([manual.id]);
  });
});
