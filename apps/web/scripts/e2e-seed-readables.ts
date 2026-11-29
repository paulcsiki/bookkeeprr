#!/usr/bin/env node
// Seed readables (series + volume + library file each) for real-server
// mobile e2e runs: an EPUB (text reader) and a CBZ (comics reader).
//
// The Maestro real-server text-reader flow
// (apps/mobile/tests/e2e/reader/text-reader-real.yaml) opens this seeded ebook
// through a LIVE server: the manifest comes from
// `/api/reader/manifest?fileId=<id>` and the chapter HTML is fetched by the
// NATIVE WebView from `/api/reader/epub/<id>/resource` — the in-app fetch mock
// can never serve that request, which is why this coverage lives in the
// real-server CI job at all. Both endpoints need a real `.epub` on disk under
// the server's media root, so this script:
//
//   1. copies the committed reader fixture
//      (tests/fixtures/reader/sample.epub — the same file the web Playwright
//      e2e stages into its container, see tests/e2e/helpers/reader-seed.ts)
//      into `$BOOKKEEPRR_MEDIA_ROOT/books/Seed Ebook/`, and
//   2. inserts the series / volume / library_files rows pointing at it,
//      mirroring tests/e2e/fixtures/reader-seed.cjs but through the DAL.
//
// REQUIRES `BOOKKEEPRR_MEDIA_ROOT` to be set, and the server process must be
// started with the SAME value — the reader's path-safety guard
// (src/server/reader/path-safety.ts) rejects any library file whose realpath
// is not under the media root.
//
// Idempotent: re-running with the epub already registered is a no-op. On a
// fresh e2e DB the created ids are deterministic (series 1 / volume 1 /
// file 1); the Maestro flow's `grid-card-1` / `vol-1` testIDs rely on that.
//
// Usage: tsx scripts/e2e-seed-readables.ts

import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hashPassword } from '../src/server/auth/password';
import { contentTypeSubdir } from '../src/server/content-type/paths';
import { insertChapter } from '../src/server/db/chapters';
import { insertDownload, updateDownload } from '../src/server/db/downloads';
import { getOrCreateManualIndexer } from '../src/server/db/indexers';
import { getLibraryFileByPath, insertLibraryFile } from '../src/server/db/library-files';
import { insertRelease } from '../src/server/db/releases';
import { getUserByUsername, insertUser } from '../src/server/db/users';
import { createGroup, listGroups, moveSeriesToGroup } from '../src/server/db/library-groups';
import { seedDefaultQualityProfile } from '../src/server/db/quality-profiles';
import { insertSeries, listSeries } from '../src/server/db/series';
import { insertVolume } from '../src/server/db/volumes';
import {
  createBookSeries,
  listBookSeries,
  addMember,
  replaceEntries,
} from '../src/server/db/book-series';

const here = fileURLToPath(new URL('.', import.meta.url));

/** A readable to seed: fixture file → media-root location + series metadata. */
interface SeedReadable {
  fixture: string;
  /** contentTypeSubdir for the content type, so the layout mirrors a real import. */
  subdir: string;
  seriesTitle: string;
  fileName: string;
  contentType: 'ebook' | 'comic';
}

// Seeded IN ORDER on a fresh e2e DB, so ids are deterministic:
//   Seed Ebook → series 1 / volume 1 / file 1  (text-reader-real.yaml)
//   Seed Comic → series 2 / volume 2 / file 2  (comics-real.yaml)
const READABLES: SeedReadable[] = [
  {
    fixture: resolve(here, '../tests/fixtures/reader/sample.epub'),
    subdir: 'books',
    seriesTitle: 'Seed Ebook',
    fileName: 'Seed Ebook - Volume 01.epub',
    contentType: 'ebook',
  },
  {
    fixture: resolve(here, '../tests/fixtures/reader/sample.cbz'),
    subdir: 'comics',
    seriesTitle: 'Seed Comic',
    fileName: 'Seed Comic - Volume 01.cbz',
    contentType: 'comic',
  },
];

