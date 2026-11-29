import { afterEach, beforeEach, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { contentTypePathsSetting } from '@/server/db/settings/library';
import { insertLibraryFile } from '@/server/db/library-files';
import { scanLibraryRootsForImport } from '@/server/importer/import-scan';
import type { ContentType } from '@/server/content-type';

let h: SeedHandle;
let bookDir: string;

const ALL_CONTENT_TYPES: ContentType[] = ['manga', 'comic', 'light_novel', 'ebook', 'audiobook'];

function emptyPaths(): Record<ContentType, { libraryRoot: string; qbtCategory: string }> {
  return Object.fromEntries(
    ALL_CONTENT_TYPES.map((t) => [t, { libraryRoot: '', qbtCategory: '' }]),
  ) as Record<ContentType, { libraryRoot: string; qbtCategory: string }>;
}

beforeEach(async () => {
  h = await seedDb();
  bookDir = mkdtempSync(join(tmpdir(), 'bk-scan-'));
});

afterEach(() => {
  rmSync(bookDir, { recursive: true, force: true });
  h.cleanup();
});

it('finds an untracked ebook file as a ScanItem and skips tracked ones', async () => {
  // arrange: two .epub files in the temp dir
  const sabrielPath = join(bookDir, 'Sabriel.epub');
  const goldenhandPath = join(bookDir, 'Goldenhand.epub');
  writeFileSync(sabrielPath, 'epub-content-sabriel');
  writeFileSync(goldenhandPath, 'epub-content-goldenhand');

  // mark Goldenhand as already tracked
  await insertLibraryFile({
    seriesId: h.seriesId,
    path: goldenhandPath,
    sizeBytes: 20,
  });

  // point ebook libraryRoot at our temp dir; leave others empty (will be skipped)
  const paths = emptyPaths();
  paths.ebook = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  // act
  const items = await scanLibraryRootsForImport();
  const ebooks = items.filter((i) => i.contentType === 'ebook');

  // assert
  expect(ebooks.map((i) => i.detectedTitle)).toContain('Sabriel');
  expect(ebooks.map((i) => i.detectedTitle)).not.toContain('Goldenhand');
});

it('returns one ScanItem per subfolder for manga', async () => {
  // arrange: a manga root with two series folders, each containing one .cbz
  mkdirSync(join(bookDir, 'Berserk'));
  mkdirSync(join(bookDir, 'Vinland Saga'));
  writeFileSync(join(bookDir, 'Berserk', 'Berserk - v01.cbz'), 'zip');
  writeFileSync(join(bookDir, 'Vinland Saga', 'Vinland Saga - v01.cbz'), 'zip');

  const paths = emptyPaths();
  paths.manga = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const items = await scanLibraryRootsForImport();
  const manga = items.filter((i) => i.contentType === 'manga');

  expect(manga.map((i) => i.detectedTitle)).toContain('Berserk');
  expect(manga.map((i) => i.detectedTitle)).toContain('Vinland Saga');
  // files list includes the cbz
  const berserk = manga.find((i) => i.detectedTitle === 'Berserk')!;
  expect(berserk.files).toHaveLength(1);
  expect(berserk.files[0]).toContain('Berserk - v01.cbz');
});

it('sums sizeBytes correctly for a multi-file audiobook folder', async () => {
  const abDir = join(bookDir, 'Dune');
  mkdirSync(abDir);
  writeFileSync(join(abDir, 'part1.mp3'), 'a'.repeat(100));
  writeFileSync(join(abDir, 'part2.mp3'), 'b'.repeat(200));

  const paths = emptyPaths();
  paths.audiobook = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const items = await scanLibraryRootsForImport();
  const ab = items.find((i) => i.contentType === 'audiobook' && i.detectedTitle === 'Dune');
  expect(ab).toBeDefined();
  expect(ab!.sizeBytes).toBe(300);
  expect(ab!.files).toHaveLength(2);
});

it('keeps a dotted folder name intact (no fake extension stripping)', async () => {
  // "H.P. Lovecraft - The Complete Omnibus" must NOT lose everything after the
  // last dot — directories have no file extension to strip.
  const abDir = join(bookDir, 'H.P. Lovecraft - The Complete Omnibus');
  mkdirSync(abDir);
  writeFileSync(join(abDir, 'part1.mp3'), 'audio');

  const paths = emptyPaths();
  paths.audiobook = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const items = await scanLibraryRootsForImport();
  const ab = items.filter((i) => i.contentType === 'audiobook');
  expect(ab.map((i) => i.detectedTitle)).toContain('H P Lovecraft - The Complete Omnibus');
});

it('does not truncate a folder name at a codec tag like [EC-3]', async () => {
  // The trailing-volume strip must not fire on a dash INSIDE a token —
  // "[EC-3]" (E-AC-3) used to become "[EC", leaving an unbalanced bracket
  // that poisoned the metadata query.
  const abDir = join(
    bookDir,
    'Harry Potter and the Chamber of Secrets (Full-Cast Edition) [B0F14JPFQD] [EC-3]',
  );
  mkdirSync(abDir);
  writeFileSync(join(abDir, 'book.m4b'), 'audio');

  const paths = emptyPaths();
  paths.audiobook = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const items = await scanLibraryRootsForImport();
  const ab = items.filter((i) => i.contentType === 'audiobook');
  expect(ab.map((i) => i.detectedTitle)).toContain(
    'Harry Potter and the Chamber of Secrets (Full-Cast Edition) [B0F14JPFQD] [EC-3]',
  );
});

it('still strips a whitespace-separated trailing volume suffix (" - v02")', async () => {
  writeFileSync(join(bookDir, 'Foo Saga - v02.epub'), 'epub');

  const paths = emptyPaths();
  paths.ebook = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const items = await scanLibraryRootsForImport();
  const ebooks = items.filter((i) => i.contentType === 'ebook');
  expect(ebooks.map((i) => i.detectedTitle)).toContain('Foo Saga');
});

it('gracefully skips a libraryRoot that does not exist', async () => {
  const paths = emptyPaths();
  paths.ebook = { libraryRoot: '/nonexistent/path/xyz', qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  // should not throw
  const items = await scanLibraryRootsForImport();
  expect(items.filter((i) => i.contentType === 'ebook')).toHaveLength(0);
});

it('groups an Author/Title audiobook layout into one item per book', async () => {
  for (const title of ['Project Hail Mary', 'The Martian']) {
    const d = join(bookDir, 'Andy Weir', title);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, '01.mp3'), 'a');
    writeFileSync(join(d, '02.mp3'), 'b');
  }
  // Multi-disc book: disc folders belong to their book.
  for (const disc of ['CD1', 'CD2']) {
    const d = join(bookDir, 'Frank Herbert', 'Dune', disc);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'track.mp3'), 'c');
  }
  const paths = emptyPaths();
  paths.audiobook = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const ab = (await scanLibraryRootsForImport()).filter((i) => i.contentType === 'audiobook');
  expect(ab.map((i) => i.detectedTitle).sort()).toEqual([
    'Andy Weir - Project Hail Mary',
    'Andy Weir - The Martian',
    'Frank Herbert - Dune',
  ]);
  expect(ab.find((i) => i.detectedTitle === 'Frank Herbert - Dune')!.files).toHaveLength(2);
});

