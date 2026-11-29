import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { chapters, type DownloadRow, type SeriesRow } from '@/server/db/schema';
import { getRelease } from '@/server/db/releases';
import { getSeries } from '@/server/db/series';
import { getLink } from '@/server/db/suwayomi-links';
import { suwayomiSetting, isSuwayomiConfigured, toConnection } from '@/server/db/settings/suwayomi';
import {
  PAGE_FETCH_MODE,
  dequeueChapter,
  fetchBinary,
  fetchBinaryWithType,
  getChapterPages,
  getChaptersByIds,
  getDownloadQueue,
  type SuwayomiConnection,
} from '@/server/integrations/suwayomi';
import { logger } from '@/server/logger';
import { suwayomiStagingDir } from './paths';
import type { ClientStatus, DownloadClient, Payload } from './types';

const execFileAsync = promisify(execFile);

/** A Suwayomi download's `client_ref`: `<mangaId>:<chapterId>`. */
export type SuwayomiRef = { mangaId: number; chapterId: number };

export function parseSuwayomiRef(ref: string): SuwayomiRef | null {
  const m = /^(\d+):(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return { mangaId: Number(m[1]), chapterId: Number(m[2]) };
}

/** `suwayomi:<mangaId>:<chapterId>` release link -> ref, or null when malformed. */
export function suwayomiRefFromLink(link: string): SuwayomiRef | null {
  const m = /^suwayomi:(\d+):(\d+)$/.exec(link.trim());
  if (!m) return null;
  return { mangaId: Number(m[1]), chapterId: Number(m[2]) };
}

export const formatSuwayomiRef = (r: SuwayomiRef): string => `${r.mangaId}:${r.chapterId}`;

let pageFetchMode: 'pages' | 'cbz' = PAGE_FETCH_MODE;
/** Test-only: force the payload path (`null` restores PAGE_FETCH_MODE). */
export function __setPageFetchModeForTests(mode: 'pages' | 'cbz' | null): void {
  pageFetchMode = mode ?? PAGE_FETCH_MODE;
}

async function requireConn(): Promise<SuwayomiConnection> {
  const cfg = await suwayomiSetting.get();
  if (!isSuwayomiConfigured(cfg)) throw new Error('suwayomi not configured');
  return toConnection(cfg);
}

/** Why a row can no longer be fetched (series deleted / link not confirmed), or null. */
async function goneReason(d: DownloadRow): Promise<'series-gone' | 'unlinked' | null> {
  const release = await getRelease(d.releaseId);
  if (!release || release.seriesId === null) return 'series-gone';
  const series = await getSeries(release.seriesId);
  if (!series) return 'series-gone';
  const link = await getLink(series.id);
  if (!link || link.status !== 'confirmed') return 'unlinked';
  // Re-linked to another manga: the old manga's chapters are not wanted.
  const ref = parseSuwayomiRef(d.clientRef);
  if (ref && ref.mangaId !== link.mangaId) return 'unlinked';
  return null;
}

const CONTENT_TYPE_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/jxl': 'jxl',
};
const KNOWN_EXT = new Set(Object.values(CONTENT_TYPE_EXT));

/** Page file extension: Content-Type, then the URL path, then the magic bytes. */
export function pageExtension(contentType: string | null, url: string, bytes: Uint8Array): string {
  const ct = contentType?.split(';')[0]?.trim().toLowerCase();
  if (ct && CONTENT_TYPE_EXT[ct]) return CONTENT_TYPE_EXT[ct]!;
  try {
    const e = extname(new URL(url).pathname).replace(/^\./, '').toLowerCase();
    if (e === 'jpeg') return 'jpg';
    if (KNOWN_EXT.has(e)) return e;
  } catch {
    // not a URL: fall through
  }
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return 'jpg';
}

/** Replace characters that are unsafe in a file name on common filesystems. */
export function safeFileName(s: string): string {
  const out = Array.from(s, (ch) => (ch.charCodeAt(0) < 0x20 ? '_' : ch))
    .join('')
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  return out.length > 0 ? out : 'untitled';
}

