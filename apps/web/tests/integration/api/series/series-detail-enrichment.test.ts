import { afterEach, beforeEach, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { insertChapter } from '@/server/db/chapters';
import { insertVolume } from '@/server/db/volumes';
import { insertLibraryFile } from '@/server/db/library-files';
import { insertRelease } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { setChapterRead } from '@/server/db/chapter-read';
import { GET as detailGet } from '@/app/api/series/[id]/route';
import { GET as chaptersGet } from '@/app/api/series/[id]/chapters/route';
import { expectShape } from '../../../helpers/assert-spec';
import { SeriesChaptersResponse, SeriesDetailResponse } from '@/server/openapi/schemas/series';
import { ErrorResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;
let userId: number;
let cookie: string;

beforeEach(async () => {
  h = await seedDb();
  const user = await insertUser({
    username: 'reader',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  userId = user.id;
  const s = await createSession({ userId, userAgent: null, ipAddress: null });
  cookie = `bookkeeprr_session=${s.token}`;
});

afterEach(() => h.cleanup());

const ctx = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });

function req(path: string, withCookie = true): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    headers: withCookie ? { cookie } : {},
  });
}

it('GET /api/series/{id} reports files, currentDir, suwayomiConfigured and volume states', async () => {
  // v1 (seed) gets a file; v2 is being downloaded; v3 is not out yet; v4 is missing.
  await insertLibraryFile({
    seriesId: h.seriesId,
    volumeId: h.volumeId,
    path: '/media/comics/Test Series/Test Series v01.cbz',
    sizeBytes: 1000,
  });
  await insertVolume({ seriesId: h.seriesId, number: 2 });
  await insertVolume({
    seriesId: h.seriesId,
    number: 3,
    releaseDate: new Date(Date.now() + 30 * 86_400_000),
  });
  await insertVolume({ seriesId: h.seriesId, number: 4 });
  const releaseId = await insertRelease({
    seriesId: h.seriesId,
    indexerId: h.indexerId,
    indexerGuid: 'g-2',
    title: 'Test Series v02',
    link: 'magnet:?xt=urn:btih:abc',
    targetKind: 'volume',
    targetLow: 2,
    targetHigh: 2,
    groupName: null,
    language: 'en',
    sizeBytes: 100,
    seeders: 1,
    leechers: 0,
    publishedAt: new Date(),
    score: 90,
  });
  await insertDownload({ releaseId, clientRef: 'hash', status: 'downloading' });

  const res = await detailGet(req(`/api/series/${h.seriesId}`), ctx(h.seriesId));
  expect(res.status).toBe(200);
  await expectShape(SeriesDetailResponse, res, 'GET /api/series/{id}');
  const body = await res.json();
  expect(body.files).toEqual({ count: 1, sizeBytes: 1000, format: 'CBZ' });
  expect(typeof body.currentDir).toBe('string');
  expect(body.suwayomiConfigured).toBe(false);
  const byNumber = Object.fromEntries(
    (body.volumesList as { number: number; status: string }[]).map((v) => [v.number, v.status]),
  );
  expect(byNumber).toEqual({ 1: 'imported', 2: 'downloading', 3: 'unaired', 4: 'wanted' });
});

it('GET /api/series/{id} lists every volume file in libraryFiles, not chapter files', async () => {
  const a = await insertLibraryFile({
    seriesId: h.seriesId,
    volumeId: h.volumeId,
    path: '/media/comics/Test Series/Test Series v01.epub',
    sizeBytes: 10,
  });
  const b = await insertLibraryFile({
    seriesId: h.seriesId,
    volumeId: h.volumeId,
    path: '/media/comics/Test Series/Test Series v01.pdf',
    sizeBytes: 20,
  });
  await insertLibraryFile({
    seriesId: h.seriesId,
    volumeId: h.volumeId,
    chapterId: h.chapterId,
    path: '/media/comics/Test Series/Ch 1.cbz',
    sizeBytes: 5,
  });
  const res = await detailGet(req(`/api/series/${h.seriesId}`), ctx(h.seriesId));
  await expectShape(SeriesDetailResponse, res, 'GET /api/series/{id}');
  const body = await res.json();
  const v1 = body.volumesList.find((v: { id: number }) => v.id === h.volumeId);
  expect(v1.libraryFileId).toBe(a);
  expect(v1.libraryFiles).toEqual([
    { id: a, format: 'EPUB', sizeBytes: 10 },
    { id: b, format: 'PDF', sizeBytes: 20 },
  ]);
});