it('offers loose files directly in a folder-type root as their own items', async () => {
  writeFileSync(join(bookDir, 'Loose Comic v01.cbz'), 'zip');
  writeFileSync(join(bookDir, 'Lonely Book.m4b'), 'audio');
  const paths = emptyPaths();
  paths.manga = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const manga = (await scanLibraryRootsForImport()).filter((i) => i.contentType === 'manga');
  expect(manga).toHaveLength(1);
  expect(manga[0]!.files).toEqual([join(bookDir, 'Loose Comic v01.cbz')]);
  expect(manga[0]!.path).toBe(join(bookDir, 'Loose Comic v01.cbz'));
  expect(manga[0]!.detectedTitle).toBe('Loose Comic');
});

it('keeps volume subfolders and publisher folders in their series item', async () => {
  for (const v of ['Vol 01', 'Vol 02']) {
    const d = join(bookDir, 'Berserk', v);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, `Berserk ${v}.cbz`), 'zip');
  }
  const saga = join(bookDir, 'Image', 'Saga (2012)');
  mkdirSync(saga, { recursive: true });
  writeFileSync(join(saga, 'Saga v01.cbz'), 'zip');
  const paths = emptyPaths();
  paths.comic = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);

  const items = (await scanLibraryRootsForImport()).filter(
    (i) => i.contentType === 'manga' || i.contentType === 'comic',
  );
  const byTitle = new Map(items.map((i) => [i.detectedTitle, i]));
  expect([...byTitle.keys()].sort()).toEqual(['Berserk', 'Saga (2012)']);
  expect(byTitle.get('Berserk')!.files).toHaveLength(2);
  expect(byTitle.get('Berserk')!.path).toBe(join(bookDir, 'Berserk'));
});

