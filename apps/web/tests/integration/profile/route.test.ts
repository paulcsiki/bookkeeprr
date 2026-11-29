import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { GET } from '@/app/api/profile/[userId]/route';

let h: SeedHandle;
let me: number;
let other: number;
let token: string;

beforeEach(async () => {
  h = await seedDb();
  me = (
    await insertUser({
      username: 'me@example.com',
      passwordHash: 'x',
      role: 'user',
      mustChangePassword: false,
    })
  ).id;
  other = (
    await insertUser({
      username: 'other@example.com',
      passwordHash: 'x',
      role: 'admin',
      mustChangePassword: false,
    })
  ).id;
  token = (await createSession({ userId: me, userAgent: null, ipAddress: null })).token;
});
afterEach(() => h.cleanup());

function get(id: number | string, withCookie = true): Promise<Response> {
  const req = new NextRequest(`http://localhost/api/profile/${id}`, {
    headers: withCookie ? { cookie: `bookkeeprr_session=${token}` } : {},
  });
  return GET(req, { params: Promise.resolve({ userId: String(id) }) });
}

describe('GET /api/profile/[userId]', () => {
  it('returns your own profile', async () => {
    const r = await get(me);
    expect(r.status).toBe(200);
    const body = (await r.json()) as {
      member: { id: number };
      isYou: boolean;
      members: unknown[];
    };
    expect(body.member.id).toBe(me);
    expect(body.isYou).toBe(true);
    expect(body.members).toEqual([]);
  });

  it("answers 404 for another member's profile, the same as an unknown id", async () => {
    const r = await get(other);
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('other@example.com');
    expect((await get(999999)).status).toBe(404);
  });

  it('401 when signed out, 400 for a malformed id', async () => {
    expect((await get(me, false)).status).toBe(401);
    expect((await get('abc')).status).toBe(400);
  });
});