async function seedOne(mediaRoot: string, r: SeedReadable): Promise<void> {
  const seriesDir = join(mediaRoot, r.subdir, r.seriesTitle);
  const filePath = join(seriesDir, r.fileName);

  mkdirSync(seriesDir, { recursive: true });
  copyFileSync(r.fixture, filePath);

  const existing = await getLibraryFileByPath(filePath);
  if (existing !== null) {
    console.log(
      `e2e readable already present: series=${existing.seriesId} ` +
        `volume=${existing.volumeId} file=${existing.id}`,
    );
    return;
  }

  // series.quality_profile_id is a NOT NULL FK; first-run setup never happens
  // in the real-server job (the login-bypass user is inserted directly), so
  // make sure a profile exists.
  const qualityProfileId = await seedDefaultQualityProfile();

  const seriesId = await insertSeries({
    contentType: r.contentType,
    titleEnglish: r.seriesTitle,
    status: 'releasing',
    rootPath: seriesDir,
    qualityProfileId,
    monitoring: 'all',
    granularity: 'volume',
  });
  const volumeId = await insertVolume({ seriesId, number: 1, title: 'Volume 1' });
  const fileId = await insertLibraryFile({
    seriesId,
    volumeId,
    path: filePath,
    sizeBytes: statSync(filePath).size,
  });

  console.log(
    `Seeded e2e readable (${r.contentType}): series=${seriesId} volume=${volumeId} file=${fileId}`,
  );
}

/**
 * Seed a library group with one member series for the real-server groups flow
 * (apps/mobile/tests/e2e/library/groups-real.yaml).
 *
 * On a fresh e2e DB the ids are deterministic: group 1 ('Seed Group') and
 * series 3 ('Seed Grouped' — the readables above own series 1 and 2). The
 * member is a NEW metadata-only series rather than one of the readables:
 * grouped series leave the library root's UNGROUPED grid, which would break
 * the reader real-server flows' `grid-card-1`/`grid-card-2` taps.
 *
 * Idempotent: a present 'Seed Group' short-circuits the whole step.
 */
async function seedGroup(mediaRoot: string): Promise<void> {
  const existing = (await listGroups()).find((g) => g.name === 'Seed Group');
  if (existing !== undefined) {
    console.log(`e2e group already present: ${existing.name} (id=${existing.id})`);
    return;
  }

  const group = await createGroup('Seed Group', null);
  const qualityProfileId = await seedDefaultQualityProfile();
  const seriesId = await insertSeries({
    contentType: 'ebook',
    titleEnglish: 'Seed Grouped',
    status: 'releasing',
    rootPath: join(mediaRoot, 'books', 'Seed Grouped'),
    qualityProfileId,
    monitoring: 'all',
    granularity: 'volume',
  });
  await moveSeriesToGroup(seriesId, group.id);
  console.log(`Seeded e2e group: group=${group.id} member series=${seriesId}`);
}

/**
 * Seed a book series with two ebook member series for the real-server
 * book-series flow (apps/mobile/tests/e2e/system/book-series.yaml).
 *
 * Prerequisites: seedReadables + seedGroup must have run first so that
 * series 1 ('Seed Ebook', ebook, ungrouped) and series 3 ('Seed Grouped',
 * ebook, in group 1) both exist. On a fresh e2e DB the created ids are
 * deterministic: book_series id=1 ('Seed Book Series').
 *
 * The flow taps `book-series-row-1` at the library root (series 1 is
 * ungrouped, so it surfaces the collapse → row), opens the detail screen
 * (`book-series-detail-screen`), then navigates to series 1's SeriesOverview
 * via `owned-book-1` and asserts `part-of-series-row`.
 *
 * Idempotent: a present 'Seed Book Series' short-circuits the whole step.
 */
