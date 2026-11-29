import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import type { z } from 'zod';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { GET } from '@/app/api/library/search/route';
import { createGroup } from '@/server/db/library-groups';
import { insertSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertLibraryFile } from '@/server/db/library-files';
import { addMember, createBookSeries } from '@/server/db/book-series';
import { upsertProgress } from '@/server/db/reading-progress';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { issueMobileToken } from '@/server/mobile/tokens';
import { expectShape } from '../../helpers/assert-spec';
import { ErrorResponse } from '@/server/openapi/schemas/common';
import { LibrarySearchResponse } from '@/server/openapi/schemas/library';

let h: SeedHandle;
let userId: number;
let cookie: string;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  const user = await insertUser({
    username: 'reader',
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  userId = user.id;
  const s = await createSession({ userId, userAgent: null, ipAddress: null });
  cookie = `bookkeeprr_session=${s.token}`;
});
afterEach(() => h.cleanup());

function req(qs: string, headers: Record<string, string> = { cookie }): NextRequest {
  return new NextRequest(`http://localhost/api/library/search?${qs}`, { headers });
}

type SearchBody = z.infer<typeof LibrarySearchResponse>;

async function search(q: string): Promise<SearchBody> {
  const res = await GET(req(`q=${encodeURIComponent(q)}`));
  expect(res.status).toBe(200);
  return expectShape(LibrarySearchResponse, res, 'GET /api/library/search');
}

async function mkSeries(
  title: string,
  extra: Partial<Parameters<typeof insertSeries>[0]> = {},
): Promise<number> {
  return insertSeries({
    contentType: 'manga',
    anilistId: null,
    titleEnglish: title,
    status: 'releasing',
    rootPath: `/media/manga/${title}`,
    qualityProfileId: h.qpId,
    ...extra,
  });
}