function seriesDisplayTitle(s: SeriesRow): string {
  return s.titleEnglish ?? s.titleRomaji ?? s.titleNative ?? `Series ${s.id}`;
}

/** `<series> - Ch. <numberText>.cbz` for the download's release (renamed by the importer). */
async function cbzName(d: DownloadRow): Promise<string> {
  const release = await getRelease(d.releaseId);
  const series = release?.seriesId != null ? await getSeries(release.seriesId) : null;
  const title = series ? seriesDisplayTitle(series) : (release?.title ?? `Download ${d.id}`);
  let numberText = release?.targetLow != null ? String(release.targetLow) : '?';
  if (series && release?.targetLow != null) {
    const [row] = await getDb()
      .select({ numberText: chapters.numberText })
      .from(chapters)
      .where(and(eq(chapters.seriesId, series.id), eq(chapters.numberSort, release.targetLow)))
      .limit(1);
    if (row) numberText = row.numberText;
  }
  return cappedCbzName(title, numberText);
}

/** Longest file name we produce, in bytes (filesystems cap names at 255 bytes). */
export const MAX_CBZ_NAME_BYTES = 200;

/**
 * `<title> - Ch. <numberText>.cbz`, sanitised, with the title cut (on code
 * point boundaries) so the whole name stays within MAX_CBZ_NAME_BYTES.
 */
export function cappedCbzName(title: string, numberText: string): string {
  const tail = ` - Ch. ${Array.from(safeFileName(numberText)).slice(0, 20).join('')}.cbz`;
  const budget = MAX_CBZ_NAME_BYTES - Buffer.byteLength(tail);
  const chars = Array.from(safeFileName(title));
  let head = '';
  let used = 0;
  for (const ch of chars) {
    const n = Buffer.byteLength(ch);
    if (used + n > budget) break;
    head += ch;
    used += n;
  }
  return `${head.trim() || 'untitled'}${tail}`;
}

async function packPages(pagesDir: string, names: string[], archive: string): Promise<void> {
  const bin = process.env.BOOKKEEPRR_7Z_BIN ?? '7z';
  // execFile, no shell: page names are passed explicitly (flat entries, page order).
  await execFileAsync(bin, ['a', '-tzip', '-mx=0', '-y', archive, ...names], {
    cwd: pagesDir,
    maxBuffer: 16 * 1024 * 1024,
  });
}