async function seedBookSeries(): Promise<void> {
  const existing = (await listBookSeries()).find((bs) => bs.name === 'Seed Book Series');
  if (existing !== undefined) {
    console.log(`e2e book series already present: ${existing.name} (id=${existing.id})`);
    return;
  }

  const bs = await createBookSeries({
    name: 'Seed Book Series',
    contentType: 'ebook',
    source: 'manual',
    description: 'Seeded for e2e testing.',
  });

  // series 1 = 'Seed Ebook' (ebook, ungrouped) — drives book-series-row-1 at library root.
  // series 3 = 'Seed Grouped' (ebook, in group 1) — second member for ≥2 requirement.
  await addMember(bs.id, 1, { position: 1, linkSource: 'manual' });
  await addMember(bs.id, 3, { position: 2, linkSource: 'manual' });

  // members 1 & 3 have no matching entry → they render as owned orphans (positions 1, 2).
  // 'Seed Missing Book' has no member → renders as the unowned/missing book.
  await replaceEntries(bs.id, [
    { position: 3, title: 'Seed Missing Book', externalRef: null, coverUrl: null },
  ]);

  console.log(`Seeded e2e book series: id=${bs.id} members=[1,3]`);
}

// ---------------------------------------------------------------------------
// Device-check seed: one series per reader path and per series shape the
// harness-only flows need. Seeded AFTER everything above, so the ids above
// stay put and these are deterministic on a fresh DB too:
//
//   series 4  'Seed PDF'        ebook, vol 3 / file 3 (sample.pdf, 2 pages)
//   series 5  'Seed Mobi'       ebook, vol 4 / file 4 (sample.mobi)
//   series 6  'Seed Audiobook'  audiobook, vol 5 / file 5 (sample-30s.mp3)
//   series 7  'Seed Manga'      manga by volume: vols 6, 7 (#1, #2) owned
//                               (files 6, 7, 3-page CBZ each); vol 8 (#3)
//                               missing with an in-progress download (40%,
//                               no torrent client needed: the watcher skips
//                               rows while no client is configured)
//   series 8  'Seed Chapters'   manga by chapter, no volumes: chapters 1, 2
//                               (ids 1, 2) owned as chapter files 8, 9
//   series 9  'Seed Mixed'      manga by volume: vol 9 (#1, holds chapter 1,
//                               id 3) owned as file 10; chapters 2, 3 (ids 4,
//                               5) loose, owned as chapter files 11, 12
//   series 10 'Seed Future'     manga, monitoring `future`: vol 10 (#1) owned
//                               (file 13), vols 11, 12 (#2, #3) missing, so
//                               the "Only new volumes are watched" banner shows
//
// Plus a member (non-admin) account: member@example.com / member-password-1234.
// Idempotent: a present 'Seed PDF' series short-circuits the whole step.
// ---------------------------------------------------------------------------

const MEMBER_EMAIL = 'member@example.com';
const MEMBER_PASSWORD = 'member-password-1234';

const FIXTURES = resolve(here, '../tests/fixtures/reader');

type SeriesShape = {
  title: string;
  contentType: 'ebook' | 'audiobook' | 'manga';
  granularity?: 'volume' | 'chapter';
  monitoring?: 'all' | 'future';
};

async function addSeries(mediaRoot: string, shape: SeriesShape) {
  const dir = join(mediaRoot, contentTypeSubdir(shape.contentType), shape.title);
  mkdirSync(dir, { recursive: true });
  const seriesId = await insertSeries({
    contentType: shape.contentType,
    titleEnglish: shape.title,
    status: 'releasing',
    rootPath: dir,
    qualityProfileId: await seedDefaultQualityProfile(),
    monitoring: shape.monitoring ?? 'all',
    granularity: shape.granularity ?? 'volume',
  });
  /** Copy a fixture into the series folder and register it. */
  const addFile = async (
    fixture: string,
    fileName: string,
    link: { volumeId?: number; chapterId?: number },
  ): Promise<number> => {
    const path = join(dir, fileName);
    copyFileSync(join(FIXTURES, fixture), path);
    return insertLibraryFile({ seriesId, ...link, path, sizeBytes: statSync(path).size });
  };
  return { seriesId, addFile };
}

