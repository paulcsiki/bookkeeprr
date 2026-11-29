import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { downloads, type DownloadRow } from '@/server/db/schema';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
} from '@/server/integrations/suwayomi';
import {
  __resetQbtForTests,
  __setQbtFetcherForTests,
} from '@/server/integrations/qbittorrent/client';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { autoGrabSetting } from '@/server/db/settings/auto-grab';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { insertSeries, getSeries, deleteSeries, updateSeries } from '@/server/db/series';
import { insertChapter } from '@/server/db/chapters';
import { upsertReleaseByGuid, getRelease, markReleaseRejected } from '@/server/db/releases';
import { mapGrabErrorToHttp } from '@/app/api/_grab-helpers';
import { insertDownload, getDownload, updateDownload, listDownloads } from '@/server/db/downloads';
import { confirmLink, deleteLink } from '@/server/db/suwayomi-links';
import { listLibraryFilesBySeries } from '@/server/db/library-files';
import { enqueueJob } from '@/server/db/jobs';
import { runOnce } from '@/server/jobs/runner';
import { importDescriptor } from '@/server/jobs/kinds/import';
import { applyClientStatus, qbtWatchDescriptor } from '@/server/jobs/kinds/qbt-watch';
import { grabRelease } from '@/server/grabber';
import { grabSuwayomiRelease } from '@/server/grabber/suwayomi';
import { runAutoGrabForSeries } from '@/server/auto-grab/run';
import {
  __setDownloadClientForTests,
  getDownloadClient,
  type DownloadClient,
} from '@/server/download-clients';
import {
  __setPageFetchModeForTests,
  cappedCbzName,
  MAX_CBZ_NAME_BYTES,
} from '@/server/download-clients/suwayomi';
import { suwayomiStagingDir } from '@/server/download-clients/paths';
import { listImageEntries, readArchiveEntry } from '@/server/reader/formats/archive';
import * as notifications from '@/server/notifications';
import { releases as releasesTable } from '@/server/db/schema';

// ---------------------------------------------------------------- fake server

type QueueItem = { state: 'QUEUED' | 'DOWNLOADING' | 'ERROR'; progress: number; tries: number };

type Fake = {
  queue: Map<number, QueueItem>;
  downloaded: Set<number>;
  /** chapterId -> relative page URLs (FetchChapterPages). */
  pages: Map<number, string[]>;
  /** page URL path -> HTTP status override (e.g. 404). */
  pageStatus: Map<string, number>;
  cbz: Map<number, Uint8Array>;
  unreachable: boolean;
  ops: { op: string; variables: Record<string, unknown> }[];
  gets: string[];
  /** When set, the first page GET waits for it (holds one payload attempt open). */
  firstPageGate?: Promise<void>;
};

let fake: Fake;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pageBytes = (chapterId: number, n: number): Buffer =>
  Buffer.concat([PNG_MAGIC, Buffer.from(`chapter-${chapterId}-page-${n}`)]);

