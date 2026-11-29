/**
 * `clientUpdatedAt` on PUT /api/reader/progress/{readableKey}: a write made
 * earlier (a phone's offline queue replayed later) must not overwrite newer
 * progress another device saved in between.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { getProgress } from '@/server/db/reading-progress';
import { seedReaderFixtures, type ReaderFixtures } from './fixtures-helper';
import { PUT } from '@/app/api/reader/progress/[readableKey]/route';

let h: SeedHandle;
let fx: ReaderFixtures;
let cookie: string;
let userId: number;
let originalMediaRoot: string | undefined;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  originalMediaRoot = process.env.BOOKKEEPRR_MEDIA_ROOT;
  fx = await seedReaderFixtures(h);
  const user = await insertUser({
    username: 'alice',
    passwordHash: 'x',
    role: 'admin',
    mustChangePassword: false,
  });
  userId = user.id;
  const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
  cookie = `bookkeeprr_session=${s.token}`;
});

afterEach(() => {
  if (originalMediaRoot === undefined) delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  else process.env.BOOKKEEPRR_MEDIA_ROOT = originalMediaRoot;
  h.cleanup();
});

async function put(position: number, extra: Record<string, unknown> = {}) {
  const key = `page:file:${fx.cbzFileId}`;
  const res = await PUT(
    new NextRequest(`http://localhost/api/reader/progress/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        position,
        locator: { page: Math.round(position * 10) },
        seriesId: fx.comicsSeriesId,
        libraryFileId: fx.cbzFileId,
        contentType: 'manga',
        ...extra,
      }),
    }),
    { params: Promise.resolve({ readableKey: key }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, key };
}

describe('progress PUT clientUpdatedAt', () => {
  it('ignores a write older than the stored row and says so', async () => {
    const { key } = await put(0.8); // another device, now
    const old = Date.now() - 60_000;
    const res = await put(0.2, { clientUpdatedAt: old });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ position: 0.8, stale: true });
    expect((await getProgress(userId, key))?.position).toBe(0.8);
  });

  it('applies a write newer than the stored row (ISO string accepted)', async () => {
    const { key } = await put(0.2, { clientUpdatedAt: Date.now() - 60_000 });
    const res = await put(0.5, { clientUpdatedAt: new Date().toISOString() });
    expect(res.body).toMatchObject({ position: 0.5 });
    expect(res.body.stale).toBeUndefined();
    expect((await getProgress(userId, key))?.position).toBe(0.5);
  });

  it('clamps a future timestamp to now, so it cannot block later writes', async () => {
    const { key } = await put(0.3, { clientUpdatedAt: Date.now() + 86_400_000 });
    const res = await put(0.4); // no timestamp: the web reader
    expect(res.body).toMatchObject({ position: 0.4 });
    expect((await getProgress(userId, key))?.position).toBe(0.4);
  });

  it('a write without a timestamp always applies (web reader)', async () => {
    const { key } = await put(0.9, { clientUpdatedAt: Date.now() });
    const res = await put(0.1);
    expect(res.body).toMatchObject({ position: 0.1 });
    expect((await getProgress(userId, key))?.position).toBe(0.1);
  });

  it('stores server time, never the client stamp', async () => {
    const { key } = await put(0.2, { clientUpdatedAt: Date.now() - 3_600_000 });
    const row = await getProgress(userId, key);
    expect(Math.abs(row!.updatedAt.getTime() - Date.now())).toBeLessThan(10_000);
  });

  it('a live write from a phone whose clock is behind still applies (no stamp)', async () => {
    // A replay landed first, then live reading on a phone an hour behind: live
    // writes carry no stamp, so its clock never matters.
    const { key } = await put(0.3, { clientUpdatedAt: Date.now() });
    const res = await put(0.35);
    expect(res.body).toMatchObject({ position: 0.35 });
    expect((await getProgress(userId, key))?.position).toBe(0.35);
  });

  it('a replay made before the latest save is ignored even if sent after it', async () => {
    const madeAt = Date.now() - 1_000; // queued offline a moment ago
    const { key } = await put(0.6); // live save from another device, now
    const res = await put(0.4, { clientUpdatedAt: madeAt });
    expect(res.body).toMatchObject({ position: 0.6, stale: true });
    expect((await getProgress(userId, key))?.position).toBe(0.6);
  });

  it('rejects a malformed timestamp', async () => {
    expect((await put(0.1, { clientUpdatedAt: 'yesterday' })).status).toBe(400);
  });
});