async function seedDeviceChecks(mediaRoot: string): Promise<void> {
  if ((await listSeries()).some((s) => s.titleEnglish === 'Seed PDF')) {
    console.log('e2e device-check seed already present');
    return;
  }

  // One owned single-file book per remaining reader path.
  const singles: { shape: SeriesShape; fixture: string; ext: string }[] = [
    { shape: { title: 'Seed PDF', contentType: 'ebook' }, fixture: 'sample.pdf', ext: 'pdf' },
    { shape: { title: 'Seed Mobi', contentType: 'ebook' }, fixture: 'sample.mobi', ext: 'mobi' },
    {
      shape: { title: 'Seed Audiobook', contentType: 'audiobook' },
      fixture: 'sample-30s.mp3',
      ext: 'mp3',
    },
  ];
  for (const { shape, fixture, ext } of singles) {
    const { seriesId, addFile } = await addSeries(mediaRoot, shape);
    const volumeId = await insertVolume({ seriesId, number: 1, title: 'Volume 1' });
    await addFile(fixture, `${shape.title} - Volume 01.${ext}`, { volumeId });
  }

  // Multi-volume manga: two owned volumes, the third downloading.
  {
    const { seriesId, addFile } = await addSeries(mediaRoot, {
      title: 'Seed Manga',
      contentType: 'manga',
    });
    for (const n of [1, 2]) {
      const volumeId = await insertVolume({ seriesId, number: n, title: `Volume ${n}` });
      await addFile('sample.cbz', `Seed Manga - Volume 0${n}.cbz`, { volumeId });
    }
    await insertVolume({ seriesId, number: 3, title: 'Volume 3' });
    const releaseId = await insertRelease({
      seriesId,
      indexerId: await getOrCreateManualIndexer(),
      indexerGuid: 'e2e-seed-manga-v03',
      title: 'Seed Manga v03 (Digital)',
      link: 'magnet:?xt=urn:btih:5eed000000000000000000000000000000000003',
      targetKind: 'volume',
      targetLow: 3,
      sizeBytes: 50_000_000,
      publishedAt: new Date('2026-01-01T00:00:00Z'),
    });
    const downloadId = await insertDownload({
      releaseId,
      clientRef: '5eed000000000000000000000000000000000003',
      status: 'downloading',
    });
    await updateDownload(downloadId, { progress: 0.4, bytesDownloaded: 20_000_000 });
  }

  // Chapter files only.
  {
    const { seriesId, addFile } = await addSeries(mediaRoot, {
      title: 'Seed Chapters',
      contentType: 'manga',
      granularity: 'chapter',
    });
    for (const n of [1, 2]) {
      const chapterId = await insertChapter({ seriesId, numberText: String(n), numberSort: n });
      await addFile('sample.cbz', `Seed Chapters - Chapter 00${n}.cbz`, { chapterId });
    }
  }

  // Volumes and loose chapter files.
  {
    const { seriesId, addFile } = await addSeries(mediaRoot, {
      title: 'Seed Mixed',
      contentType: 'manga',
    });
    const volumeId = await insertVolume({ seriesId, number: 1, title: 'Volume 1' });
    await insertChapter({ seriesId, volumeId, numberText: '1', numberSort: 1 });
    await addFile('sample.cbz', 'Seed Mixed - Volume 01.cbz', { volumeId });
    for (const n of [2, 3]) {
      const chapterId = await insertChapter({ seriesId, numberText: String(n), numberSort: n });
      await addFile('sample.cbz', `Seed Mixed - Chapter 00${n}.cbz`, { chapterId });
    }
  }

  // Future monitoring with earlier volumes missing.
  {
    const { seriesId, addFile } = await addSeries(mediaRoot, {
      title: 'Seed Future',
      contentType: 'manga',
      monitoring: 'future',
    });
    for (const n of [1, 2, 3]) {
      const volumeId = await insertVolume({ seriesId, number: n, title: `Volume ${n}` });
      if (n === 1) await addFile('sample.cbz', 'Seed Future - Volume 01.cbz', { volumeId });
    }
  }

  if ((await getUserByUsername(MEMBER_EMAIL)) === null) {
    await insertUser({
      username: MEMBER_EMAIL,
      passwordHash: await hashPassword(MEMBER_PASSWORD),
      role: 'user',
      mustChangePassword: false,
    });
  }
  console.log('Seeded e2e device-check series 4-10 and the member account');
}