function res(
  status: number,
  body: Uint8Array | string,
  contentType = 'application/json',
): {
  ok: boolean;
  status: number;
  headers: { get(n: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
} {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => (n.toLowerCase() === 'content-type' ? contentType : null) },
    text: async () => new TextDecoder().decode(bytes),
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}

const opName = (q: string): string => /(?:query|mutation) (\w+)/.exec(q)?.[1] ?? '';
const json = (body: unknown) => res(200, JSON.stringify(body));

function queueBody() {
  return {
    state: 'STARTED',
    queue: [...fake.queue.entries()].map(([id, q], i) => ({
      position: i,
      progress: q.progress,
      state: q.state,
      tries: q.tries,
      chapter: { id, mangaId: 7, chapterNumber: 12, isDownloaded: false, pageCount: -1 },
      manga: { id: 7, title: 'Test Manga' },
    })),
  };
}

function installFake(): void {
  __setSuwayomiFetcherForTests(async (url, init) => {
    if (fake.unreachable) throw new Error('ECONNREFUSED');
    const path = new URL(url).pathname;
    if (init?.method === 'POST' && path === '/api/graphql') {
      const req = JSON.parse(init.body ?? '{}') as {
        query: string;
        variables: Record<string, unknown>;
      };
      const op = opName(req.query);
      fake.ops.push({ op, variables: req.variables });
      switch (op) {
        case 'DownloadQueue':
          return json({ data: { downloadStatus: queueBody() } });
        case 'ChaptersByIds': {
          const ids = req.variables.ids as number[];
          return json({
            data: {
              chapters: {
                nodes: ids.map((id) => ({
                  id,
                  mangaId: 7,
                  chapterNumber: 12,
                  isDownloaded: fake.downloaded.has(id),
                  pageCount: 3,
                })),
              },
            },
          });
        }
        case 'EnqueueChapter': {
          fake.queue.set(Number(req.variables.id), { state: 'QUEUED', progress: 0, tries: 0 });
          return json({ data: { enqueueChapterDownload: { downloadStatus: queueBody() } } });
        }
        case 'DequeueChapter': {
          fake.queue.delete(Number(req.variables.id));
          return json({ data: { dequeueChapterDownload: { downloadStatus: queueBody() } } });
        }
        case 'FetchChapterPages': {
          const id = Number(req.variables.chapterId);
          return json({
            data: {
              fetchChapterPages: {
                pages: fake.pages.get(id) ?? [],
                chapter: { id, mangaId: 7, sourceOrder: 1, pageCount: 3, isDownloaded: true },
              },
            },
          });
        }
        default:
          return json({ errors: [{ message: `unexpected op ${op}` }], data: null });
      }
    }
    fake.gets.push(path);
    if (fake.firstPageGate && /\/page\/\d+$/.test(path)) {
      const gate = fake.firstPageGate;
      fake.firstPageGate = undefined;
      await gate;
    }
    const status = fake.pageStatus.get(path);
    if (status) return res(status, 'Not Found', 'text/plain');
    const page = /\/api\/v1\/manga\/7\/chapter\/(\d+)\/page\/(\d+)$/.exec(path);
    if (page) return res(200, pageBytes(Number(page[1]), Number(page[2])), 'image/png');
    const cbz = /\/api\/v1\/chapter\/(\d+)\/download$/.exec(path);
    if (cbz && fake.cbz.has(Number(cbz[1]))) {
      return res(200, fake.cbz.get(Number(cbz[1]))!, 'application/zip');
    }
    return res(404, 'Not Found', 'text/plain');
  });
}

const pageUrls = (chapterId: number, n: number): string[] =>
  Array.from({ length: n }, (_, i) => `/api/v1/manga/7/chapter/${chapterId}/page/${i}`);

// ---------------------------------------------------------------- fixtures

let h: SeedHandle;
let tmp: string;
let seriesId: number;
let suwayomiIndexerId: number;
let releaseId: number;
const CH = 120; // Suwayomi chapter id for chapter 12

async function suwayomiRelease(chapterId: number, scanlator: string): Promise<number> {
  return upsertReleaseByGuid({
    indexerId: suwayomiIndexerId,
    indexerGuid: `suwayomi:7:${chapterId}`,
    seriesId,
    title: `Test Manga - Ch. 12 [${scanlator}]`,
    link: `suwayomi:7:${chapterId}`,
    targetKind: 'chapter',
    targetLow: 12,
    targetHigh: 12,
    groupName: scanlator,
    language: 'en',
    sizeBytes: 0,
    seeders: 0,
    leechers: 0,
    publishedAt: new Date(),
    score: -1000,
  });
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  tmp = mkdtempSync(join(tmpdir(), 'bk-suwa-dl-'));
  process.env.BOOKKEEPRR_MEDIA_ROOT = join(tmp, 'media');
  process.env.BOOKKEEPRR_DOWNLOADS_ROOT = join(tmp, 'downloads');
  process.env.BOOKKEEPRR_CONFIG_DIR = join(tmp, 'config');
  fake = {
    queue: new Map(),
    downloaded: new Set(),
    pages: new Map([[CH, pageUrls(CH, 3)]]),
    pageStatus: new Map(),
    cbz: new Map(),
    unreachable: false,
    ops: [],
    gets: [],
  };
  installFake();
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: 'http://suwayomi:4567',
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
  suwayomiIndexerId = await ensureSuwayomiIndexer();
  seriesId = await insertSeries({
    contentType: 'manga',
    status: 'releasing',
    rootPath: join(tmp, 'media', 'comics', 'Test Manga'),
    qualityProfileId: h.qpId,
    titleEnglish: 'Test Manga',
    granularity: 'chapter',
    monitoring: 'all',
  });
  await confirmLink(seriesId, {
    sourceId: '100',
    sourceName: 'Src',
    mangaId: 7,
    mangaTitle: 'Test Manga',
    mangaUrl: '/manga/7',
    thumbnailUrl: null,
    chapterCount: null,
  });
  await insertChapter({ seriesId, numberText: '12', numberSort: 12 });
  releaseId = await suwayomiRelease(CH, 'GroupA');
});

