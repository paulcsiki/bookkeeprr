import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { eq } from 'drizzle-orm';
import { insertSeries } from '@/server/db/series';
import { getDb } from '@/server/db/client';
import { libraryFiles, volumes } from '@/server/db/schema';
import { POST } from '@/app/api/library-files/[id]/reroute/route';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse, ErrorResponse } from '@/server/openapi/schemas/common';
import {
  LibraryFileRerouteError,
  LibraryFileRerouteResponse,
} from '@/server/openapi/schemas/library';
import { sessionCookie } from '../helpers/sessions';

let h: SeedHandle;
let tempRoot: string;
let originalMediaRoot: string | undefined;
let admin: string;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  admin = await sessionCookie('admin');
  tempRoot = await mkdtemp(join(tmpdir(), 'm14-reroute-api-'));
  originalMediaRoot = process.env.BOOKKEEPRR_MEDIA_ROOT;
  process.env.BOOKKEEPRR_MEDIA_ROOT = tempRoot;
});
afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
  if (originalMediaRoot === undefined) delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  else process.env.BOOKKEEPRR_MEDIA_ROOT = originalMediaRoot;
  h.cleanup();
});

describe('POST /api/library-files/[id]/reroute', () => {
  it('moves files on disk, so members get 403 and signed-out callers 401', async () => {
    const member = await sessionCookie('user', 'member');
    const call = (cookie?: string) =>
      POST(
        new Request('http://localhost/api/library-files/1/reroute', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
          body: JSON.stringify({ seriesId: 1, volumeNumber: 1 }),
        }),
        { params: Promise.resolve({ id: '1' }) },
      );
    const forbidden = await call(member);
    expect(forbidden.status).toBe(403);
    expect(((await forbidden.clone().json()) as { code: string }).code).toBe('forbidden');
    await expectShape(MessageResponse, forbidden, 'POST /api/library-files/{id}/reroute');
    const anon = await call();
    expect(anon.status).toBe(401);
    await expectShape(MessageResponse, anon, 'POST /api/library-files/{id}/reroute');
  });

  it('reroutes a file to a new series + volume', async () => {
    const sidA = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'A',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'A'),
      qualityProfileId: h.qpId,
    });
    const sidB = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'B',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'B'),
      qualityProfileId: h.qpId,
    });
    await mkdir(join(tempRoot, 'comics', 'A'), { recursive: true });
    const srcPath = join(tempRoot, 'comics', 'A', 'A - v01.cbz');
    await writeFile(srcPath, Buffer.from('x'.repeat(50)));
    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sidA, number: 1 })
      .returning({ id: volumes.id });
    const [lf] = await getDb()
      .insert(libraryFiles)
      .values({
        seriesId: sidA,
        volumeId: vol!.id,
        chapterId: null,
        path: srcPath,
        sizeBytes: 50,
        hashSha1: null,
        sourceReleaseId: null,
      })
      .returning({ id: libraryFiles.id });

    const res = await POST(
      new Request(`http://localhost/api/library-files/${lf!.id}/reroute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: admin },
        body: JSON.stringify({ seriesId: sidB, volumeNumber: 3 }),
      }),
      { params: Promise.resolve({ id: String(lf!.id) }) },
    );
    expect(res.status).toBe(200);
    await expectShape(LibraryFileRerouteResponse, res, 'POST /api/library-files/{id}/reroute');
    const body = (await res.json()) as { oldPath: string; newPath: string };
    expect(body.oldPath).toBe(srcPath);
    expect(body.newPath).toContain('B');
    expect(body.newPath).toContain('v03');
  });

  it('returns 400 on missing volumeNumber and chapterNumber', async () => {
    const res = await POST(
      new Request('http://localhost/api/library-files/1/reroute', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: admin },
        body: JSON.stringify({ seriesId: 1 }),
      }),
      { params: Promise.resolve({ id: '1' }) },
    );
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'POST /api/library-files/{id}/reroute');
  });

  it('returns 404 on unknown library file id', async () => {
    const sidB = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'B',
      status: 'releasing',
      rootPath: join(tempRoot, 'comics', 'B'),
      qualityProfileId: h.qpId,
    });
    const res = await POST(
      new Request('http://localhost/api/library-files/999/reroute', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: admin },
        body: JSON.stringify({ seriesId: sidB, volumeNumber: 1 }),
      }),
      { params: Promise.resolve({ id: '999' }) },
    );
    expect(res.status).toBe(404);
    await expectShape(ErrorResponse, res, 'POST /api/library-files/{id}/reroute');
    expect(((await res.clone().json()) as { code: string }).code).toBe('file-not-found');
  });

  it('returns 404 series-not-found for an unknown target series', async () => {
    const { fileId } = await seedFile('manga', 'Orphan');
    const res = await POST(
      new Request(`http://localhost/api/library-files/${fileId}/reroute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: admin },
        body: JSON.stringify({ seriesId: 987654, volumeNumber: 1 }),
      }),
      { params: Promise.resolve({ id: String(fileId) }) },
    );
    expect(res.status).toBe(404);
    expect(((await res.clone().json()) as { code: string }).code).toBe('series-not-found');
  });

  async function seedFile(
    srcType: 'manga' | 'ebook' | 'audiobook' | 'comic',
    name: string,
  ): Promise<{ fileId: number; sid: number; srcPath: string }> {
    const sid = await insertSeries({
      contentType: srcType,
      titleEnglish: name,
      status: 'releasing',
      rootPath: join(tempRoot, name),
      qualityProfileId: h.qpId,
    });
    await mkdir(join(tempRoot, name), { recursive: true });
    const srcPath = join(tempRoot, name, `${name} - v01.cbz`);
    await writeFile(srcPath, Buffer.from('x'.repeat(10)));
    const [vol] = await getDb()
      .insert(volumes)
      .values({ seriesId: sid, number: 1 })
      .returning({ id: volumes.id });
    const [lf] = await getDb()
      .insert(libraryFiles)
      .values({
        seriesId: sid,
        volumeId: vol!.id,
        chapterId: null,
        path: srcPath,
        sizeBytes: 10,
        hashSha1: null,
        sourceReleaseId: null,
      })
      .returning({ id: libraryFiles.id });
    return { fileId: lf!.id, sid, srcPath };
  }

  const post = (fileId: number, body: unknown) =>
    POST(
      new Request(`http://localhost/api/library-files/${fileId}/reroute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: admin },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: String(fileId) }) },
    );

  it('answers 409 same-destination when the file is already at the rendered path', async () => {
    const { fileId, sid } = await seedFile('manga', 'Same');
    // The first move lands the file on its canonical path; asking again is a no-op.
    const first = await post(fileId, { seriesId: sid, volumeNumber: 1 });
    expect([200, 409]).toContain(first.status);
    const res = await post(fileId, { seriesId: sid, volumeNumber: 1 });
    expect(res.status).toBe(409);
    await expectShape(LibraryFileRerouteError, res, 'POST /api/library-files/{id}/reroute');
    expect(((await res.clone().json()) as { code: string }).code).toBe('same-destination');
  });

  it('answers 409 destination-exists when a different file is at the rendered path', async () => {
    const a = await seedFile('manga', 'Dest');
    const moved = await post(a.fileId, { seriesId: a.sid, volumeNumber: 2 });
    expect(moved.status).toBe(200);
    const { newPath } = (await moved.json()) as { newPath: string };
    // The spot now holds an untracked file (the first one's row is gone).
    await getDb().delete(libraryFiles).where(eq(libraryFiles.id, a.fileId));
    const b = await seedFile('manga', 'Other');
    await writeFile(newPath, Buffer.from('other'));
    const res = await post(b.fileId, { seriesId: a.sid, volumeNumber: 2 });
    expect(res.status).toBe(409);
    await expectShape(LibraryFileRerouteError, res, 'POST /api/library-files/{id}/reroute');
    expect(((await res.clone().json()) as { code: string }).code).toBe('destination-exists');
  });

  it('keeps a second file of the same target unit apart instead of refusing', async () => {
    const a = await seedFile('manga', 'Pair');
    const first = await post(a.fileId, { seriesId: a.sid, volumeNumber: 2 });
    expect(first.status).toBe(200);
    const b = await seedFile('manga', 'PairOther');
    const res = await post(b.fileId, { seriesId: a.sid, volumeNumber: 2 });
    expect(res.status).toBe(200);
    const { newPath } = (await res.json()) as { newPath: string };
    expect(newPath).toMatch(/\(1\)\.cbz$/);
  });

  it('answers 404 source-missing when the file is gone from disk', async () => {
    const a = await seedFile('manga', 'Vanish');
    const { rm } = await import('node:fs/promises');
    const [row] = await getDb().select().from(libraryFiles).where(eq(libraryFiles.id, a.fileId));
    await rm(row!.path);
    const res = await post(a.fileId, { seriesId: a.sid, volumeNumber: 3 });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe('source-missing');
  });

  it.each(['ebook', 'audiobook'] as const)(
    'answers 400 unit-not-allowed for a chapter target in a %s series',
    async (type) => {
      const src = await seedFile('manga', 'Src');
      const target = await seedFile(type, `Target-${type}`);
      const res = await post(src.fileId, { seriesId: target.sid, chapterNumber: '3' });
      expect(res.status).toBe(400);
      await expectShape(LibraryFileRerouteError, res, 'POST /api/library-files/{id}/reroute');
      expect(((await res.clone().json()) as { code: string }).code).toBe('unit-not-allowed');
      // Volume targets stay allowed.
      const ok = await post(src.fileId, { seriesId: target.sid, volumeNumber: 5 });
      expect(ok.status).toBe(200);
    },
  );

  it('still allows a chapter target for comics', async () => {
    const src = await seedFile('manga', 'SrcC');
    const target = await seedFile('comic', 'Issues');
    const res = await post(src.fileId, { seriesId: target.sid, chapterNumber: '14' });
    expect(res.status).toBe(200);
  });
});
