import { afterEach, beforeEach, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { adminCookie } from '../../../helpers/auth';
import { insertSeries } from '@/server/db/series';
import * as dal from '@/server/db/book-series';
import { GET as detailGet } from '@/app/api/series/[id]/route';
import { expectShape } from '../../../helpers/assert-spec';
import { SeriesDetailResponse } from '@/server/openapi/schemas/series';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

async function get(id: number) {
  const cookie = await adminCookie();
  return detailGet(
    new NextRequest(`http://localhost/api/series/${id}`, { headers: { cookie } }),
    ctx(id),
  );
}

it('GET /api/series/{id} reports the collection of an ebook, null when none, absent for manga', async () => {
  const bs = await dal.createBookSeries({ name: 'Saga', contentType: 'ebook', source: 'manual' });
  const base = { status: 'finished' as const, rootPath: '/t', qualityProfileId: h.qpId };
  const inSaga = await insertSeries({ ...base, contentType: 'ebook', titleEnglish: 'One' });
  const alone = await insertSeries({ ...base, contentType: 'ebook', titleEnglish: 'Two' });
  const manga = await insertSeries({ ...base, contentType: 'manga', titleEnglish: 'Three' });
  await dal.addMember(bs.id, inSaga, { position: 2, linkSource: 'manual' });

  const r1 = await get(inSaga);
  await expectShape(SeriesDetailResponse, r1, 'GET /api/series/{id} 200');
  expect((await r1.json()).bookSeries).toEqual({
    id: bs.id,
    name: 'Saga',
    position: 2,
    linkSource: 'manual',
  });
  expect((await (await get(alone)).json()).bookSeries).toBeNull();
  expect('bookSeries' in (await (await get(manga)).json())).toBe(false);
});