afterEach(() => {
  __resetSuwayomiForTests();
  __resetQbtForTests();
  __setPageFetchModeForTests(null);
  __setDownloadClientForTests('suwayomi', null);
  delete process.env.BOOKKEEPRR_MEDIA_ROOT;
  delete process.env.BOOKKEEPRR_DOWNLOADS_ROOT;
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  vi.restoreAllMocks();
  h.cleanup();
  rmSync(tmp, { recursive: true, force: true });
});

const watch = () => qbtWatchDescriptor.handler({}, 0);
const opsNamed = (op: string) => fake.ops.filter((o) => o.op === op);

async function suwayomiRow(status: DownloadRow['status'], ref = `7:${CH}`): Promise<number> {
  return insertDownload({ releaseId, client: 'suwayomi', clientRef: ref, status });
}

async function backdate(id: number, field: 'addedAt' | 'lastProgressAt', ms: number) {
  await getDb()
    .update(downloads)
    .set({ [field]: new Date(Date.now() - ms) })
    .where(eq(downloads.id, id));
}

// ---------------------------------------------------------------- 7z

function hasBinary(bin: string): boolean {
  try {
    execFileSync(bin, ['i'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const REAL_7Z = process.env.BOOKKEEPRR_7Z_BIN ?? '7z';
const HAVE_7Z = hasBinary(REAL_7Z);
/** zip(1) answers `-v`, not `i`; the stand-in test needs it on PATH. */
function hasZip(): boolean {
  try {
    execFileSync('zip', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const HAVE_ZIP = hasZip();
if (!HAVE_7Z) {
  console.warn(
    `[download-lifecycle] '${REAL_7Z}' not found: the real-7z happy path is skipped; ` +
      'the same scenario still runs against a zip(1)-backed stand-in.',
  );
}

/** `7z a -tzip ... <archive> <names...>` implemented with zip(1), for hosts without 7z. */
function zipShim(dir: string): string {
  const p = join(dir, 'fake7z.sh');
  writeFileSync(
    p,
    [
      '#!/bin/sh',
      '# usage: fake7z a -tzip [-switches...] <archive> <files...>',
      'shift',
      'while [ "${1#-}" != "$1" ]; do shift; done',
      'archive="$1"; shift',
      'exec zip -q -0 "$archive" "$@"',
      '',
    ].join('\n'),
  );
  chmodSync(p, 0o755);
  return p;
}

async function happyPath(): Promise<void> {
  const grabbed = await grabRelease(releaseId);
  expect(grabbed.ok).toBe(true);
  if (!grabbed.ok) return;
  const id = grabbed.result.downloadId;
  expect(grabbed.result.clientRef).toBe(`7:${CH}`);
  expect(opsNamed('EnqueueChapter')).toEqual([{ op: 'EnqueueChapter', variables: { id: CH } }]);

  await watch();
  expect((await getDownload(id))?.status).toBe('queued');

  fake.queue.set(CH, { state: 'DOWNLOADING', progress: 0.4, tries: 0 });
  await watch();
  const mid = await getDownload(id);
  expect(mid?.status).toBe('downloading');
  expect(mid?.progress).toBeCloseTo(0.4);

  // Finished chapters leave the queue; the downloaded flag says completed.
  fake.queue.delete(CH);
  fake.downloaded.add(CH);
  const r = await watch();
  expect(r.importsEnqueued).toBe(1);
  expect((await getDownload(id))?.status).toBe('completed');

  await runOnce(importDescriptor);
  const done = await getDownload(id);
  expect(done?.status).toBe('imported');

  const files = await listLibraryFilesBySeries(seriesId);
  expect(files).toHaveLength(1);
  const path = files[0]!.path;
  // Staged as `Test Manga - Ch. 12.cbz`; the importer renames it per the chapter template.
  expect(path).toBe(join(tmp, 'media', 'comics', 'Test Manga', 'Test Manga - c012 [GroupA].cbz'));
  expect(existsSync(path)).toBe(true);
  const entries = await listImageEntries(path);
  expect(entries).toEqual(['0001.png', '0002.png', '0003.png']);
  for (let i = 0; i < 3; i++) {
    const e = await readArchiveEntry(path, entries[i]!);
    expect(Buffer.from(e.buffer).equals(pageBytes(CH, i))).toBe(true);
  }
  expect(existsSync(suwayomiStagingDir(id))).toBe(false);
}

// ---------------------------------------------------------------- tests

describe('suwayomi download lifecycle', () => {
  it.skipIf(!HAVE_7Z)('happy path with real 7z: grab, watch, import Ch. 12.cbz', async () => {
    await happyPath();
  });

  it.skipIf(!HAVE_ZIP)('happy path with a zip(1) stand-in for 7z', async () => {
    const prev = process.env.BOOKKEEPRR_7Z_BIN;
    process.env.BOOKKEEPRR_7Z_BIN = zipShim(tmp);
    try {
      await happyPath();
    } finally {
      if (prev === undefined) delete process.env.BOOKKEEPRR_7Z_BIN;
      else process.env.BOOKKEEPRR_7Z_BIN = prev;
    }
  });

  it('grab sends the grabbed activity + notification path and never enqueues twice', async () => {
    const a = await grabRelease(releaseId);
    expect(a.ok).toBe(true);
    // Same ref again: already-grabbed (active duplicate), no second enqueue.
    const release = (await getRelease(releaseId))!;
    const series = (await getSeries(seriesId))!;
    const b = await grabSuwayomiRelease(release, series);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error.code).toBe('already-grabbed');
    expect(opsNamed('EnqueueChapter')).toHaveLength(1);
  });

  it('grab skips enqueue when the chapter is already downloaded or already queued', async () => {
    fake.downloaded.add(CH);
    const a = await grabRelease(releaseId);
    expect(a.ok).toBe(true);
    expect(opsNamed('EnqueueChapter')).toHaveLength(0);
    if (a.ok) {
      await watch();
      expect((await getDownload(a.result.downloadId))?.status).toBe('completed');
    }

    const other = await suwayomiRelease(121, 'GroupB');
    fake.queue.set(121, { state: 'QUEUED', progress: 0, tries: 0 });
    const b = await grabRelease(other);
    expect(b.ok).toBe(true);
    expect(opsNamed('EnqueueChapter')).toHaveLength(0);
  });

  it('grab returns not-configured when Suwayomi is off', async () => {
    await suwayomiSetting.set({ ...(await suwayomiSetting.get()), enabled: false });
    const r = await grabRelease(releaseId);
    expect(r).toMatchObject({ ok: false, error: { code: 'not-configured' } });
    expect(fake.ops).toHaveLength(0);
  });

  it('a queue ERROR item fails the row with the tries count', async () => {
    const id = await suwayomiRow('downloading');
    fake.queue.set(CH, { state: 'ERROR', progress: 0, tries: 3 });
    await watch();
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toBe('suwayomi download failed after 3 tries');
    // Dequeued so a later retry does not hit the already-queued block.
    expect(opsNamed('DequeueChapter')).toEqual([{ op: 'DequeueChapter', variables: { id: CH } }]);
    expect(fake.queue.has(CH)).toBe(false);
  });

  it('a failed row is retried on the same row: reset to queued and re-enqueued', async () => {
    const id = await suwayomiRow('downloading');
    await updateDownload(id, { status: 'failed', error: 'stalled-15m', progress: 0.4 });
    await backdate(id, 'addedAt', 60 * 60 * 1000);
    const r = await grabRelease(releaseId);
    expect(r).toMatchObject({ ok: true, result: { downloadId: id, clientRef: `7:${CH}` } });
    expect(opsNamed('EnqueueChapter')).toEqual([{ op: 'EnqueueChapter', variables: { id: CH } }]);
    const d = (await getDownload(id))!;
    expect(d.status).toBe('queued');
    expect(d.error).toBeNull();
    expect(d.progress).toBeNull();
    expect(d.completedAt).toBeNull();
    expect(Date.now() - d.addedAt.getTime()).toBeLessThan(60_000);
    expect(Date.now() - d.lastProgressAt!.getTime()).toBeLessThan(60_000);
    expect((await listDownloads()).filter((x) => x.client === 'suwayomi')).toHaveLength(1);
    // The retried row goes through the normal lifecycle again.
    fake.queue.set(CH, { state: 'DOWNLOADING', progress: 0.1, tries: 0 });
    await watch();
    expect((await getDownload(id))?.status).toBe('downloading');
  });

  it('a superseded row is retried too', async () => {
    const id = await suwayomiRow('superseded');
    const r = await grabRelease(releaseId);
    expect(r).toMatchObject({ ok: true, result: { downloadId: id } });
    expect((await getDownload(id))?.status).toBe('queued');
  });

  it('a permanently rejected release is not retried', async () => {
    const id = await suwayomiRow('failed');
    await markReleaseRejected(releaseId, 'unreadable-archive');
    const r = await grabRelease(releaseId);
    expect(r).toMatchObject({ ok: false, error: { code: 'duplicate-grab' } });
    expect(opsNamed('EnqueueChapter')).toHaveLength(0);
    expect((await getDownload(id))?.status).toBe('failed');
  });

  it('a forced grab revives the rejected release own failed row and clears the rejection', async () => {
    const id = await suwayomiRow('failed');
    await markReleaseRejected(releaseId, 'unreadable-archive');
    const r = await grabRelease(releaseId, undefined, { force: true });
    expect(r).toMatchObject({ ok: true, result: { downloadId: id } });
    expect(opsNamed('EnqueueChapter')).toHaveLength(1);
    expect((await getDownload(id))?.status).toBe('queued');
    expect((await getRelease(releaseId))?.rejectedAt).toBeNull();
  });

  it('torrents keep duplicate-grab for a failed row with the same hash', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    const hash = 'a'.repeat(40);
    const torrent = await upsertReleaseByGuid({
      indexerId: h.indexerId,
      indexerGuid: 'torrent-dup',
      seriesId,
      title: 'Test Manga v01',
      link: `magnet:?xt=urn:btih:${hash}`,
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 100,
      publishedAt: new Date(),
    });
    const id = await insertDownload({
      releaseId: torrent,
      client: 'qbittorrent',
      clientRef: hash,
      status: 'failed',
    });
    const r = await grabRelease(torrent);
    expect(r).toMatchObject({ ok: false, error: { code: 'duplicate-grab' } });
    expect((await getDownload(id))?.status).toBe('failed');
  });

  it('a long CJK title is cut so the CBZ name stays within 200 bytes', async () => {
    const long = '進撃の巨人'.repeat(40); // 600 bytes of UTF-8
    expect(Buffer.byteLength(long)).toBeGreaterThan(255);
    const name = cappedCbzName(long, '12');
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(MAX_CBZ_NAME_BYTES);
    expect(name.endsWith(' - Ch. 12.cbz')).toBe(true);
    expect(name.startsWith('進撃の巨人')).toBe(true);
    expect(name).not.toContain('\uFFFD');

    // End to end: the staged file can actually be written.
    await updateSeries(seriesId, { titleEnglish: long });
    __setPageFetchModeForTests('cbz');
    fake.cbz.set(CH, new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
    const id = await suwayomiRow('completed');
    const payload = await getDownloadClient('suwayomi').fetchPayload((await getDownload(id))!);
    expect(payload.kind).toBe('ready');
    if (payload.kind !== 'ready') return;
    expect(payload.files[0]!.name).toBe(name);
    expect(existsSync(join(payload.rootDir, name))).toBe(true);
    await payload.cleanup?.();
  });

  it('the not-configured hint points at the right client settings', async () => {
    const suwa = mapGrabErrorToHttp({
      code: 'not-configured',
      message: 'suwayomi not configured',
      client: 'suwayomi',
    });
    expect(await suwa.json()).toMatchObject({ hint: 'configure /settings/suwayomi' });
    const qbt = mapGrabErrorToHttp({
      code: 'not-configured',
      message: 'qbittorrent not configured',
    });
    expect(await qbt.json()).toMatchObject({ hint: 'configure /settings/download-clients' });
    await suwayomiSetting.set({ ...(await suwayomiSetting.get()), enabled: false });
    expect(await grabRelease(releaseId)).toMatchObject({
      ok: false,
      error: { code: 'not-configured', client: 'suwayomi' },
    });
  });

  it('a chapter neither queued nor downloaded fails after the 10-minute grace', async () => {
    const id = await suwayomiRow('downloading');
    await watch();
    expect((await getDownload(id))?.status).toBe('downloading');
    await backdate(id, 'addedAt', 11 * 60 * 1000);
    await watch();
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toBe('chapter missing from suwayomi queue');
  });

  // Review Focus 1
  it('Suwayomi unreachable during poll: its row is unchanged and a qBit row still progresses', async () => {
    await qbtConnectionSetting.set({
      host: 'x',
      port: 1,
      username: 'u',
      password: 'p',
      useHttps: false,
    });
    const torrentRelease = await upsertReleaseByGuid({
      indexerId: h.indexerId,
      indexerGuid: 'torrent-1',
      seriesId,
      title: 'Test Manga v01',
      link: 'magnet:?xt=urn:btih:abc123',
      targetKind: 'volume',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 100,
      publishedAt: new Date(),
    });
    const qbtId = await insertDownload({
      releaseId: torrentRelease,
      client: 'qbittorrent',
      clientRef: 'abc123',
      status: 'downloading',
    });
    __setQbtFetcherForTests(async (url) => {
      if (url.endsWith('/api/v2/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: { 'set-cookie': 'SID=abc' },
          text: async () => 'Ok.',
        };
      }
      return {
        ok: true,
        status: 200,
        headers: {},
        text: async () =>
          JSON.stringify([
            {
              hash: 'abc123',
              name: 'x',
              state: 'stalledUP',
              progress: 1,
              category: 'bookkeeprr-manga',
              tags: '',
              save_path: '/x',
              size: 100,
              completed: 100,
            },
          ]),
      };
    });
    const suwaId = await suwayomiRow('downloading');
    await updateDownload(suwaId, { progress: 0.3 });
    fake.unreachable = true;

    const r = await watch();
    expect((await getDownload(qbtId))?.status).toBe('completed');
    const s = await getDownload(suwaId);
    expect(s?.status).toBe('downloading');
    expect(s?.progress).toBeCloseTo(0.3);
    expect(r.errors).toEqual([expect.objectContaining({ client: 'suwayomi' })]);
  });

  // Review Focus 3
  it('page 3 of 5 failing fails the download, imports nothing and removes staging', async () => {
    fake.pages.set(CH, pageUrls(CH, 5));
    fake.pageStatus.set(`/api/v1/manga/7/chapter/${CH}/page/2`, 404);
    const id = await suwayomiRow('completed');
    await enqueueJob('import', { downloadId: id });
    await runOnce(importDescriptor);
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toMatch(/^suwayomi: page 3 of 5 failed: /);
    expect(await listLibraryFilesBySeries(seriesId)).toHaveLength(0);
    expect(existsSync(suwayomiStagingDir(id))).toBe(false);
    // Pages after the failing one are never fetched.
    expect(fake.gets.some((g) => g.endsWith('/page/3'))).toBe(false);
  });

  it('an empty page list fails the download and removes staging', async () => {
    fake.pages.set(CH, []);
    const id = await suwayomiRow('completed');
    await enqueueJob('import', { downloadId: id });
    await runOnce(importDescriptor);
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toBe('suwayomi: no pages');
    expect(await listLibraryFilesBySeries(seriesId)).toHaveLength(0);
    expect(existsSync(suwayomiStagingDir(id))).toBe(false);
  });

  // Review Focus 4
  it('a deleted series dequeues and fails the row with series-gone', async () => {
    const id = await suwayomiRow('downloading');
    fake.queue.set(CH, { state: 'DOWNLOADING', progress: 0.2, tries: 0 });
    await deleteSeries(seriesId);
    await watch();
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toBe('series-gone');
    expect(opsNamed('DequeueChapter')).toEqual([{ op: 'DequeueChapter', variables: { id: CH } }]);
    expect(fake.queue.has(CH)).toBe(false);
  });

  it('an unlinked series dequeues and fails the row with unlinked', async () => {
    const id = await suwayomiRow('queued');
    fake.queue.set(CH, { state: 'QUEUED', progress: 0, tries: 0 });
    await deleteLink(seriesId);
    await watch();
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toBe('unlinked');
    expect(opsNamed('DequeueChapter')).toHaveLength(1);
  });

  it('a re-linked series fails an in-flight download from the old manga with unlinked', async () => {
    const id = await suwayomiRow('downloading');
    fake.queue.set(CH, { state: 'DOWNLOADING', progress: 0.2, tries: 0 });
    await confirmLink(seriesId, {
      sourceId: '100',
      sourceName: 'Src',
      mangaId: 8,
      mangaTitle: 'The Right Manga',
      mangaUrl: '/manga/8',
      thumbnailUrl: null,
      chapterCount: null,
    });
    await watch();
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toBe('unlinked');
    expect(opsNamed('DequeueChapter')).toHaveLength(1);
  });

  it('grab refuses a release from a manga the series is no longer linked to', async () => {
    await confirmLink(seriesId, {
      sourceId: '100',
      sourceName: 'Src',
      mangaId: 8,
      mangaTitle: 'The Right Manga',
      mangaUrl: '/manga/8',
      thumbnailUrl: null,
      chapterCount: null,
    });
    const r = await grabRelease(releaseId);
    expect(r).toMatchObject({ ok: false, error: { code: 'suwayomi-not-linked' } });
    expect(fake.ops).toHaveLength(0);
    expect(await listDownloads()).toHaveLength(0);
    if (!r.ok) expect(mapGrabErrorToHttp(r.error).status).toBe(409);
  });

  it('grab refuses when the series has no confirmed link', async () => {
    await deleteLink(seriesId);
    const r = await grabRelease(releaseId);
    expect(r).toMatchObject({ ok: false, error: { code: 'suwayomi-not-linked' } });
    expect(fake.ops).toHaveLength(0);
  });

  it('grab refuses for a volume series excluded by the granularity choice', async () => {
    await updateSeries(seriesId, { granularity: 'volume' });
    const r = await grabRelease(releaseId);
    expect(r).toMatchObject({ ok: false, error: { code: 'suwayomi-not-linked' } });
    expect(fake.ops).toHaveLength(0);
  });

  it('a failed Suwayomi download backs its release off; auto-grab waits for the window', async () => {
    await autoGrabSetting.set({ dryRun: false, stallTimeoutMinutes: 30 });
    const id = await suwayomiRow('downloading');
    fake.queue.set(CH, { state: 'ERROR', progress: 0, tries: 3 });
    await watch();
    expect((await getDownload(id))?.status).toBe('failed');
    const rel = (await getRelease(releaseId))!;
    expect(rel.grabAttempts).toBe(1);
    expect(rel.grabFailedAt).not.toBeNull();

    await runAutoGrabForSeries((await getSeries(seriesId))!);
    expect(opsNamed('EnqueueChapter')).toHaveLength(0);
    expect((await getDownload(id))?.status).toBe('failed');
  });

  it('after the window it retries once, silently, and keeps the backoff count', async () => {
    await autoGrabSetting.set({ dryRun: false, stallTimeoutMinutes: 30 });
    const id = await suwayomiRow('downloading');
    await updateDownload(id, { status: 'failed', error: 'stalled-15m' });
    expect((await getRelease(releaseId))!.grabAttempts).toBe(1);
    await getDb()
      .update(releasesTable)
      .set({ grabFailedAt: new Date(Date.now() - 6 * 60_000) })
      .where(eq(releasesTable.id, releaseId));
    const notifySpy = vi.spyOn(notifications, 'notify');

    const r = await runAutoGrabForSeries((await getSeries(seriesId))!);
    expect(r.succeeded).toBe(1);
    expect((await getDownload(id))?.status).toBe('queued');
    expect(notifySpy.mock.calls.filter((c) => c[0].kind === 'grab-success')).toHaveLength(0);
    // A successful enqueue is not a successful download: the count stays, so a
    // second failure backs off longer.
    expect((await getRelease(releaseId))!.grabAttempts).toBe(1);
    await updateDownload(id, { status: 'failed', error: 'stalled-15m' });
    expect((await getRelease(releaseId))!.grabAttempts).toBe(2);
  });

  it('an import clears the backoff', async () => {
    const id = await suwayomiRow('downloading');
    await updateDownload(id, { status: 'failed', error: 'x' });
    expect((await getRelease(releaseId))!.grabAttempts).toBe(1);
    await updateDownload(id, { status: 'imported', importedAt: new Date() });
    const rel = (await getRelease(releaseId))!;
    expect(rel.grabAttempts).toBe(0);
    expect(rel.grabFailedAt).toBeNull();
  });

  it('a torrent download failing does not touch its release backoff (unchanged)', async () => {
    const tid = await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: 'f'.repeat(40),
    });
    await updateDownload(tid, { status: 'failed', error: 'stalled-5m' });
    expect((await getRelease(releaseId))!.grabAttempts).toBe(0);
  });

  it.skipIf(!HAVE_7Z)(
    'overlapping payload attempts for one download use separate staging dirs',
    async () => {
      const id = await suwayomiRow('completed');
      let release!: () => void;
      fake.firstPageGate = new Promise<void>((r) => (release = r));
      const client = getDownloadClient('suwayomi');
      const row = (await getDownload(id))!;
      const first = client.fetchPayload(row);
      while (fake.gets.length === 0) await new Promise((r) => setTimeout(r, 5));
      // A retry starts while the first attempt is still fetching pages.
      const second = await client.fetchPayload(row);
      release();
      const a = await first;
      expect(a.kind).toBe('ready');
      expect(second.kind).toBe('ready');
      if (a.kind !== 'ready' || second.kind !== 'ready') return;
      expect(a.rootDir).not.toBe(second.rootDir);
      expect(existsSync(join(a.rootDir, a.files[0]!.name))).toBe(true);
      await second.cleanup?.();
      expect(existsSync(join(a.rootDir, a.files[0]!.name))).toBe(true);
      await a.cleanup?.();
      expect(existsSync(suwayomiStagingDir(id))).toBe(false);
    },
  );

  // Review Focus 2
  it('two scanlators for ch 12 only ever produce one active download', async () => {
    await autoGrabSetting.set({ dryRun: false, stallTimeoutMinutes: 30 });
    await suwayomiRelease(121, 'GroupB');
    const series = (await getSeries(seriesId))!;
    const first = await runAutoGrabForSeries(series);
    expect(first.succeeded).toBe(1);
    const second = await runAutoGrabForSeries(series);
    expect(second.succeeded).toBe(0);
    const rows = (await listDownloads()).filter((d) => d.client === 'suwayomi');
    expect(rows).toHaveLength(1);
    expect(opsNamed('EnqueueChapter')).toHaveLength(1);
  });

  it('progress unchanged for 15 minutes fails stalled-15m and dequeues', async () => {
    const id = await suwayomiRow('downloading');
    await updateDownload(id, { progress: 0.4 });
    fake.queue.set(CH, { state: 'DOWNLOADING', progress: 0.4, tries: 0 });
    await backdate(id, 'lastProgressAt', 14 * 60 * 1000);
    await watch();
    expect((await getDownload(id))?.status).toBe('downloading');
    await backdate(id, 'lastProgressAt', 15 * 60 * 1000 + 1000);
    await watch();
    const d = await getDownload(id);
    expect(d?.status).toBe('failed');
    expect(d?.error).toBe('stalled-15m');
    expect(opsNamed('DequeueChapter')).toEqual([{ op: 'DequeueChapter', variables: { id: CH } }]);
  });

  it('remove ignores a chapter that is not in the queue', async () => {
    await getDownloadClient('suwayomi').remove(`7:${CH}`);
    expect(opsNamed('DequeueChapter')).toHaveLength(0);
  });

  it('CBZ mode passes the server CBZ straight through', async () => {
    __setPageFetchModeForTests('cbz');
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    fake.cbz.set(CH, bytes);
    const id = await suwayomiRow('completed');
    const payload = await getDownloadClient('suwayomi').fetchPayload((await getDownload(id))!);
    expect(payload.kind).toBe('ready');
    if (payload.kind !== 'ready') return;
    expect(payload.rootDir.startsWith(suwayomiStagingDir(id))).toBe(true);
    expect(payload.files).toEqual([{ name: 'Test Manga - Ch. 12.cbz', size: bytes.length }]);
    const onDisk = readFileSync(join(payload.rootDir, payload.files[0]!.name));
    expect(Buffer.from(onDisk).equals(Buffer.from(bytes))).toBe(true);
    expect(opsNamed('FetchChapterPages')).toHaveLength(0);
    expect(fake.gets).toEqual([`/api/v1/chapter/${CH}/download`]);
    await payload.cleanup?.();
    expect(existsSync(payload.rootDir)).toBe(false);
  });
});

describe('applyClientStatus with fractional progress (no byte counts)', () => {
  let removed: string[];
  beforeEach(() => {
    removed = [];
    const stub: DownloadClient = {
      kind: 'suwayomi',
      isConfigured: async () => true,
      poll: async () => [],
      remove: async (ref) => {
        removed.push(ref);
      },
      fetchPayload: async () => ({ kind: 'gone', reason: 'n/a' }),
    };
    __setDownloadClientForTests('suwayomi', stub);
  });
  const policy = { stallMs: 15 * 60 * 1000 };

  it('a progress increase writes progress and lastProgressAt', async () => {
    const id = await suwayomiRow('downloading');
    await updateDownload(id, { progress: 0.2 });
    await backdate(id, 'lastProgressAt', 10 * 60 * 1000);
    const before = (await getDownload(id))!;
    const out = await applyClientStatus(
      before,
      { ref: before.clientRef, status: 'downloading', progress: 0.5 },
      policy,
    );
    expect(out).toBe('unchanged');
    const after = (await getDownload(id))!;
    expect(after.progress).toBeCloseTo(0.5);
    expect(after.lastProgressAt!.getTime()).toBeGreaterThan(before.lastProgressAt!.getTime());
    expect(after.status).toBe('downloading');
  });

  it('progress unchanged for the stall window fails stalled-15m and removes', async () => {
    const id = await suwayomiRow('downloading');
    await updateDownload(id, { progress: 0.5 });
    await backdate(id, 'lastProgressAt', 15 * 60 * 1000);
    const d = (await getDownload(id))!;
    const out = await applyClientStatus(
      d,
      { ref: d.clientRef, status: 'downloading', progress: 0.5 },
      policy,
    );
    expect(out).toBe('changed');
    const after = (await getDownload(id))!;
    expect(after.status).toBe('failed');
    expect(after.error).toBe('stalled-15m');
    expect(removed).toEqual([d.clientRef]);
  });

  it('entering downloading records progress and restarts the stall clock', async () => {
    const id = await suwayomiRow('queued');
    await backdate(id, 'lastProgressAt', 60 * 60 * 1000);
    const d = (await getDownload(id))!;
    await applyClientStatus(d, { ref: d.clientRef, status: 'downloading', progress: 0.1 }, policy);
    const after = (await getDownload(id))!;
    expect(after.status).toBe('downloading');
    expect(after.progress).toBeCloseTo(0.1);
    expect(Date.now() - after.lastProgressAt!.getTime()).toBeLessThan(60_000);
  });
});