// ---------------------------------------------------------------------------
// Misfiled-volume seed for the real-server Move file flow
// (apps/mobile/tests/e2e/series/reroute-real.yaml). Seeded after the device
// checks, so on a fresh DB the ids are deterministic:
//
//   series 11 'Seed Misfiled'  manga by volume: vol 13 (#1) missing; vol 14
//                              (#2) owned by file 14, which is really volume 1
//                              (an import put it on the wrong number). Its
//                              name does not match the naming template, so a
//                              move to volume 1 renames it.
//
// Idempotent: a present 'Seed Misfiled' series short-circuits the step.
// ---------------------------------------------------------------------------

async function seedMisfiled(mediaRoot: string): Promise<void> {
  if ((await listSeries()).some((s) => s.titleEnglish === 'Seed Misfiled')) {
    console.log('e2e misfiled seed already present');
    return;
  }
  const { seriesId, addFile } = await addSeries(mediaRoot, {
    title: 'Seed Misfiled',
    contentType: 'manga',
  });
  await insertVolume({ seriesId, number: 1, title: 'Volume 1' });
  const volumeId = await insertVolume({ seriesId, number: 2, title: 'Volume 2' });
  const fileId = await addFile('sample.cbz', 'Seed Misfiled v01 (misfiled).cbz', { volumeId });
  console.log(`Seeded e2e misfiled volume: series=${seriesId} volume=${volumeId} file=${fileId}`);
}

// ---------------------------------------------------------------------------
// Hostile books for the mobile offline reader's script blocking
// (apps/mobile/tests/e2e/reader/offline-security-real.yaml). Seeded after the
// misfiled volume, so on a fresh DB:
//
//   series 12 'Seed Hostile EPUB'  ebook, EPUB2 with .html chapters and a
//                                  script that tries to read app files
//   series 13 'Seed Hostile MOBI'  ebook, MOBI with the same script
//
// Idempotent: a present 'Seed Hostile EPUB' series short-circuits the step.
// ---------------------------------------------------------------------------

async function seedHostileBooks(mediaRoot: string): Promise<void> {
  if ((await listSeries()).some((s) => s.titleEnglish === 'Seed Hostile EPUB')) {
    console.log('e2e hostile books already present');
    return;
  }
  for (const [title, fixture, ext] of [
    ['Seed Hostile EPUB', 'sample-hostile.epub', 'epub'],
    ['Seed Hostile MOBI', 'sample-hostile.mobi', 'mobi'],
  ] as const) {
    const { seriesId, addFile } = await addSeries(mediaRoot, { title, contentType: 'ebook' });
    const volumeId = await insertVolume({ seriesId, number: 1, title: 'Volume 1' });
    const fileId = await addFile(fixture, `${title} - Volume 01.${ext}`, { volumeId });
    console.log(`Seeded e2e hostile book: series=${seriesId} file=${fileId}`);
  }
}

