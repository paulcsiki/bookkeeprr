import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { POST } from '@/app/api/users/route';
import { getUser, insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { UserCreatedResponse } from '@/server/openapi/schemas/users';
import { expectShape } from '../../helpers/assert-spec';

async function adminCookie(): Promise<string> {
  const admin = await insertUser({
    username: 'admin@example.org',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

async function create(cookie: string, body: Record<string, unknown>): Promise<Response> {
  return POST(
    new Request('http://localhost/api/users', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'pwd12345', role: 'user', ...body }),
    }),
  );
}

describe('POST /api/users display name', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('stores a trimmed display name', async () => {
    const cookie = await adminCookie();
    const res = await create(cookie, { username: 'alice@example.org', displayName: '  Alice  ' });
    expect(res.status).toBe(201);
    const body = await expectShape(UserCreatedResponse, res, 'POST /api/users');
    expect(body.user.displayName).toBe('Alice');
    expect((await getUser(body.user.id))?.displayName).toBe('Alice');
  });

  it.each([
    ['omitted', {}],
    ['blank', { displayName: '   ' }],
    ['null', { displayName: null }],
  ])('leaves the display name unset when %s', async (_label, extra) => {
    const cookie = await adminCookie();
    const res = await create(cookie, { username: 'bob@example.org', ...extra });
    expect(res.status).toBe(201);
    const body = await expectShape(UserCreatedResponse, res, 'POST /api/users');
    expect(body.user.displayName).toBeNull();
  });

  it('refuses a display name over 80 characters', async () => {
    const cookie = await adminCookie();
    const res = await create(cookie, {
      username: 'carol@example.org',
      displayName: 'x'.repeat(81),
    });
    expect(res.status).toBe(400);
  });
});
