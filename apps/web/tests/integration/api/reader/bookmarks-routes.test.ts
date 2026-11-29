import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { ReaderBookmarkListSchema, ReaderBookmarkSchema } from '@bookkeeprr/types';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { GET, POST } from '@/app/api/reader/bookmarks/[readableKey]/route';
import { DELETE } from '@/app/api/reader/bookmarks/[readableKey]/[id]/route';

let h: SeedHandle;
let cookieA: string;
let cookieB: string;

const KEY = 'page:file:7';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const a = await insertUser({
    username: 'alice',
    passwordHash: 'x',
    role: 'admin',
    mustChangePassword: false,
  });
  const b = await insertUser({
    username: 'bob',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  const sA = await createSession({ userId: a.id, userAgent: null, ipAddress: null });
  const sB = await createSession({ userId: b.id, userAgent: null, ipAddress: null });
  cookieA = `bookkeeprr_session=${sA.token}`;
  cookieB = `bookkeeprr_session=${sB.token}`;
});

afterEach(() => {
  h.cleanup();
});

function req(url: string, method: string, cookie: string | null, body?: unknown): NextRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie !== null) headers.cookie = cookie;
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const base = (key: string) => `http://localhost/api/reader/bookmarks/${encodeURIComponent(key)}`;
const keyCtx = (readableKey: string) => ({ params: Promise.resolve({ readableKey }) });
const idCtx = (readableKey: string, id: number | string) => ({
  params: Promise.resolve({ readableKey, id: String(id) }),
});

async function create(cookie: string, body: Record<string, unknown>, key = KEY) {
  return POST(req(base(key), 'POST', cookie, body), keyCtx(key));
}

describe('reader bookmark routes', () => {
  it('creates a bookmark that survives a fresh list (persisted server-side)', async () => {
    const res = await create(cookieA, {
      position: 0.5,
      locator: { page: 4 },
      label: 'Page 5',
      excerpt: 'Ch. 2',
      deviceName: 'Firefox on Linux',
    });
    expect(res.status).toBe(201);
    const created = ReaderBookmarkSchema.parse(await res.json());
    expect(created).toMatchObject({
      readableKey: KEY,
      position: 0.5,
      locator: { page: 4 },
      label: 'Page 5',
      excerpt: 'Ch. 2',
      note: null,
      deviceName: 'Firefox on Linux',
    });

    const list = await GET(req(base(KEY), 'GET', cookieA), keyCtx(KEY));
    expect(list.status).toBe(200);
    const body = ReaderBookmarkListSchema.parse(await list.json());
    expect(body.bookmarks.map((b) => b.id)).toEqual([created.id]);
  });

  it('lists in reading order and only for the requested readable', async () => {
    await create(cookieA, { position: 0.8, label: 'Page 9' });
    await create(cookieA, { position: 0.2, label: 'Page 3' });
    await create(cookieA, { position: 0.1, label: 'Other book' }, 'page:file:8');
    const res = await GET(req(base(KEY), 'GET', cookieA), keyCtx(KEY));
    const body = ReaderBookmarkListSchema.parse(await res.json());
    expect(body.bookmarks.map((b) => b.label)).toEqual(['Page 3', 'Page 9']);
  });

  it('keeps bookmarks private per user', async () => {
    const created = ReaderBookmarkSchema.parse(
      await (await create(cookieA, { position: 0.3, label: 'Page 4' })).json(),
    );
    const listB = ReaderBookmarkListSchema.parse(
      await (await GET(req(base(KEY), 'GET', cookieB), keyCtx(KEY))).json(),
    );
    expect(listB.bookmarks).toEqual([]);

    const delB = await DELETE(
      req(`${base(KEY)}/${created.id}`, 'DELETE', cookieB),
      idCtx(KEY, created.id),
    );
    expect(delB.status).toBe(404);
  });

  it('deletes a bookmark', async () => {
    const created = ReaderBookmarkSchema.parse(
      await (await create(cookieA, { position: 0.3, label: 'Page 4' })).json(),
    );
    const del = await DELETE(
      req(`${base(KEY)}/${created.id}`, 'DELETE', cookieA),
      idCtx(KEY, created.id),
    );
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ ok: true });
    const list = ReaderBookmarkListSchema.parse(
      await (await GET(req(base(KEY), 'GET', cookieA), keyCtx(KEY))).json(),
    );
    expect(list.bookmarks).toEqual([]);
  });

  it('truncates an over-long label and excerpt with an ellipsis instead of rejecting', async () => {
    const res = await create(cookieA, {
      position: 0.4,
      label: `Chapter 7: ${'A very long chapter title '.repeat(20)}`,
      excerpt: 'e'.repeat(800),
    });
    expect(res.status).toBe(201);
    const body = ReaderBookmarkSchema.parse(await res.json());
    expect(body.label).toHaveLength(200);
    expect(body.label.startsWith('Chapter 7: A very long')).toBe(true);
    expect(body.label.endsWith('…')).toBe(true);
    expect(body.excerpt).toHaveLength(500);
  });

  it('rejects unauthenticated, malformed keys, bad bodies and bad ids', async () => {
    expect((await GET(req(base(KEY), 'GET', null), keyCtx(KEY))).status).toBe(401);
    expect((await GET(req(base('nope'), 'GET', cookieA), keyCtx('nope'))).status).toBe(400);
    expect((await create(cookieA, { position: 2, label: 'x' })).status).toBe(400);
    expect((await create(cookieA, { position: 0.2, label: '' })).status).toBe(400);
    expect((await create(cookieA, { position: 0.2, label: 'x', extra: 1 })).status).toBe(400);
    expect(
      (await DELETE(req(`${base(KEY)}/abc`, 'DELETE', cookieA), idCtx(KEY, 'abc'))).status,
    ).toBe(400);
  });
});