it('GET /api/series/{id} reports 100% for a completed download awaiting import', async () => {
  await insertVolume({ seriesId: h.seriesId, number: 2 });
  const releaseId = await insertRelease({
    seriesId: h.seriesId,
    indexerId: h.indexerId,
    indexerGuid: 'g-done',
    title: 'Test Series v02',
    link: 'magnet:?xt=urn:btih:done',
    targetKind: 'volume',
    targetLow: 2,
    targetHigh: 2,
    groupName: null,
    language: 'en',
    // The release lists more bytes than were selected in the client.
    sizeBytes: 1000,
    seeders: 1,
    leechers: 0,
    publishedAt: new Date(),
    score: 90,
  });
  await insertDownload({ releaseId, clientRef: 'done-hash', status: 'completed' });

  const res = await detailGet(req(`/api/series/${h.seriesId}`), ctx(h.seriesId));
  expect(res.status).toBe(200);
  await expectShape(SeriesDetailResponse, res, 'GET /api/series/{id}');
  const body = await res.json();
  const v2 = (
    body.volumesList as { number: number; status: string; downloadPct: number | null }[]
  ).find((v) => v.number === 2);
  expect(v2).toMatchObject({ status: 'downloading', downloadPct: 100 });
});

it('GET /api/series/{id}/chapters returns per-user chapter state', async () => {
  const ch2 = await insertChapter({ seriesId: h.seriesId, numberText: '2', numberSort: 2 });
  const fileId = await insertLibraryFile({
    seriesId: h.seriesId,
    chapterId: ch2,
    path: '/media/comics/Test Series/Ch 2.cbz',
    sizeBytes: 10,
  });
  await setChapterRead(userId, ch2, true);

  const res = await chaptersGet(req(`/api/series/${h.seriesId}/chapters`), ctx(h.seriesId));
  expect(res.status).toBe(200);
  await expectShape(SeriesChaptersResponse, res, 'GET /api/series/{id}/chapters');
  const { chapters } = await res.json();
  expect(chapters).toHaveLength(2);
  expect(chapters[0]).toMatchObject({ number: '1', present: false, read: false, fileId: null });
  expect(chapters[0].libraryFiles).toEqual([]);
  expect(chapters[1].libraryFiles).toEqual([{ id: fileId, format: 'CBZ', sizeBytes: 10 }]);
  expect(chapters[1]).toMatchObject({
    number: '2',
    present: true,
    read: true,
    loose: true,
    fileId,
  });
});

it('GET /api/series/{id}/chapters: a chapter outside a bundled volume file is missing', async () => {
  // Chapter 1 (seed) is bundled into the volume 1 file; chapter 2 was mapped to
  // volume 1 after the bundle was made.
  const { getDb } = await import('@/server/db/client');
  const { chapters: chaptersTable, libraryFiles } = await import('@/server/db/schema');
  const { eq } = await import('drizzle-orm');
  await getDb()
    .update(chaptersTable)
    .set({ volumeId: h.volumeId })
    .where(eq(chaptersTable.id, h.chapterId));
  const ch2 = await insertChapter({
    seriesId: h.seriesId,
    volumeId: h.volumeId,
    numberText: '2',
    numberSort: 2,
  });
  const bundleId = await insertLibraryFile({
    seriesId: h.seriesId,
    volumeId: h.volumeId,
    path: '/media/comics/Test Series/Test Series v01.cbz',
    sizeBytes: 1000,
  });
  await getDb()
    .update(libraryFiles)
    .set({ bundledChapterIdsJson: JSON.stringify([h.chapterId]) })
    .where(eq(libraryFiles.id, bundleId));

  const res = await chaptersGet(req(`/api/series/${h.seriesId}/chapters`), ctx(h.seriesId));
  expect(res.status).toBe(200);
  await expectShape(SeriesChaptersResponse, res, 'GET /api/series/{id}/chapters');
  const { chapters } = await res.json();
  const byId = new Map(
    (chapters as { id: number; present: boolean; fileId: number | null }[]).map((c) => [c.id, c]),
  );
  expect(byId.get(h.chapterId)).toMatchObject({ present: true, fileId: bundleId });
  expect(byId.get(ch2)).toMatchObject({ present: false, fileId: null });
});

it('GET /api/series/{id}/chapters is user-gated, validates the id and 404s', async () => {
  const unauth = await chaptersGet(
    req(`/api/series/${h.seriesId}/chapters`, false),
    ctx(h.seriesId),
  );
  expect(unauth.status).toBe(401);
  await expectShape(ErrorResponse, unauth, 'GET /api/series/{id}/chapters');
  const bad = await chaptersGet(req('/api/series/abc/chapters'), ctx('abc'));
  expect(bad.status).toBe(400);
  await expectShape(ErrorResponse, bad, 'GET /api/series/{id}/chapters');
  const missing = await chaptersGet(req('/api/series/99999/chapters'), ctx(99999));
  expect(missing.status).toBe(404);
  await expectShape(ErrorResponse, missing, 'GET /api/series/{id}/chapters');
});
