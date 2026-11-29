import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getUser, insertUser } from '@/server/db/users';
import { issueMobileToken } from '@/server/mobile/tokens';
import { GET, POST } from '@/app/api/updates/changelog-seen/route';

let h: SeedHandle;
let userId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  userId = (
    await insertUser({
      username: 'jo@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    })
  ).id;
});
afterEach(() => h.cleanup());

describe('/api/updates/changelog-seen with a Bearer token', () => {
  it('reads and records the last seen version for a mobile caller', async () => {
    const { token } = await issueMobileToken(userId);
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const post = await POST(
      new Request('http://localhost/api/updates/changelog-seen', {
        method: 'POST',
        headers,
        body: JSON.stringify({ version: '1.2.3' }),
      }),
    );
    expect(post.status).toBe(200);
    expect((await getUser(userId))!.lastSeenChangelogVersion).toBe('1.2.3');
    const get = await GET(new Request('http://localhost/api/updates/changelog-seen', { headers }));
    expect(await get.json()).toEqual({ version: '1.2.3' });
  });

  it('is 401 without credentials', async () => {
    const res = await GET(new Request('http://localhost/api/updates/changelog-seen'));
    expect(res.status).toBe(401);
  });
});
