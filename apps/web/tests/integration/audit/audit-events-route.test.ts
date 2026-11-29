import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { GET } from '@/app/api/audit/events/route';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { insertAuditEvent } from '@/server/db/audit';

async function adminCookie(): Promise<string> {
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

async function userCookie(): Promise<string> {
  const u = await insertUser({
    username: 'u',
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

async function seedEvents(): Promise<void> {
  await insertAuditEvent({
    timestamp: new Date(1_700_000_000_000),
    actorKind: 'user',
    actorUserId: 1,
    actorUsername: 'admin',
    action: 'auth.login_success',
    targetKind: null,
    targetId: null,
    metadata: null,
    peerIp: null,
    clientIp: null,
    userAgent: null,
  });
  await insertAuditEvent({
    timestamp: new Date(1_700_001_000_000),
    actorKind: 'anonymous',
    actorUserId: null,
    actorUsername: null,
    action: 'auth.login_failure',
    targetKind: null,
    targetId: null,
    metadata: { reason: 'bad_password' },
    peerIp: null,
    clientIp: null,
    userAgent: null,
  });
}

describe('GET /api/audit/events', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('returns 401 for unauthenticated callers', async () => {
    const res = await GET(new Request('http://localhost/api/audit/events'));
    expect(res.status).toBe(401);
  });

  it('returns 403 for non-admin users', async () => {
    const cookie = await userCookie();
    const res = await GET(
      new Request('http://localhost/api/audit/events', { headers: { cookie } }),
    );
    expect(res.status).toBe(403);
  });

  it('returns paginated events sorted by timestamp desc', async () => {
    const cookie = await adminCookie();
    await seedEvents();
    const res = await GET(
      new Request('http://localhost/api/audit/events', { headers: { cookie } }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: Array<{ action: string }>; total: number };
    expect(body.total).toBe(2);
    expect(body.rows[0]?.action).toBe('auth.login_failure');
    expect(body.rows[1]?.action).toBe('auth.login_success');
  });

  it('filters by action', async () => {
    const cookie = await adminCookie();
    await seedEvents();
    const res = await GET(
      new Request('http://localhost/api/audit/events?action=auth.login_failure', {
        headers: { cookie },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rows: unknown[]; total: number };
    expect(body.total).toBe(1);
  });

  it('filters by any of several comma-separated action prefixes', async () => {
    const cookie = await adminCookie();
    await seedEvents();
    await insertAuditEvent({
      timestamp: new Date(1_700_002_000_000),
      actorKind: 'user',
      actorUserId: 1,
      actorUsername: 'admin',
      action: 'apikey.create',
      targetKind: 'api_key',
      targetId: '7',
      metadata: { label: 'Home Assistant' },
      peerIp: null,
      clientIp: null,
      userAgent: null,
    });
    const res = await GET(
      new Request('http://localhost/api/audit/events?actionPrefix=apikey.,session.', {
        headers: { cookie },
      }),
    );
    const body = (await res.json()) as { rows: Array<{ action: string }>; total: number };
    expect(body.total).toBe(1);
    expect(body.rows[0]?.action).toBe('apikey.create');
  });

  it('searches actions, actors, targets and metadata with q', async () => {
    const cookie = await adminCookie();
    await seedEvents();
    const get = async (q: string): Promise<{ rows: Array<{ action: string }>; total: number }> => {
      const res = await GET(
        new Request(`http://localhost/api/audit/events?q=${encodeURIComponent(q)}`, {
          headers: { cookie },
        }),
      );
      expect(res.status).toBe(200);
      return (await res.json()) as { rows: Array<{ action: string }>; total: number };
    };
    expect((await get('bad_password')).rows.map((r) => r.action)).toEqual(['auth.login_failure']);
    expect((await get('ADMIN')).rows.map((r) => r.action)).toEqual(['auth.login_success']);
    expect((await get('login')).total).toBe(2);
    expect((await get('nothing-like-this')).total).toBe(0);
  });

  it('honours limit + offset', async () => {
    const cookie = await adminCookie();
    await seedEvents();
    const res = await GET(
      new Request('http://localhost/api/audit/events?limit=1&offset=1', {
        headers: { cookie },
      }),
    );
    const body = (await res.json()) as { rows: Array<{ action: string }>; total: number };
    expect(body.total).toBe(2);
    expect(body.rows).toHaveLength(1);
  });

  it('pages strictly older than a before=<timestampMs>:<id> cursor', async () => {
    const cookie = await adminCookie();
    await seedEvents();
    const get = async (qs: string): Promise<Response> =>
      GET(new Request(`http://localhost/api/audit/events?${qs}`, { headers: { cookie } }));
    const first = (await (await get('limit=1')).json()) as {
      rows: Array<{ id: number; timestamp: string; action: string }>;
      total: number;
    };
    expect(first.rows[0]?.action).toBe('auth.login_failure');
    const cursor = `${new Date(first.rows[0]!.timestamp).getTime()}:${first.rows[0]!.id}`;
    // A newer event lands between the two page loads.
    await insertAuditEvent({
      timestamp: new Date(1_800_000_000_000),
      actorKind: 'system',
      actorUserId: null,
      actorUsername: null,
      action: 'settings.update',
      targetKind: null,
      targetId: null,
      metadata: null,
      peerIp: null,
      clientIp: null,
      userAgent: null,
    });
    const res = await get(`limit=1&before=${encodeURIComponent(cursor)}`);
    expect(res.status).toBe(200);
    const next = (await res.json()) as { rows: Array<{ action: string }>; total: number };
    expect(next.rows.map((r) => r.action)).toEqual(['auth.login_success']);
    expect(next.total).toBe(3);
  });

  it('breaks timestamp ties by id in the cursor', async () => {
    const cookie = await adminCookie();
    const ts = new Date(1_700_000_000_000);
    const ids: number[] = [];
    for (const action of ['a.one', 'a.two', 'a.three']) {
      ids.push(
        (
          await insertAuditEvent({
            timestamp: ts,
            actorKind: 'system',
            actorUserId: null,
            actorUsername: null,
            action,
            targetKind: null,
            targetId: null,
            metadata: null,
            peerIp: null,
            clientIp: null,
            userAgent: null,
          })
        ).id,
      );
    }
    const res = await GET(
      new Request(`http://localhost/api/audit/events?before=${ts.getTime()}:${ids[2]}`, {
        headers: { cookie },
      }),
    );
    const body = (await res.json()) as { rows: Array<{ action: string }> };
    expect(body.rows.map((r) => r.action)).toEqual(['a.two', 'a.one']);
  });

  it('rejects a malformed before cursor', async () => {
    const cookie = await adminCookie();
    const res = await GET(
      new Request('http://localhost/api/audit/events?before=yesterday', { headers: { cookie } }),
    );
    expect(res.status).toBe(400);
  });

  it('rejects invalid limit values', async () => {
    const cookie = await adminCookie();
    const res = await GET(
      new Request('http://localhost/api/audit/events?limit=999', { headers: { cookie } }),
    );
    expect(res.status).toBe(400);
  });
});