it('accepts the scanner extensions (.7z comics)', async () => {
  mkdirSync(join(bookDir, 'Seven'));
  writeFileSync(join(bookDir, 'Seven', 'Seven v01.7z'), 'x');
  const paths = emptyPaths();
  paths.manga = { libraryRoot: bookDir, qbtCategory: '' };
  await contentTypePathsSetting.set(paths);
  const items = await scanLibraryRootsForImport();
  expect(items.some((i) => i.detectedTitle === 'Seven')).toBe(true);
});

it('scans a chosen folder, detecting the content type per folder', async () => {
  const pick = join(bookDir, 'old-stuff');
  mkdirSync(join(pick, 'Akira'), { recursive: true });
  writeFileSync(join(pick, 'Akira', 'Akira v01.cbz'), 'zip');
  mkdirSync(join(pick, 'Ursula K Le Guin', 'Earthsea'), { recursive: true });
  writeFileSync(join(pick, 'Ursula K Le Guin', 'Earthsea', 'a.m4b'), 'a');
  writeFileSync(join(pick, 'Neuromancer.epub'), 'e');

  const items = await scanLibraryRootsForImport({ root: pick });
  const summary = items.map((i) => `${i.contentType}:${i.detectedTitle}`).sort();
  expect(summary).toEqual([
    'audiobook:Ursula K Le Guin - Earthsea',
    'ebook:Neuromancer',
    'manga:Akira',
  ]);
});

it('treats a chosen folder of audiobook tracks as one book', async () => {
  const book = join(bookDir, 'Dune');
  mkdirSync(book);
  for (const n of ['01', '02', '03']) writeFileSync(join(book, `${n}.mp3`), 'x');
  const items = await scanLibraryRootsForImport({ root: book });
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ contentType: 'audiobook', detectedTitle: 'Dune' });
  expect(items[0]!.files).toHaveLength(3);
});

it('treats a chosen folder of one series volumes as one item but keeps unrelated loose files apart', async () => {
  const series = join(bookDir, 'Berserk');
  mkdirSync(series);
  for (const n of ['v01', 'v02']) writeFileSync(join(series, `Berserk ${n}.cbz`), 'x');
  const one = await scanLibraryRootsForImport({ root: series });
  expect(one).toHaveLength(1);
  expect(one[0]!.files).toHaveLength(2);

  const mixed = join(bookDir, 'mixed');
  mkdirSync(mixed);
  writeFileSync(join(mixed, 'Berserk v01.cbz'), 'x');
  writeFileSync(join(mixed, 'Akira v01.cbz'), 'x');
  expect(await scanLibraryRootsForImport({ root: mixed })).toHaveLength(2);
});
