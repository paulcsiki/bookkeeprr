import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { buildReadableKey } from '@bookkeeprr/types';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { auditEvents, chapterRead, libraryFiles, readingProgress } from '@/server/db/schema';
import { insertSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertChapter } from '@/server/db/chapters';
import { insertLibraryFile } from '@/server/db/library-files';
import { insertRelease } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { insertUser } from '@/server/db/users';
import { setChapterRead } from '@/server/db/chapter-read';
import { upsertProgress } from '@/server/db/reading-progress';
import { listImageEntries, readArchiveEntry } from '@/server/reader/formats/archive';
import { getLibraryDir } from '@/server/content-type/paths';
import { bundleCompleteVolumes } from '@/server/bundling/volume-bundle';
import * as place from '@/server/importer/place';
import { vi } from 'vitest';

const BIN = process.env.BOOKKEEPRR_7Z_BIN ?? '7z';
function hasBinary(bin: string): boolean {
  try {
    execFileSync(bin, ['i'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const HAVE_7Z = hasBinary(BIN);
if (!HAVE_7Z) {
  console.warn(
    `[volume-bundle] '${BIN}' not found: bundling tests are skipped. ` +
      'Set BOOKKEEPRR_7Z_BIN to a 7-Zip binary to run them.',
  );
}

let h: SeedHandle;
let mediaDir: string;
let dlDir: string;
let workDir: string;
let seriesId: number;
let vol3: number;
let vol4: number;
const chapterIds = new Map<number, number>(); // numberSort -> chapter id
const chapterFileIds = new Map<number, number>(); // numberSort -> library_files id
const chapterFilePaths = new Map<number, string>();

/** A chapter CBZ with `pages` image entries whose bytes name chapter + page. */
function makeChapterCbz(num: number, pages: number): string {
  const src = join(workDir, `src-${num}`);
  mkdirSync(src, { recursive: true });
  const names: string[] = [];
  for (let p = 1; p <= pages; p++) {
    const n = `${String(p).padStart(3, '0')}.png`;
    writeFileSync(join(src, n), `ch${num}-p${p}`);
    names.push(n);
  }
  // A non-image entry that must not end up as a page.
  writeFileSync(join(src, 'ComicInfo.xml'), '<ComicInfo/>');
  names.push('ComicInfo.xml');
  const dir = join(mediaDir, 'manga', 'Bundle Test');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `Bundle Test - Ch. ${num}.cbz`);
  execFileSync(BIN, ['a', '-tzip', '-y', out, ...names], { cwd: src, stdio: 'ignore' });
  return out;
}

/**
 * Where a chapter file came from: a Suwayomi download bookkeeprr imported (the
 * default; the only kind bundling touches), a torrent import, or a file the
 * user placed/scanned (no source release).
 */
type FileSource = 'suwayomi' | 'torrent' | 'user';

let suwayomiIndexerId: number;
let releaseSeq = 0;

async function sourceReleaseFor(num: number, source: FileSource): Promise<number | null> {
  if (source === 'user') return null;
  const n = ++releaseSeq;
  const releaseId = await insertRelease({
    indexerId: source === 'suwayomi' ? suwayomiIndexerId : h.indexerId,
    indexerGuid: `bundle-${source}-${n}`,
    seriesId,
    title: `Bundle Test - Ch. ${num}`,
    link: source === 'suwayomi' ? `suwayomi:9:${n}` : `magnet:?xt=urn:btih:${String(n).padStart(40, '0')}`,
    targetKind: 'chapter',
    targetLow: num,
    targetHigh: num,
    sizeBytes: 1,
    publishedAt: new Date(),
  });
  await insertDownload({
    releaseId,
    client: source === 'suwayomi' ? 'suwayomi' : 'qbittorrent',
    clientRef: source === 'suwayomi' ? `9:${n}` : String(n).padStart(40, '0'),
    status: 'imported',
  });
  return releaseId;
}

async function addChapterFile(
  num: number,
  opts: { corrupt?: boolean; pages?: number; rawEntries?: string[]; source?: FileSource } = {},
) {
  let path: string;
  if (opts.rawEntries) {
    const dir = join(mediaDir, 'manga', 'Bundle Test');
    mkdirSync(dir, { recursive: true });
    path = join(dir, `Bundle Test - Ch. ${num}.cbz`);
    writeFileSync(
      path,
      storedZip(opts.rawEntries.map((name) => ({ name, data: Buffer.from(`ch${num}-${name}`) }))),
    );
  } else if (opts.corrupt) {
    const dir = join(mediaDir, 'manga', 'Bundle Test');
    mkdirSync(dir, { recursive: true });
    path = join(dir, `Bundle Test - Ch. ${num}.cbz`);
    writeFileSync(path, 'this is not a zip archive at all');
  } else {
    path = makeChapterCbz(num, opts.pages ?? 2);
  }
  const id = await insertLibraryFile({
    seriesId,
    volumeId: null,
    chapterId: chapterIds.get(num)!,
    path,
    sizeBytes: 10,
    hashSha1: null,
    sourceReleaseId: await sourceReleaseFor(num, opts.source ?? 'suwayomi'),
  });
  chapterFileIds.set(num, id);
  chapterFilePaths.set(num, path);
}

function crc32(buf: Buffer): number {
  let crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

/** A stored (uncompressed) zip with entry names written verbatim, e.g. `../x.png`. */
function storedZip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const crc = crc32(e.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(e.data.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    const local = Buffer.concat([lh, nameBuf, e.data]);
    locals.push(local);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(e.data.length, 20);
    ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([ch, nameBuf]));
    offset += local.length;
  }
  const localBlock = Buffer.concat(locals);
  const centralBlock = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBlock.length, 12);
  eocd.writeUInt32LE(localBlock.length, 16);
  return Buffer.concat([localBlock, centralBlock, eocd]);
}

async function newUser(name: string): Promise<number> {
  return (
    await insertUser({ username: name, passwordHash: 'x', role: 'user', mustChangePassword: false })
  ).id;
}

async function filesOf(sid: number) {
  return getDb().select().from(libraryFiles).where(eq(libraryFiles.seriesId, sid));
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  mediaDir = mkdtempSync(join(tmpdir(), 'bk-bundle-media-'));
  dlDir = mkdtempSync(join(tmpdir(), 'bk-bundle-dl-'));
  workDir = mkdtempSync(join(tmpdir(), 'bk-bundle-work-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = mediaDir;
  process.env.BOOKKEEPRR_DOWNLOADS_ROOT = dlDir;
  chapterIds.clear();
  chapterFileIds.clear();
  chapterFilePaths.clear();
  suwayomiIndexerId = await ensureSuwayomiIndexer();
  seriesId = await insertSeries({
    contentType: 'manga',
    anilistId: null,
    status: 'releasing',
    rootPath: join(mediaDir, 'manga', 'Bundle Test'),
    qualityProfileId: h.qpId,
    titleEnglish: 'Bundle Test',
    granularity: 'volume',
  });
  vol3 = await insertVolume({ seriesId, number: 3 });
  vol4 = await insertVolume({ seriesId, number: 4 });
  for (const n of [21, 22, 23]) {
    chapterIds.set(
      n,
      await insertChapter({ seriesId, volumeId: vol3, numberText: String(n), numberSort: n }),
    );
  }
  for (const n of [24, 25]) {
    chapterIds.set(
      n,
      await insertChapter({ seriesId, volumeId: vol4, numberText: String(n), numberSort: n }),
    );
  }
  // An unmapped tail chapter ("not yet in a volume"): never bundled.
  chapterIds.set(
    26,
    await insertChapter({ seriesId, volumeId: null, numberText: '26', numberSort: 26 }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  delete process.env.BOOKKEEPRR_DOWNLOADS_ROOT;
  rmSync(mediaDir, { recursive: true, force: true });
  rmSync(dlDir, { recursive: true, force: true });
  rmSync(workDir, { recursive: true, force: true });
  h.cleanup();
});

describe.skipIf(!HAVE_7Z)('bundleCompleteVolumes', () => {
  it('bundles a complete volume into one CBZ ordered chapter-then-page', async () => {
    await addChapterFile(21, { pages: 3 });
    await addChapterFile(22, { pages: 2 });
    await addChapterFile(23, { pages: 12 });
    await addChapterFile(26); // unmapped tail chapter

    const res = await bundleCompleteVolumes(seriesId);
    expect(res).toEqual({ bundled: [3], cleanedUp: [] });

    for (const n of [21, 22, 23]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(false);
    expect(existsSync(chapterFilePaths.get(26)!)).toBe(true);

    const rows = await filesOf(seriesId);
    const volRows = rows.filter((r) => r.volumeId === vol3);
    expect(volRows).toHaveLength(1);
    expect(volRows[0]!.chapterId).toBeNull();
    // Only the tail chapter's file remains besides the volume file.
    expect(rows.filter((r) => r.chapterId !== null).map((r) => r.chapterId)).toEqual([
      chapterIds.get(26),
    ]);

    const volPath = volRows[0]!.path;
    // Placed where the importer puts a volume file (manga volume template).
    expect(volPath).toBe(
      join(await getLibraryDir('manga'), 'Bundle Test', 'Bundle Test - v03.cbz'),
    );
    expect(existsSync(volPath)).toBe(true);

    const entries = await listImageEntries(volPath);
    expect(entries).toHaveLength(3 + 2 + 12);
    const contents: string[] = [];
    for (const e of entries) {
      const got = await readArchiveEntry(volPath, e);
      contents.push(got.buffer.toString('utf8'));
    }
    const expected = [
      ...[1, 2, 3].map((p) => `ch21-p${p}`),
      ...[1, 2].map((p) => `ch22-p${p}`),
      ...Array.from({ length: 12 }, (_, i) => `ch23-p${i + 1}`),
    ];
    expect(contents).toEqual(expected);
    expect(entries[0]).toBe('c0001_p0001.png');

    // Staging is cleaned up.
    const staging = join(dlDir, 'bundle-staging');
    expect(existsSync(staging) ? readdirSync(staging) : []).toEqual([]);

    // Audit trail for the bundled volume.
    const audits = await getDb()
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'library.volume_bundled'));
    expect(audits).toHaveLength(1);
    expect(JSON.parse(audits[0]!.metadataJson ?? '{}')).toMatchObject({
      seriesId,
      volumeNumber: 3,
      chapterCount: 3,
      undeletedChapterFiles: [],
    });
  });

  it('does nothing when one mapped chapter is missing', async () => {
    await addChapterFile(21);
    await addChapterFile(23);

    const res = await bundleCompleteVolumes(seriesId);
    expect(res).toEqual({ bundled: [], cleanedUp: [] });
    expect(existsSync(chapterFilePaths.get(21)!)).toBe(true);
    expect(existsSync(chapterFilePaths.get(23)!)).toBe(true);
    const rows = await filesOf(seriesId);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.volumeId === null)).toBe(true);
  });

  it('an existing torrent volume file plus chapter files leaves only the torrent file', async () => {
    const torrentPath = join(mediaDir, 'manga', 'Bundle Test', 'Bundle Test - v03 [Grp].cbz');
    mkdirSync(join(mediaDir, 'manga', 'Bundle Test'), { recursive: true });
    writeFileSync(torrentPath, 'torrent volume');
    const torrentId = await insertLibraryFile({
      seriesId,
      volumeId: vol3,
      chapterId: null,
      path: torrentPath,
      sizeBytes: 14,
      hashSha1: null,
      sourceReleaseId: null,
    });
    await addChapterFile(21);
    await addChapterFile(22);

    const res = await bundleCompleteVolumes(seriesId);
    expect(res).toEqual({ bundled: [], cleanedUp: [3] });
    expect(existsSync(chapterFilePaths.get(21)!)).toBe(false);
    expect(existsSync(chapterFilePaths.get(22)!)).toBe(false);
    expect(existsSync(torrentPath)).toBe(true);
    const rows = await filesOf(seriesId);
    expect(rows.map((r) => r.id)).toEqual([torrentId]);
  });

  it('carries reading progress: all chapters read -> volume finished; partial -> first unread chapter', async () => {
    const allReader = await newUser('all');
    const oneReader = await newUser('one');
    await addChapterFile(21);
    await addChapterFile(22);
    await addChapterFile(23);

    for (const n of [21, 22, 23]) {
      await upsertProgress({
        userId: allReader,
        readableKey: buildReadableKey({ kind: 'page', fileId: chapterFileIds.get(n)! }),
        seriesId,
        libraryFileId: chapterFileIds.get(n)!,
        contentType: 'manga',
        position: 1,
      });
      await setChapterRead(allReader, chapterIds.get(n)!, true);
    }
    await upsertProgress({
      userId: oneReader,
      readableKey: buildReadableKey({ kind: 'page', fileId: chapterFileIds.get(21)! }),
      seriesId,
      libraryFileId: chapterFileIds.get(21)!,
      contentType: 'manga',
      position: 1,
    });
    await setChapterRead(oneReader, chapterIds.get(21)!, true);

    const res = await bundleCompleteVolumes(seriesId);
    expect(res.bundled).toEqual([3]);

    const [volFile] = (await filesOf(seriesId)).filter((r) => r.volumeId === vol3);
    const volKey = buildReadableKey({ kind: 'page', fileId: volFile!.id });

    const allRows = await getDb()
      .select()
      .from(readingProgress)
      .where(eq(readingProgress.userId, allReader));
    expect(allRows).toHaveLength(1);
    expect(allRows[0]).toMatchObject({
      readableKey: volKey,
      seriesId,
      volumeId: vol3,
      libraryFileId: volFile!.id,
      contentType: 'manga',
      position: 1,
      finished: true,
    });

    // Partial reader: positioned at the first page of the first unread chapter
    // (ch22 starts at page index 2 of 6 pages -> 2/5).
    const oneRows = await getDb()
      .select()
      .from(readingProgress)
      .where(eq(readingProgress.userId, oneReader));
    expect(oneRows).toHaveLength(1);
    expect(oneRows[0]).toMatchObject({
      readableKey: volKey,
      volumeId: vol3,
      libraryFileId: volFile!.id,
      finished: false,
    });
    expect(oneRows[0]!.position).toBeCloseTo(2 / 5, 6);
    expect(JSON.parse(oneRows[0]!.locatorJson ?? 'null')).toEqual({ page: 2 });

    // chapter_read rows are untouched.
    const reads = await getDb().select().from(chapterRead);
    expect(reads).toHaveLength(4);
    expect(
      await getDb()
        .select()
        .from(chapterRead)
        .where(
          and(eq(chapterRead.userId, oneReader), eq(chapterRead.chapterId, chapterIds.get(21)!)),
        ),
    ).toHaveLength(1);
  });

  it('carries mid-chapter progress into the bundled volume', async () => {
    const mid = await newUser('mid');
    const untouched = await newUser('untouched');
    await addChapterFile(21, { pages: 2 });
    await addChapterFile(22, { pages: 4 });
    await addChapterFile(23, { pages: 2 });
    // Ch 21 finished in the reader (no chapter_read row), ch 22 read halfway.
    await upsertProgress({
      userId: mid,
      readableKey: buildReadableKey({ kind: 'page', fileId: chapterFileIds.get(21)! }),
      seriesId,
      libraryFileId: chapterFileIds.get(21)!,
      contentType: 'manga',
      position: 1,
    });
    await upsertProgress({
      userId: mid,
      readableKey: buildReadableKey({ kind: 'page', fileId: chapterFileIds.get(22)! }),
      seriesId,
      libraryFileId: chapterFileIds.get(22)!,
      contentType: 'manga',
      position: 2 / 3, // page index 2 of 4
    });
    // Opened ch 21 but never left page 1: nothing worth carrying.
    await upsertProgress({
      userId: untouched,
      readableKey: buildReadableKey({ kind: 'page', fileId: chapterFileIds.get(21)! }),
      seriesId,
      libraryFileId: chapterFileIds.get(21)!,
      contentType: 'manga',
      position: 0,
    });

    expect((await bundleCompleteVolumes(seriesId)).bundled).toEqual([3]);
    const [volFile] = (await filesOf(seriesId)).filter((r) => r.volumeId === vol3);
    const rows = await getDb().select().from(readingProgress).where(eq(readingProgress.userId, mid));
    expect(rows).toHaveLength(1);
    // 8 pages: ch21 = 0-1, ch22 = 2-5; page index 2 of ch22 -> volume page 4 -> 4/7.
    expect(rows[0]).toMatchObject({ libraryFileId: volFile!.id, finished: false });
    expect(rows[0]!.position).toBeCloseTo(4 / 7, 6);
    expect(JSON.parse(rows[0]!.locatorJson ?? 'null')).toEqual({ page: 4 });
    expect(
      await getDb().select().from(readingProgress).where(eq(readingProgress.userId, untouched)),
    ).toHaveLength(0);
  });

  it('a user who marked every chapter read but never opened the files gets the volume finished', async () => {
    const marker = await newUser('marker');
    await addChapterFile(21);
    await addChapterFile(22);
    await addChapterFile(23);
    for (const n of [21, 22, 23]) await setChapterRead(marker, chapterIds.get(n)!, true);
    expect(
      await getDb().select().from(readingProgress).where(eq(readingProgress.userId, marker)),
    ).toHaveLength(0);

    expect((await bundleCompleteVolumes(seriesId)).bundled).toEqual([3]);

    const [volFile] = (await filesOf(seriesId)).filter((r) => r.volumeId === vol3);
    const rows = await getDb()
      .select()
      .from(readingProgress)
      .where(eq(readingProgress.userId, marker));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      readableKey: buildReadableKey({ kind: 'page', fileId: volFile!.id }),
      volumeId: vol3,
      libraryFileId: volFile!.id,
      position: 1,
      finished: true,
    });
  });

  it.each([
    ['a parent-dir entry', '../escape.png'],
    ['a nested parent-dir entry', 'pages/../../escape.png'],
    ['an absolute entry', '/tmp/escape.png'],
  ])('refuses a chapter archive with %s and leaves that volume alone', async (_label, evil) => {
    await addChapterFile(21);
    await addChapterFile(22, { rawEntries: ['001.png', evil] });
    await addChapterFile(23);
    await addChapterFile(24);
    await addChapterFile(25);

    const res = await bundleCompleteVolumes(seriesId);
    expect(res).toEqual({ bundled: [4], cleanedUp: [] });
    for (const n of [21, 22, 23]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
    const rows = await filesOf(seriesId);
    expect(rows.filter((r) => r.volumeId === vol3)).toHaveLength(0);
    expect(rows.filter((r) => r.chapterId !== null)).toHaveLength(3);
    // Nothing was written outside the staging dir.
    expect(existsSync(join(dlDir, 'escape.png'))).toBe(false);
    expect(existsSync(join(dlDir, 'bundle-staging', 'escape.png'))).toBe(false);
  });

  it('a corrupt chapter CBZ leaves that volume in place and still bundles another volume', async () => {
    await addChapterFile(21);
    await addChapterFile(22, { corrupt: true });
    await addChapterFile(23);
    await addChapterFile(24);
    await addChapterFile(25);

    const res = await bundleCompleteVolumes(seriesId);
    expect(res).toEqual({ bundled: [4], cleanedUp: [] });

    for (const n of [21, 22, 23]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
    for (const n of [24, 25]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(false);

    const rows = await filesOf(seriesId);
    expect(rows.filter((r) => r.volumeId === vol3)).toHaveLength(0);
    expect(rows.filter((r) => r.volumeId === vol4)).toHaveLength(1);
    expect(
      rows
        .filter((r) => r.chapterId !== null)
        .map((r) => r.chapterId)
        .sort(),
    ).toEqual([chapterIds.get(21), chapterIds.get(22), chapterIds.get(23)].sort());

    // No stray volume CBZ left behind for the failed volume, and staging is empty.
    expect(
      existsSync(join(await getLibraryDir('manga'), 'Bundle Test', 'Bundle Test - v03.cbz')),
    ).toBe(false);
    const staging = join(dlDir, 'bundle-staging');
    expect(existsSync(staging) ? readdirSync(staging) : []).toEqual([]);
  });

  it('never bundles a volume whose chapter files the user placed or scanned', async () => {
    for (const n of [21, 22, 23]) await addChapterFile(n, { source: 'user' });
    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [] });
    for (const n of [21, 22, 23]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
    expect((await filesOf(seriesId)).filter((r) => r.chapterId !== null)).toHaveLength(3);
  });

  it('never bundles torrent-imported chapter files', async () => {
    for (const n of [21, 22, 23]) await addChapterFile(n, { source: 'torrent' });
    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [] });
    for (const n of [21, 22, 23]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
  });

  it('a volume mixing user and Suwayomi chapter files is not bundled', async () => {
    await addChapterFile(21);
    await addChapterFile(22, { source: 'user' });
    await addChapterFile(23);
    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [] });
    for (const n of [21, 22, 23]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
  });

  it('next to a volume file, only Suwayomi chapter files are cleaned up; user files survive', async () => {
    const volPath = join(mediaDir, 'manga', 'Bundle Test', 'Bundle Test - v03 [Grp].cbz');
    mkdirSync(join(mediaDir, 'manga', 'Bundle Test'), { recursive: true });
    writeFileSync(volPath, 'volume');
    await insertLibraryFile({
      seriesId,
      volumeId: vol3,
      chapterId: null,
      path: volPath,
      sizeBytes: 6,
      hashSha1: null,
      sourceReleaseId: null,
    });
    await addChapterFile(21, { source: 'user' });
    await addChapterFile(22, { source: 'torrent' });
    await addChapterFile(23);

    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [3] });
    expect(existsSync(chapterFilePaths.get(21)!)).toBe(true);
    expect(existsSync(chapterFilePaths.get(22)!)).toBe(true);
    expect(existsSync(chapterFilePaths.get(23)!)).toBe(false);
    const left = (await filesOf(seriesId)).filter((r) => r.chapterId !== null).map((r) => r.id);
    expect(left.sort()).toEqual([chapterFileIds.get(21), chapterFileIds.get(22)].sort());
  });

  it('a volume file with only user chapter files cleans up nothing', async () => {
    const volPath = join(mediaDir, 'manga', 'Bundle Test', 'Bundle Test - v03 [Grp].cbz');
    mkdirSync(join(mediaDir, 'manga', 'Bundle Test'), { recursive: true });
    writeFileSync(volPath, 'volume');
    await insertLibraryFile({
      seriesId,
      volumeId: vol3,
      chapterId: null,
      path: volPath,
      sizeBytes: 6,
      hashSha1: null,
      sourceReleaseId: null,
    });
    for (const n of [21, 22]) await addChapterFile(n, { source: 'user' });
    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [] });
    for (const n of [21, 22]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
  });

  it('two concurrent runs for one series produce exactly one volume and lose nothing', async () => {
    for (const n of [21, 22, 23]) await addChapterFile(n);
    const [a, b] = await Promise.all([
      bundleCompleteVolumes(seriesId),
      bundleCompleteVolumes(seriesId),
    ]);
    expect([...a.bundled, ...b.bundled]).toEqual([3]);
    const rows = await filesOf(seriesId);
    const volRows = rows.filter((r) => r.volumeId === vol3);
    expect(volRows).toHaveLength(1);
    expect(existsSync(volRows[0]!.path)).toBe(true);
    expect((await listImageEntries(volRows[0]!.path)).length).toBe(6);
    expect(rows.filter((r) => r.chapterId !== null)).toHaveLength(0);
  });

  it('aborts when the volume gains a mapped chapter mid-bundle; nothing is lost', async () => {
    for (const n of [21, 22, 23]) await addChapterFile(n);
    const actual = place.placeVolumeFile;
    vi.spyOn(place, 'placeVolumeFile').mockImplementation(async (...args) => {
      // MangaDex sync maps one more chapter to volume 3 while pages are staged.
      await insertChapter({ seriesId, volumeId: vol3, numberText: '23.5', numberSort: 23.5 });
      return actual(...args);
    });
    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [] });
    for (const n of [21, 22, 23]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
    const rows = await filesOf(seriesId);
    expect(rows.filter((r) => r.volumeId === vol3)).toHaveLength(0);
    expect(rows.filter((r) => r.chapterId !== null)).toHaveLength(3);
    expect(
      existsSync(join(await getLibraryDir('manga'), 'Bundle Test', 'Bundle Test - v03.cbz')),
    ).toBe(false);
  });

  it('records the bundled chapters; a chapter mapped later is not cleaned up as redundant', async () => {
    for (const n of [21, 22, 23]) await addChapterFile(n);
    expect((await bundleCompleteVolumes(seriesId)).bundled).toEqual([3]);
    const [volRow] = (await filesOf(seriesId)).filter((r) => r.volumeId === vol3);
    expect(JSON.parse(volRow!.bundledChapterIdsJson ?? 'null')).toEqual(
      [21, 22, 23].map((n) => chapterIds.get(n)),
    );
    // Later, chapter 23.5 is mapped to volume 3 and arrives from Suwayomi.
    chapterIds.set(
      23.5,
      await insertChapter({ seriesId, volumeId: vol3, numberText: '23.5', numberSort: 23.5 }),
    );
    await addChapterFile(23.5);
    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [] });
    expect(existsSync(chapterFilePaths.get(23.5)!)).toBe(true);
  });

  it.each([
    ['missing from disk', 'missing'],
    ['empty', 'empty'],
  ] as const)('keeps chapter files when the volume file is %s', async (_label, kind) => {
    const volPath = join(mediaDir, 'manga', 'Bundle Test', 'Bundle Test - v03 [Grp].cbz');
    mkdirSync(join(mediaDir, 'manga', 'Bundle Test'), { recursive: true });
    if (kind === 'empty') writeFileSync(volPath, '');
    await insertLibraryFile({
      seriesId,
      volumeId: vol3,
      chapterId: null,
      path: volPath,
      sizeBytes: 100,
      hashSha1: null,
      sourceReleaseId: null,
    });
    for (const n of [21, 22]) await addChapterFile(n);
    expect(await bundleCompleteVolumes(seriesId)).toEqual({ bundled: [], cleanedUp: [] });
    for (const n of [21, 22]) expect(existsSync(chapterFilePaths.get(n)!)).toBe(true);
    expect((await filesOf(seriesId)).filter((r) => r.chapterId !== null)).toHaveLength(2);
  });

  it('is a no-op for a chapter-granularity series', async () => {
    const chSeries = await insertSeries({
      contentType: 'manga',
      anilistId: null,
      status: 'releasing',
      rootPath: join(mediaDir, 'manga', 'Other'),
      qualityProfileId: h.qpId,
      titleEnglish: 'Other',
      granularity: 'chapter',
    });
    expect(await bundleCompleteVolumes(chSeries)).toEqual({ bundled: [], cleanedUp: [] });
  });
});
