import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { generateApiKey } from '@/server/db/api-keys';
import { proxy } from '@/proxy';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb();
  await insertUser({
    username: 'alice',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
});
afterEach(() => h.cleanup());

const call = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));

describe('proxy - scoped reader tokens', () => {
  it('lets EPUB resource and ebook download requests carrying ?token= reach the route', async () => {
    const epub = await call('/api/reader/epub/12/resource?path=a.css&token=abc');
    expect(epub.headers.get('x-middleware-next')).toBe('1');
    const dl = await call('/api/reader/ebook/12/download?token=abc');
    expect(dl.headers.get('x-middleware-next')).toBe('1');
  });

  it('still answers 401 without a token, with an empty token, and on other reader routes', async () => {
    expect((await call('/api/reader/epub/12/resource?path=a.css')).status).toBe(401);
    expect((await call('/api/reader/ebook/12/download?token=')).status).toBe(401);
    expect((await call('/api/reader/comics/12/page/1?token=abc')).status).toBe(401);
    expect((await call('/api/reader/epub/12/resource/x?token=abc')).status).toBe(401);
    expect((await call('/api/reader/epub/abc/resource?token=abc')).status).toBe(401);
  });

  it('still enforces the temporary-password gate for a Bearer credential sent with a token', async () => {
    const temp = await insertUser({
      username: 'bob',
      passwordHash: 'x',
      role: 'user',
      mustChangePassword: true,
    });
    const key = await generateApiKey(temp.id, 'k');
    const res = await proxy(
      new NextRequest('http://localhost:3000/api/reader/ebook/12/download?token=abc', {
        headers: { authorization: `Bearer ${key.plaintext}` },
      }),
    );
    expect(res.status).toBe(403);
  });
});
