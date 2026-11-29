import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { adminCookie } from '../../helpers/auth';
import { expectShape } from '../../helpers/assert-spec';
import { insertSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertLibraryFile } from '@/server/db/library-files';
import { createGroup } from '@/server/db/library-groups';
import { PATCH as seriesPatch } from '@/app/api/series/[id]/route';
import { PATCH as groupPatch } from '@/app/api/library/groups/[id]/route';
import { PUT as namingPut } from '@/app/api/settings/naming/route';
import {
  LibraryGroupPatchResponse,
  NamingPutResponse,
  SeriesPatchResponse,
} from '@/server/openapi/schemas/rename-prompt';

let h: SeedHandle;
let media: string;
let cookie: string;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  media = mkdtempSync(join(tmpdir(), 'bk-misplaced-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = media;
  cookie = await adminCookie();
});
afterEach(() => {
  rmSync(media, { recursive: true, force: true });
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  h.cleanup();
});

/** A manga series with one correctly placed volume file. */
async function placedSeries(title: string, groupId: number | null = null): Promise<number> {
  const sid = await insertSeries({
    contentType: 'manga',
    titleEnglish: title,
    status: 'releasing',
    rootPath: join(media, 'comics', title),
    qualityProfileId: h.qpId,
    groupId,
  });
  const volumeId = await insertVolume({ seriesId: sid, number: 1 });
  const dir = join(media, 'comics', title);
  mkdirSync(dir, { recursive: true });
  const p = join(dir, `${title} - v01.cbz`);
  writeFileSync(p, 'x');
  await insertLibraryFile({ seriesId: sid, volumeId, path: p, sizeBytes: 1 });
  return sid;
}

const json = (method: string, body: unknown, url = 'http://l/x'): Request =>
  new Request(url, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('responses report files a rename would move', () => {
  it('series PATCH moving the series to a group reports its misplaced files', async () => {
    const sid = await placedSeries('Moved');
    const g = await createGroup('Shelf', null);
    const res = await seriesPatch(json('PATCH', { groupId: g.id }), {
      params: Promise.resolve({ id: String(sid) }),
    });
    expect(res.status).toBe(200);
    const body = await expectShape(SeriesPatchResponse, res, 'PATCH /api/series/{id}');
    expect(body.misplacedFiles).toBe(1);
  });

  it('series PATCH that does not touch naming leaves the field out', async () => {
    const sid = await placedSeries('Quiet');
    const res = await seriesPatch(json('PATCH', { monitoring: 'none' }), {
      params: Promise.resolve({ id: String(sid) }),
    });
    const body = (await res.json()) as { misplacedFiles?: number };
    expect(body.misplacedFiles).toBeUndefined();
  });

  it('group PATCH reports misplaced files of every series in the group tree', async () => {
    const g = await createGroup('Old', null);
    const sub = await createGroup('Sub', g.id);
    await placedSeries('A', g.id);
    await placedSeries('B', sub.id);
    // Files already sit under Old/..., so they are correctly placed before the rename.
    const res = await groupPatch(json('PATCH', { name: 'New' }), {
      params: Promise.resolve({ id: String(g.id) }),
    });
    expect(res.status).toBe(200);
    const body = await expectShape(
      LibraryGroupPatchResponse,
      res,
      'PATCH /api/library/groups/{id}',
    );
    expect(body.misplacedFiles).toBe(2);
  });

  it('naming PUT reports misplaced files of that content type', async () => {
    await placedSeries('Named');
    const res = await namingPut(
      json(
        'PUT',
        { templates: { volume: '{series_title} vol {volume:00}.{ext}' } },
        'http://l/api/settings/naming?contentType=manga',
      ),
    );
    expect(res.status).toBe(200);
    const body = await expectShape(NamingPutResponse, res, 'PUT /api/settings/naming');
    expect(body.misplacedFiles).toBe(1);
  });
});
