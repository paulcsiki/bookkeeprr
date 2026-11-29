import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser } from '@/server/db/users';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';
import { insertAuditEvent } from '@/server/db/audit';
import { GET } from '@/app/api/mobile/audit/events/route';

let h: SeedHandle;
let token: string;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  token = (await issueMobileToken(admin.id)).token;
});
afterEach(() => h.cleanup());

async function seed(action: string, n = 1): Promise<void> {
  for (let i = 0; i < n; i++) {
    await insertAuditEvent({
      actorKind: 'user',
      actorUserId: null,
      actorUsername: 'admin',
      action,
      targetKind: null,
      targetId: null,
      metadata: null,
      peerIp: null,
      clientIp: null,
      userAgent: null,
    });
  }
}

async function get(qs: string) {
  const res = await GET(
    new Request(`http://localhost/api/mobile/audit/events?${qs}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
  );
  expect(res.status).toBe(200);
  return (await res.json()) as {
    rows: Array<{ id: number; action: string }>;
    total: number;
    nextCursor?: string;
  };
}

describe('GET /api/mobile/audit/events filters in SQL', () => {
  it('errors finds an old failure past a page of logins, with a filtered total', async () => {
    await seed('auth.login_failure');
    await seed('notification.failed');
    await seed('auth.login_success', 60);
    const body = await get('filter=errors&limit=50');
    expect(body.total).toBe(2);
    expect(body.rows.map((r) => r.action).sort()).toEqual([
      'auth.login_failure',
      'notification.failed',
    ]);
    expect(body.nextCursor).toBeUndefined();
  });

  it('writes pages past logins and excludes login/logout', async () => {
    await seed('series.create');
    await seed('auth.login_success', 60);
    await seed('auth.logout', 2);
    const body = await get('filter=writes&limit=50');
    expect(body.total).toBe(1);
    expect(body.rows.map((r) => r.action)).toEqual(['series.create']);
  });

  it('pages with nextCursor over the filtered set', async () => {
    await seed('series.update', 5);
    await seed('auth.login_success', 5);
    const p1 = await get('filter=writes&limit=3');
    expect(p1.rows).toHaveLength(3);
    expect(p1.nextCursor).toBeDefined();
    const p2 = await get(`filter=writes&limit=3&cursor=${p1.nextCursor}`);
    expect(p2.rows).toHaveLength(2);
    expect(p2.nextCursor).toBeUndefined();
  });

  it('events written between two pages do not repeat rows on the next page', async () => {
    await seed('series.update', 5);
    const p1 = await get('limit=3');
    await seed('series.create', 2); // newer events arrive while the admin scrolls
    const p2 = await get(`limit=3&cursor=${p1.nextCursor}`);
    const ids1 = p1.rows.map((r) => r.id);
    const ids2 = p2.rows.map((r) => r.id);
    expect(p2.rows).toHaveLength(2);
    expect(ids2.filter((id) => ids1.includes(id))).toEqual([]);
    expect(p2.rows.every((r) => r.action === 'series.update')).toBe(true);
  });

  it('still accepts the numeric offset cursor of older clients', async () => {
    await seed('series.update', 5);
    const body = await get('limit=3&cursor=3');
    expect(body.rows).toHaveLength(2);
  });

  it('rejects a malformed cursor', async () => {
    const res = await GET(
      new Request('http://localhost/api/mobile/audit/events?cursor=k:nope', {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(res.status).toBe(400);
  });

  it('action is an exact match', async () => {
    await seed('series.update', 2);
    await seed('series.create');
    const body = await get('action=series.create');
    expect(body.total).toBe(1);
    expect(body.rows[0]?.action).toBe('series.create');
  });
});