// ---------------------------------------------------------------------------
// Untracked files for the mobile library import flows
// (apps/mobile/tests/e2e/library/import-real.yaml, tablet and foldable
// variants). Files only, no rows: the import scan finds them because nothing
// tracks them, and matches each to its seeded series locally ("add to Seed
// Ebook / Seed Comic", volume 2), so no metadata provider is called. The
// ebook is imported by the phone flow; the comic stays for the layout flows.
//
// Idempotent: an existing file is left alone.
// ---------------------------------------------------------------------------

async function seedImportCandidates(mediaRoot: string): Promise<void> {
  for (const [fixture, subdir, series, file] of [
    ['sample.epub', 'books', 'Seed Ebook', 'Seed Ebook - v02.epub'],
    ['sample.cbz', 'comics', 'Seed Comic', 'Seed Comic - v02.cbz'],
  ] as const) {
    const dir = join(mediaRoot, subdir, series);
    mkdirSync(dir, { recursive: true });
    copyFileSync(resolve(here, '../tests/fixtures/reader', fixture), join(dir, file));
  }
  console.log('Seeded e2e untracked import candidates (Seed Ebook v02, Seed Comic v02)');
}

// ---------------------------------------------------------------------------
// Opt-in bulk library for scroll/virtualization device checks. Set
// E2E_SEED_BULK=<n> to add n metadata-only series (no files, no volumes,
// no cover) after everything above, so the ids above stay put. Titles are
// "<NATO word> Bulk <0001..>", spread evenly over A-Z, e.g. "Whiskey Bulk
// 0001", so an A-Z jump has a known landing title. Off by default.
// ---------------------------------------------------------------------------

const BULK_WORDS = [
  'Alpha',
  'Bravo',
  'Charlie',
  'Delta',
  'Echo',
  'Foxtrot',
  'Golf',
  'Hotel',
  'India',
  'Juliet',
  'Kilo',
  'Lima',
  'Mike',
  'November',
  'Oscar',
  'Papa',
  'Quebec',
  'Romeo',
  'Sierra',
  'Tango',
  'Uniform',
  'Victor',
  'Whiskey',
  'Xray',
  'Yankee',
  'Zulu',
];

async function seedBulk(mediaRoot: string): Promise<void> {
  const raw = process.env.E2E_SEED_BULK;
  const n = raw === undefined ? 0 : Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return;
  if ((await listSeries()).some((s) => s.titleEnglish === 'Alpha Bulk 0001')) {
    console.log('e2e bulk library already present');
    return;
  }
  const qualityProfileId = await seedDefaultQualityProfile();
  const types = ['manga', 'comic', 'ebook'] as const;
  for (let i = 0; i < n; i++) {
    const word = BULK_WORDS[i % BULK_WORDS.length] as string;
    const title = `${word} Bulk ${String(Math.floor(i / BULK_WORDS.length) + 1).padStart(4, '0')}`;
    const contentType = types[i % types.length] as (typeof types)[number];
    await insertSeries({
      contentType,
      titleEnglish: title,
      status: 'releasing',
      rootPath: join(mediaRoot, contentTypeSubdir(contentType), title),
      qualityProfileId,
      monitoring: 'all',
      granularity: 'volume',
    });
  }
  console.log(`Seeded e2e bulk library: ${n} metadata-only series`);
}

async function main(): Promise<void> {
  const mediaRoot = process.env.BOOKKEEPRR_MEDIA_ROOT;
  if (mediaRoot === undefined || mediaRoot.length === 0) {
    throw new Error(
      'e2e-seed-readables: BOOKKEEPRR_MEDIA_ROOT must be set (and the server ' +
        'must run with the same value), or the reader path-safety guard will ' +
        'reject the seeded file.',
    );
  }
  for (const r of READABLES) {
    await seedOne(mediaRoot, r);
  }
  await seedGroup(mediaRoot);
  await seedBookSeries();
  await seedDeviceChecks(mediaRoot);
  await seedMisfiled(mediaRoot);
  await seedHostileBooks(mediaRoot);
  await seedImportCandidates(mediaRoot);
  await seedBulk(mediaRoot);
}

void main();