export const suwayomiClient: DownloadClient = {
  kind: 'suwayomi',

  async isConfigured() {
    return isSuwayomiConfigured(await suwayomiSetting.get());
  },

  async poll(downloads) {
    const log = logger().child({ component: 'suwayomi_client' });
    const conn = await requireConn();
    // One queue read for every row. Throws when Suwayomi is unreachable, which
    // leaves every row's status as it is this tick.
    const queue = await getDownloadQueue(conn);
    const inQueue = new Map(queue.map((q) => [q.chapterId, q]));

    const out: ClientStatus[] = [];
    const needDownloaded: { ref: string; chapterId: number }[] = [];
    for (const d of downloads) {
      const ref = parseSuwayomiRef(d.clientRef);
      if (!ref) {
        out.push({ ref: d.clientRef, status: 'failed', error: 'malformed suwayomi ref' });
        continue;
      }
      const gone = await goneReason(d);
      if (gone) {
        if (inQueue.has(ref.chapterId)) {
          try {
            await dequeueChapter(conn, ref.chapterId);
          } catch (err) {
            log.warn(
              { err: (err as Error).message, downloadId: d.id },
              'dequeue of orphaned suwayomi download failed; failing it anyway',
            );
          }
        }
        out.push({ ref: d.clientRef, status: 'failed', error: gone });
        continue;
      }
      const q = inQueue.get(ref.chapterId);
      if (q && q.state === 'queued') {
        out.push({ ref: d.clientRef, status: 'queued', progress: q.progress });
      } else if (q && q.state === 'downloading') {
        out.push({ ref: d.clientRef, status: 'downloading', progress: q.progress });
      } else if (q && q.state === 'error') {
        // Suwayomi exposes no error text for a failed queue item, only `tries`.
        // Dequeue it (best-effort) so a later retry enqueues cleanly instead of
        // hitting the ~30 s already-queued block.
        try {
          await dequeueChapter(conn, ref.chapterId);
        } catch (err) {
          log.warn(
            { err: (err as Error).message, downloadId: d.id },
            'dequeue of errored suwayomi item failed; failing it anyway',
          );
        }
        const tries = q.tries != null ? ` after ${q.tries} tries` : '';
        out.push({ ref: d.clientRef, status: 'failed', error: `suwayomi download failed${tries}` });
      } else {
        // Finished items leave the queue: the chapter's downloaded flag decides.
        needDownloaded.push({ ref: d.clientRef, chapterId: ref.chapterId });
      }
    }

    if (needDownloaded.length > 0) {
      const ids = [...new Set(needDownloaded.map((n) => n.chapterId))];
      const flags = new Map(
        (await getChaptersByIds(conn, ids)).map((c) => [c.chapterId, c.isDownloaded]),
      );
      for (const n of needDownloaded) {
        out.push(
          flags.get(n.chapterId)
            ? { ref: n.ref, status: 'completed', progress: 1 }
            : { ref: n.ref, status: 'missing' },
        );
      }
    }
    return out;
  },

  async remove(ref) {
    const parsed = parseSuwayomiRef(ref);
    if (!parsed) return;
    const conn = await requireConn();
    // Only dequeue what is still queued: dequeueing anything else blocks ~30 s
    // server-side and then errors. "Not in queue" means nothing to remove.
    const queue = await getDownloadQueue(conn);
    if (!queue.some((q) => q.chapterId === parsed.chapterId)) return;
    await dequeueChapter(conn, parsed.chapterId);
  },

  async fetchPayload(download): Promise<Payload> {
    const ref = parseSuwayomiRef(download.clientRef);
    if (!ref) throw new Error(`suwayomi: malformed ref ${download.clientRef}`);
    const conn = await requireConn();
    // A unique dir per attempt: an attempt that outlived its job timeout may
    // still be running when the retry starts, and neither may delete the
    // other's pages or archive. Cleanup removes only this attempt's dir (and
    // the per-download root once it is empty).
    const base = suwayomiStagingDir(download.id);
    await mkdir(base, { recursive: true });
    const staging = await mkdtemp(join(base, 'attempt-'));
    const cleanup = async (): Promise<void> => {
      await rm(staging, { recursive: true, force: true });
      await rmdir(base).catch(() => {});
    };
    try {
      const name = await cbzName(download);
      const archive = join(staging, name);

      if (pageFetchMode === 'cbz') {
        // Fallback path: Suwayomi streams a CBZ of the downloaded chapter.
        const bytes = await fetchBinary(conn, `/api/v1/chapter/${ref.chapterId}/download`);
        await writeFile(archive, bytes);
      } else {
        const pages = await getChapterPages(conn, ref.chapterId);
        if (pages.length === 0) throw new Error('suwayomi: no pages');
        const pagesDir = join(staging, 'pages');
        await mkdir(pagesDir, { recursive: true });
        const names: string[] = [];
        for (let i = 0; i < pages.length; i++) {
          const url = pages[i]!;
          let got: { bytes: Uint8Array; contentType: string | null };
          try {
            got = await fetchBinaryWithType(conn, url);
            if (got.bytes.length === 0) throw new Error('empty response');
          } catch (err) {
            throw new Error(
              `suwayomi: page ${i + 1} of ${pages.length} failed: ${(err as Error).message}`,
              { cause: err },
            );
          }
          const file = `${String(i + 1).padStart(4, '0')}.${pageExtension(got.contentType, url, got.bytes)}`;
          await writeFile(join(pagesDir, file), got.bytes);
          names.push(file);
        }
        await packPages(pagesDir, names, archive);
        await rm(pagesDir, { recursive: true, force: true });
      }

      const size = (await stat(archive)).size;
      return { kind: 'ready', rootDir: staging, files: [{ name, size }], cleanup };
    } catch (err) {
      await cleanup().catch(() => {});
      throw err;
    }
  },
};
