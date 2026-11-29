import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertLibraryFile } from '@/server/db/library-files';
import { contentTypePathsSetting } from '@/server/db/settings/library';
import { updateSeries } from '@/server/db/series';
import { mkdirSync, symlinkSync } from 'node:fs';
import { resolveLibraryFilePath } from '@/server/reader/path-safety';

let h: SeedHandle;
let mediaRoot: string;
let audioRoot: string;
let elsewhere: string;

beforeEach(async () => {
  h = await seedDb();
  mediaRoot = mkdtempSync(join(tmpdir(), 'bk-ps-media-'));
  audioRoot = mkdtempSync(join(tmpdir(), 'bk-ps-audio-'));
  elsewhere = mkdtempSync(join(tmpdir(), 'bk-ps-else-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = mediaRoot;
  const empty = { libraryRoot: '', qbtCategory: '' };
  await contentTypePathsSetting.set({
    manga: empty,
    comic: empty,
    light_novel: empty,
    ebook: empty,
    audiobook: { libraryRoot: audioRoot, qbtCategory: '' },
  });
});

afterEach(() => {
  for (const d of [mediaRoot, audioRoot, elsewhere]) rmSync(d, { recursive: true, force: true });
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  h.cleanup();
});

describe('resolveLibraryFilePath - per-type library roots', () => {
  it('accepts a file under a per-type library root outside the media root', async () => {
    const p = join(audioRoot, 'book.m4b');
    writeFileSync(p, 'x');
    const id = await insertLibraryFile({ seriesId: h.seriesId, path: p, sizeBytes: 1 });
    const r = await resolveLibraryFilePath(id);
    expect(r.ok).toBe(true);
  });

  it('still forbids a file outside every root', async () => {
    const p = join(elsewhere, 'x.cbz');
    writeFileSync(p, 'x');
    const id = await insertLibraryFile({ seriesId: h.seriesId, path: p, sizeBytes: 1 });
    expect(await resolveLibraryFilePath(id)).toEqual({ ok: false, error: 'forbidden' });
  });

  it('accepts a file adopted in place under its series folder outside every root', async () => {
    const dir = join(elsewhere, 'old-books');
    mkdirSync(dir);
    const p = join(dir, 'x.epub');
    writeFileSync(p, 'x');
    await updateSeries(h.seriesId, { rootPath: dir });
    const id = await insertLibraryFile({ seriesId: h.seriesId, path: p, sizeBytes: 1 });
    expect((await resolveLibraryFilePath(id)).ok).toBe(true);
  });

  it('forbids a file outside its series folder even when the series folder is outside every root', async () => {
    const dir = join(elsewhere, 'old-books');
    mkdirSync(dir);
    const p = join(elsewhere, 'stray.epub');
    writeFileSync(p, 'x');
    await updateSeries(h.seriesId, { rootPath: dir });
    const id = await insertLibraryFile({ seriesId: h.seriesId, path: p, sizeBytes: 1 });
    expect(await resolveLibraryFilePath(id)).toEqual({ ok: false, error: 'forbidden' });
  });

  it('forbids a symlink inside the series folder that points out of it', async () => {
    const dir = join(elsewhere, 'old-books');
    mkdirSync(dir);
    const target = join(elsewhere, 'secret.epub');
    writeFileSync(target, 'x');
    const link = join(dir, 'link.epub');
    symlinkSync(target, link);
    await updateSeries(h.seriesId, { rootPath: dir });
    const id = await insertLibraryFile({ seriesId: h.seriesId, path: link, sizeBytes: 1 });
    expect(await resolveLibraryFilePath(id)).toEqual({ ok: false, error: 'forbidden' });
  });
});