describe('GET /api/library/search', () => {
  it('matches the primary title case-insensitively and ranks prefix matches first', async () => {
    await mkSeries('The Solo Camper');
    await mkSeries('Solo Leveling');
    await mkSeries('Chainsaw Man');
    const body = await search('SOLO');
    expect(body.query).toBe('SOLO');
    expect(body.series.map((s) => s.title)).toEqual(['Solo Leveling', 'The Solo Camper']);
    expect(body.series[0]!.matchedField).toBe('title');
  });

  it('matches alternate titles and reports which one', async () => {
    await mkSeries('Solo Leveling', { titleRomaji: 'Na Honjaman Level Up', author: 'Chugong' });
    const body = await search('honjaman');
    expect(body.series).toHaveLength(1);
    expect(body.series[0]!.matchedField).toBe('altTitle');
    expect(body.series[0]!.matchedText).toBe('Na Honjaman Level Up');
    expect(body.series[0]!.title).toBe('Solo Leveling');
  });

  it('matches authors on series and on collection members', async () => {
    const sid = await mkSeries('Sabriel', { contentType: 'audiobook', author: 'Garth Nix' });
    const bs = await createBookSeries({
      name: 'The Old Kingdom',
      contentType: 'audiobook',
      source: 'manual',
      totalBooks: 6,
    });
    await addMember(bs.id, sid, { position: 1, linkSource: 'manual' });
    const body = await search('garth');
    expect(body.series[0]).toMatchObject({
      id: sid,
      matchedField: 'author',
      matchedText: 'Garth Nix',
      contentType: 'audiobook',
    });
    expect(body.collections).toHaveLength(1);
    expect(body.collections[0]).toMatchObject({
      id: bs.id,
      name: 'The Old Kingdom',
      matchedField: 'author',
      author: 'Garth Nix',
      memberCount: 1,
      totalBooks: 6,
    });
  });

  it('matches collections by name', async () => {
    await createBookSeries({ name: 'Dune Chronicles', contentType: 'ebook', source: 'manual' });
    const body = await search('dune');
    expect(body.collections[0]).toMatchObject({ name: 'Dune Chronicles', matchedField: 'title' });
  });

  it('matches groups with display path and recursive counts', async () => {
    const parent = await createGroup('Garth Nix', null);
    const child = await createGroup('Old Kingdom', parent.id);
    await mkSeries('Abhorsen', { groupId: child.id });
    const body = await search('kingdom');
    expect(body.groups).toEqual([
      {
        id: child.id,
        name: 'Old Kingdom',
        path: 'Garth Nix / Old Kingdom',
        seriesCount: 1,
        subgroupCount: 0,
      },
    ]);
    const byParent = await search('garth');
    expect(byParent.groups[0]).toMatchObject({ id: parent.id, seriesCount: 1, subgroupCount: 1 });
  });

  it('reports owned/total, group name, cover, and progress for an in-progress series', async () => {
    const g = await createGroup('Shonen', null);
    const sid = await mkSeries('Chainsaw Man', {
      totalVolumes: 3,
      groupId: g.id,
      coverUrl: 'https://uploads.mangadex.org/covers/x.jpg',
    });
    const v1 = await insertVolume({ seriesId: sid, number: 1, title: null });
    await insertVolume({ seriesId: sid, number: 2, title: null });
    const fileId = await insertLibraryFile({
      seriesId: sid,
      volumeId: v1,
      path: '/media/manga/Chainsaw Man/v01.cbz',
      sizeBytes: 10,
    });
    await upsertProgress({
      userId,
      readableKey: `page:file:${fileId}`,
      seriesId: sid,
      volumeId: v1,
      libraryFileId: fileId,
      contentType: 'manga',
      position: 0.42,
    });
    const body = await search('chainsaw');
    expect(body.series[0]).toMatchObject({
      owned: 1,
      total: 3,
      groupId: g.id,
      groupName: 'Shonen',
      progressPercent: 42,
      resume: { readableKey: `page:file:${fileId}`, position: 0.42 },
    });
    expect(body.series[0]!.coverUrl).toMatch(/^\/api\/img\?u=/);
  });

  it('has no resume for finished or unread series', async () => {
    const sid = await mkSeries('Vinland Saga');
    const v1 = await insertVolume({ seriesId: sid, number: 1, title: null });
    const fileId = await insertLibraryFile({
      seriesId: sid,
      volumeId: v1,
      path: '/media/manga/Vinland Saga/v01.cbz',
      sizeBytes: 10,
    });
    await upsertProgress({
      userId,
      readableKey: `page:file:${fileId}`,
      seriesId: sid,
      contentType: 'manga',
      position: 1,
    });
    await mkSeries('Vinland Other');
    const body = await search('vinland');
    for (const s of body.series) {
      expect(s.resume).toBeNull();
      expect(s.progressPercent).toBeNull();
    }
    expect(body.series[0]!.groupName).toBeNull();
  });

  it('treats LIKE wildcards in the query literally', async () => {
    await mkSeries('100% Perfect Girl');
    await mkSeries('1000 Years');
    const body = await search('100%');
    expect(body.series.map((s) => s.title)).toEqual(['100% Perfect Girl']);
    const underscore = await search('_');
    expect(underscore.series).toEqual([]);
  });

  it('caps each section at limit', async () => {
    for (let i = 0; i < 5; i += 1) await mkSeries(`Saga ${i}`);
    const res = await GET(req('q=saga&limit=2'));
    const body = await expectShape(LibrarySearchResponse, res, 'GET /api/library/search');
    expect(body.series).toHaveLength(2);
  });

  it('accepts a mobile Bearer token', async () => {
    await mkSeries('Saga');
    const { token } = await issueMobileToken(userId);
    const res = await GET(req('q=saga', { authorization: `Bearer ${token}` }));
    expect(res.status).toBe(200);
    const body = await expectShape(LibrarySearchResponse, res, 'GET /api/library/search');
    expect(body.series).toHaveLength(1);
  });

  it('401 without credentials', async () => {
    const res = await GET(req('q=saga', {}));
    expect(res.status).toBe(401);
    await expectShape(ErrorResponse, res, 'GET /api/library/search 401');
  });

  it('400 on an empty or missing query', async () => {
    for (const qs of ['q=', 'q=%20%20', '', 'q=a&limit=0']) {
      const res = await GET(req(qs));
      expect(res.status).toBe(400);
      await expectShape(ErrorResponse, res, 'GET /api/library/search 400');
    }
  });
});
