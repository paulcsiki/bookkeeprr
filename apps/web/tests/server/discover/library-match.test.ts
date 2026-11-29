import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { closeDb, getDb } from '@/server/db/client';
import { insertSeries } from '@/server/db/series';
import { seedDefaultQualityProfile } from '@/server/db/quality-profiles';
import { matchLibrary } from '@/server/discover/library-match';

let tmpDir: string;
let qpId: number;

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-libmatch-'));
  process.env.BOOKKEEPRR_DB_PATH = join(tmpDir, 'test.db');
  migrate(getDb(), { migrationsFolder: path.resolve(__dirname, '../../../drizzle') });
  qpId = await seedDefaultQualityProfile();
});

afterEach(async () => {
  await closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.BOOKKEEPRR_DB_PATH;
});

function add(over: Parameters<typeof insertSeries>[0] extends infer T ? Partial<T> : never) {
  return insertSeries({
    contentType: 'manga',
    status: 'releasing',
    rootPath: `/media/${crypto.randomUUID()}`,
    qualityProfileId: qpId,
    ...over,
  });
}

describe('matchLibrary', () => {
  it('a shared malId beats a different title (kind id)', async () => {
    const id = await add({ titleEnglish: 'Berserk', malId: 2 });
    const m = await matchLibrary({ contentType: 'manga', title: 'Something Else', malId: 2 });
    expect(m).toEqual({ seriesId: id, title: 'Berserk', kind: 'id' });
  });

  it('matches by mangadex and comicvine ids', async () => {
    const a = await add({ titleEnglish: 'A', mangadexId: 'uuid-1' });
    const b = await add({ titleEnglish: 'B', contentType: 'comic', comicvineId: 77 });
    expect(
      (await matchLibrary({ contentType: 'manga', title: 'x', mangadexId: 'uuid-1' }))?.seriesId,
    ).toBe(a);
    expect(
      (await matchLibrary({ contentType: 'comic', title: 'x', comicvineId: 77 }))?.seriesId,
    ).toBe(b);
  });

  it('matches a title case-insensitively and trimmed across the three titles (kind title)', async () => {
    const id = await add({
      titleEnglish: 'Berserk',
      titleRomaji: 'Beruseruku',
      titleNative: 'ベルセルク',
    });
    for (const t of ['  BERSERK ', 'beruseruku', 'ベルセルク']) {
      const m = await matchLibrary({ contentType: 'manga', title: t });
      expect(m).toEqual({ seriesId: id, title: 'Berserk', kind: 'title' });
    }
  });

  it('never matches another content type', async () => {
    await add({ titleEnglish: 'Berserk', malId: 2, anilistId: 5 });
    expect(
      await matchLibrary({ contentType: 'comic', title: 'Berserk', malId: 2, anilistId: 5 }),
    ).toBeNull();
  });

  it('returns null when nothing matches', async () => {
    await add({ titleEnglish: 'Berserk' });
    expect(await matchLibrary({ contentType: 'manga', title: 'Nope', malId: 99 })).toBeNull();
  });
});
