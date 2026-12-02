// Real offline download of a readable's constituent files to device storage.
//
// The serving routes expose EXTRACTED artifacts, not the raw archives, so we
// download exactly what the readers load at runtime:
//   - comics:    each rendered page image (`/api/reader/comics/<fileId>/page/<n>`)
//   - pdf:       the whole file (`/api/reader/pdf/<fileId>`)
//   - mobi/azw3: the whole file (`/api/reader/ebook/<fileId>/download`) — foliate
//               renders it client-side from the raw bytes, exactly like pdf.
//   - audio:     each track file (`/api/reader/audio/<fileId>`)
//   - epub:      every entry of the archive, listed by
//               `/api/reader/epub/<fileId>/entries` and fetched one by one from
//               the resource route into `epub/<entry path>`, so the unchanged
//               EPUB reader loads `file://…/<opfDir>/<href>` and relative CSS,
//               images and fonts resolve natively (no unzip on the device).
//
// Every request carries the session bearer. Files land under
// `<DocumentDir>/reader/<safe-readableKey>/…`. A small per-readable JSON
// (`offline.json`) records the type + localPaths so the reader can resolve the
// offline copy on a later cold start.
//
// `react-native-blob-util` is the file-I/O backend (a native module); it is
// MOCKED in jest (`tests/mocks/blob-util.ts`). The orchestration here is the
// unit-tested surface — the actual bytes-to-disk is device/CI-verified.

import { isServerAssetUri } from '@/api/asset';
import ReactNativeBlobUtil, { type ReactNativeBlobUtilConfig } from 'react-native-blob-util';
import { Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  parseReadableKey,
  ReaderManifest as ReaderManifestSchema,
  type ReaderLocator,
  type ReaderManifest,
} from '@/api/schemas';
import { epubEntryPath } from '@bookkeeprr/logic';
import { progressAfterCommit } from './loc';
import {
  EPUB_CSP_META,
  documentRoot,
  documentText,
  insertEpubCsp,
  patchDocumentBase64,
  epubPlaceholderXhtml,
  IMAGE_PAGE,
  svgWrapperPath,
  svgWrapperXhtml,
} from './epub-csp';

export { EPUB_CSP_META, insertEpubCsp };
import { currentBearer, getLiveCreds } from '@/auth/live-session';
import { refreshSession } from '@/auth/session-refresh';
import { downloadsRoot } from '@/state/downloadsOwner';

const fs = ReactNativeBlobUtil.fs;

/** Root under DocumentDir where the current account's offline readables live (MP7-5). */
function offlineRoot(): string {
  return downloadsRoot();
}

// ---------------------------------------------------------------------------
// Container-independent path helpers
//
// iOS app-data containers change their UUID on every app install/update.
// A path stored as `/var/mobile/Containers/.../OLD-UUID/Documents/reader/...`
// becomes invalid after an update. Storing RELATIVE paths (relative to
// fs.dirs.DocumentDir, e.g. `reader/<key>/page-0`) and resolving them at
// read time against the CURRENT DocumentDir makes downloads survive updates.
//
// OfflineManifest.localPaths and .coverPath store relative paths from this
// point forward. Legacy sidecars (absolute paths) are migrated on first read.
// ---------------------------------------------------------------------------

/**
 * Stable app-relative subtrees that survive iOS container UUID rotation.
 * When an absolute path contains one of these as a segment, everything from
 * the marker onward is the container-independent relative path.
 *
 *   reader/<key>/...  — offline readable files (comics, pdf, audio, ebook)
 *   profile/...       — cached profile avatar
 */
const KNOWN_RELATIVE_ROOTS = ['reader/', 'profile/'] as const;

/**
 * Convert an absolute file path to one relative to the current DocumentDir.
 * If the path is already relative (doesn't start with '/'), it is returned
 * as-is. Robust to path changes caused by iOS container UUID rotation:
 * any known stable root (`reader/` or `profile/`) is found in the path and
 * everything from that root onward is kept, regardless of the UUID prefix.
 */

/**
 * The download's Authorization header, read afresh each time a request is
 * made (the getter), so a token refresh during a long download or before a
 * resume is picked up instead of the token the download started with (MR-5).
 */
export function liveAuthHeaders(serverUrl: string, token: string): Record<string, string> {
  const headers: Record<string, string> = {};
  Object.defineProperty(headers, 'Authorization', {
    enumerable: true,
    get: () => `Bearer ${currentBearer(serverUrl, token)}`,
  });
  return headers;
}

/**
 * Renew the signed-in session's token after a download request got a 401
 * (ML6-1): a token that expired but can be refreshed must not stop the
 * download with "Sign in again". True when there is now a fresh token for
 * `serverUrl` (the headers read it through their getter).
 */
async function renewBearer(serverUrl: string): Promise<boolean> {
  const live = getLiveCreds();
  if (live === null || live.serverUrl !== serverUrl) return false;
  const r = await refreshSession(live);
  return r.kind === 'ok';
}

/** A fetch failure that was the server's 401 (`download failed: 401 for ...`). */
function isUnauthorized(err: unknown): boolean {
  return err instanceof Error && /failed: 401\b/.test(err.message);
}

/** `fetchFile` that renews the token once on a 401 and tries again. */
export function withTokenRenewal(fetchFile: FetchFile, serverUrl: string): FetchFile {
  return async (url, headers, savePath, onBytes, onTask) => {
    try {
      return await fetchFile(url, headers, savePath, onBytes, onTask);
    } catch (err) {
      if (!isUnauthorized(err) || !(await renewBearer(serverUrl))) throw err;
      return fetchFile(url, headers, savePath, onBytes, onTask);
    }
  };
}

export function toRelative(absPath: string): string {
  if (!absPath.startsWith('/')) return absPath; // already relative
  // Fast path: strip current DocumentDir prefix.
  const docDir = fs.dirs.DocumentDir;
  const prefix = docDir.endsWith('/') ? docDir : `${docDir}/`;
  if (absPath.startsWith(prefix)) return absPath.slice(prefix.length);
  // Fallback for OLD container UUID: find the earliest occurrence of any
  // known stable root marker and keep everything from that root onward.
  // This makes `reader/<key>/...` AND `profile/...` losslessly migrate even
  // after an iOS install that rotated the app-container UUID.
  let earliest = -1;
  for (const root of KNOWN_RELATIVE_ROOTS) {
    const idx = absPath.indexOf(`/${root}`);
    if (idx !== -1 && (earliest === -1 || idx < earliest)) earliest = idx;
  }
  if (earliest !== -1) return absPath.slice(earliest + 1); // skip the leading '/'
  // Last resort: return the basename component; better than a dead absolute path.
  return absPath.replace(/^.*\//, '');
}

/**
 * Resolve a stored (relative) path to an absolute path under the CURRENT
 * DocumentDir. Idempotent: if the stored value is already under the current
 * DocumentDir, it is returned unchanged.
 */
export function resolveOffline(storedPath: string): string {
  if (!storedPath.startsWith('/')) {
    // Relative path → prepend current DocumentDir.
    return `${fs.dirs.DocumentDir}/${storedPath}`;
  }
  // Already absolute — accept if it starts with the current DocumentDir
  // (same-session path), otherwise migrate to relative and re-resolve.
  const docDir = fs.dirs.DocumentDir;
  if (storedPath.startsWith(docDir)) return storedPath;
  // Old UUID absolute path: convert to relative then resolve.
  return resolveOffline(toRelative(storedPath));
}

/** A filesystem-safe segment for a readableKey (`page:file:42` → `page_file_42`). */
export function safeKey(readableKey: string): string {
  return readableKey.replace(/[^A-Za-z0-9._-]+/g, '_');
}

/** The on-device directory holding a readable's offline files. */
export function localReadableDir(readableKey: string): string {
  return `${offlineRoot()}/${safeKey(readableKey)}`;
}

/** Path of the small JSON sidecar describing a readable's offline layout. */
export function offlineManifestPath(readableKey: string): string {
  return `${localReadableDir(readableKey)}/offline.json`;
}

/**
 * Path of the stored reader manifest for an offline copy. The reader opens a
 * downloaded readable from it when the manifest query can't reach the server.
 */
export function readerManifestPath(readableKey: string): string {
  return `${localReadableDir(readableKey)}/reader-manifest.json`;
}

/** Store a readable's reader manifest next to its offline files (best-effort). */
export async function writeStoredReaderManifest(manifest: ReaderManifest): Promise<void> {
  try {
    await fs.writeFile(readerManifestPath(manifest.readableKey), JSON.stringify(manifest), 'utf8');
  } catch {
    /* best-effort: the reader then needs the network for this copy */
  }
}

/** The stored reader manifest for a readable, or null when absent / invalid. */
export async function readStoredReaderManifest(
  readableKey: string,
): Promise<ReaderManifest | null> {
  try {
    const path = readerManifestPath(readableKey);
    if (!(await fs.exists(path))) return null;
    const parsed = ReaderManifestSchema.safeParse(JSON.parse(await fs.readFile(path, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Mirror a committed reading position into the stored manifest, so reopening
 * the offline copy resumes where it was left (a finish reopens at the start,
 * like the server). No-op when the readable has no stored manifest or its
 * download is gone (no offline.json).
 */
export async function updateStoredReaderProgress(
  readableKey: string,
  position: number,
  locator: ReaderLocator,
): Promise<void> {
  const stored = await readStoredReaderManifest(readableKey);
  if (!stored) return;
  // The copy may have been removed while reading; writing now would recreate
  // its folder. Only write while its offline.json is still there.
  if (!(await fs.exists(offlineManifestPath(readableKey)).catch(() => false))) return;
  await writeStoredReaderManifest({
    ...stored,
    progress: progressAfterCommit(stored.progress, position, locator),
  });
}

/** Every stored reader manifest on disk (for opening a paged volume by volume id). */
export async function listStoredReaderManifests(): Promise<ReaderManifest[]> {
  let dirs: string[];
  try {
    dirs = (await fs.ls(offlineRoot())) ?? [];
  } catch {
    return [];
  }
  const out: ReaderManifest[] = [];
  for (const dir of dirs) {
    if (dir.startsWith('_')) continue;
    try {
      const path = `${offlineRoot()}/${dir}/reader-manifest.json`;
      if (!(await fs.exists(path))) continue;
      const parsed = ReaderManifestSchema.safeParse(JSON.parse(await fs.readFile(path, 'utf8')));
      if (parsed.success) out.push(parsed.data);
    } catch {
      /* skip unreadable entries */
    }
  }
  return out;
}

/** The persisted sidecar shape, used by the reader to resolve a local copy. */
export interface OfflineManifest {
  type: 'comics' | 'pdf' | 'audio' | 'ebook' | 'epub';
  /** epub: one entry, the unpacked `reader/<key>/epub` directory. */
  localPaths: string[];
  pageCount?: number;
  trackCount?: number;
  /** epub: how many archive entries were saved, and their total bytes. */
  entryCount?: number;
  totalBytes?: number;
  /** epub: spine pages saved as a placeholder (read from the server online). */
  skippedEntries?: string[];
  /** On-device path of the cached cover image, when one was downloaded. */
  coverPath?: string;
  /** The source cover URL (kept as a fallback if the local copy is missing). */
  coverUrl?: string | null;
  /** Title captured at download time, so the Downloads list reads offline. */
  title?: string;
  /** Mobile content-type captured at download time (for the row pill). */
  contentType?: string;
  /** Series display name captured at download time, so the Downloads manager can
   * group + label volumes without a live library join. */
  seriesName?: string;
  /** Volume identifier label (e.g. "Vol. 3" or "Vol. 1.5") captured at download
   * time, so the Downloads manager can show which volume is downloaded instead of
   * repeating the series name. */
  volumeLabel?: string;
  /** Series + volume this readable belongs to — lets the Downloads manager group
   * volumes under their series. */
  seriesId?: number;
  volumeId?: number;
  /** Epoch ms when this copy was downloaded — drives the 30-day expiry sweep. */
  downloadedAt?: number;
}

export type DownloadResult =
  | {
      ok: true;
      localPaths: string[];
      /** EPUB: spine pages that couldn't be prepared offline (read online). */
      skipped?: string[];
    }
  | { ok: false; reason: string };

export interface DownloadArgs {
  manifest: ReaderManifest;
  serverUrl: string;
  token: string;
  /**
   * Cover image URL to cache for offline display. May be SERVER-relative
   * (`/api/...`, fetched with the bearer + serverUrl prefix) or an absolute
   * external CDN URL (`http(s)://…`, fetched with NO auth header).
   */
  coverUrl?: string | null;
  /** Title to persist in the sidecar so the Downloads list reads offline. */
  title?: string;
  /** Mobile content-type to persist for the Downloads row pill. */
  contentType?: string;
  /** Series display name to persist so the Downloads list groups + labels offline. */
  seriesName?: string;
  /** Volume identifier label (e.g. "Vol. 3") to persist so the Downloads list shows
   * which volume is downloaded rather than repeating the series name. */
  volumeLabel?: string;
  /** Aggregate progress callback: `pct` 0..100, `bytes` summed across files. */
  onProgress?: (pct: number, bytes: number) => void;
  /** Injectable JSON fetch (the EPUB entries list). Defaults to global fetch. */
  fetchJson?: FetchJson;
  /**
   * Injectable per-file fetch — fetch `url` (with `headers`) to `savePath`,
   * reporting per-file byte progress. Defaults to the rnbu-backed downloader.
   * Injecting it keeps the orchestration testable without the native module.
   */
  fetchFile?: FetchFile;
  /**
   * Optional cancel-registrar. Called with the current per-file native task's
   * `.cancel()` each time a new file fetch starts, so the orchestrator can stop
   * an in-flight transfer (e.g. on app background) instead of letting iOS
   * silently restart the suspended transfer from 0. Forwarded to `fetchFile`.
   */
  onTask?: OnTask;
}

/**
 * Optional hook to register the underlying native task's cancel function so the
 * orchestrator can proactively cancel an in-flight transfer (e.g. on app
 * background, where iOS otherwise restarts the suspended NSURLSession from 0).
 * Called with the current task's `.cancel()` each time a new native fetch
 * starts; pass `undefined`/no-op when not needed (keeps every call site optional).
 */
export type OnTask = (cancel: () => void) => void;

/** Fetch one file to a path, reporting bytes received so far for THIS file. */
export type FetchFile = (
  url: string,
  headers: Record<string, string>,
  savePath: string,
  onBytes: (received: number, total: number) => void,
  onTask?: OnTask,
) => Promise<string>;

/**
 * Per-file native timeout (ms). A suspended/dead connection (e.g. the app was
 * backgrounded mid-download → the native fetch is suspended) must REJECT rather
 * than hang forever — rnbu's native `timeout` fires even while JS is paused,
 * whereas a JS setTimeout would not. The orchestrator (`readerDownloadsStore`)
 * then resumes the interrupted download on foreground.
 */
const PER_FILE_TIMEOUT_MS = 60_000;

/**
 * rnbu config for an offline-download fetch.
 *
 * On iOS we opt into a BACKGROUND NSURLSession (`IOSBackgroundTask`) so an
 * in-flight transfer is carried across app SUSPENSION by the OS and lands at
 * `path` on completion — instead of a foreground task that iOS suspends and
 * restarts from byte 0 on return. A background download is OS-managed, so we
 * deliberately do NOT set `PER_FILE_TIMEOUT_MS`: an aggressive request timeout
 * would abort a transfer that legitimately spans a suspension.
 *
 * Off iOS (Android) we keep the foreground data task + the 60s timeout, whose
 * "a dead/suspended socket rejects rather than hangs" behaviour the manual
 * Range-resume path still depends on.
 */
export function rnbuDownloadConfig(path: string): ReactNativeBlobUtilConfig {
  return Platform.OS === 'ios'
    ? { path, IOSBackgroundTask: true }
    : { path, timeout: PER_FILE_TIMEOUT_MS };
}

/**
 * True when a response body is an error page rather than the file: any non-2xx
 * status, or a JSON/HTML body (the API's error envelope, or a login page from
 * an auth proxy answering 200). react-native-blob-util writes the body to the
 * target path whatever the status, so callers must delete it.
 */
export function isErrorBody(status: number, contentType?: string | null): boolean {
  if (status < 200 || status >= 300) return true;
  const ct = (contentType ?? '').toLowerCase();
  return ct.startsWith('application/json') || ct.startsWith('text/html');
}

/**
 * The error test for one EPUB entry: a non-2xx status, or a JSON body (the
 * API's error envelope) for an entry that isn't itself `.json`. A `text/html`
 * 200 is a legitimate `.html` chapter here, so the content type alone never
 * decides; the caller also checks the size against the listed one.
 */
export function isEpubEntryErrorBody(
  status: number,
  contentType: string | null | undefined,
  entryPath: string,
): boolean {
  if (status < 200 || status >= 300) return true;
  const ct = (contentType ?? '').toLowerCase();
  return ct.startsWith('application/json') && !/\.json$/i.test(entryPath);
}

/** The Content-Type of a react-native-blob-util response's headers (any case). */
export function contentTypeOf(headers: Record<string, string> | undefined): string | null {
  if (!headers) return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type');
  return key ? (headers[key] ?? null) : null;
}

/**
 * A partial smaller than this is not worth resuming, and is most likely an
 * error body saved before downloads deleted them: start it over from 0.
 */
export const MIN_RESUME_BYTES = 16 * 1024;

/** Default per-file downloader, backed by react-native-blob-util. */
export const rnbuFetchFile: FetchFile = async (url, headers, savePath, onBytes, onTask) => {
  const task = ReactNativeBlobUtil.config(rnbuDownloadConfig(savePath)).fetch('GET', url, headers);
  // Expose this native task's cancel so the orchestrator can stop the transfer
  // (the partial stays on disk; iOS writes directly to `path`).
  onTask?.(() => {
    try {
      task.cancel();
    } catch {
      /* already settled — nothing to cancel */
    }
  });
  const res = await task.progress((received, total) => onBytes(Number(received), Number(total)));
  const info = res.info();
  const status = info.status;
  if (isErrorBody(status, contentTypeOf(info.headers as Record<string, string> | undefined))) {
    // The error body was written to savePath: never leave it as "the file".
    await ReactNativeBlobUtil.fs.unlink(savePath).catch(() => undefined);
    throw new Error(`download failed: ${status} for ${url}`);
  }
  return res.path() || savePath;
};

/** Low-level filesystem + fetch ops, injected so the primitive is unit-testable. */
export interface ResumeDeps {
  /** On-disk size of `path`, or 0 if it doesn't exist. */
  statSize: (path: string) => Promise<number>;
  exists: (path: string) => Promise<boolean>;
  unlink: (path: string) => Promise<void>;
  /** Append the CONTENTS of file `src` onto `dest`. */
  appendFile: (dest: string, src: string) => Promise<void>;
  /** On-disk size of `path` after a write (for the post-append total check). */
  finalSize: (path: string) => Promise<number>;
  /** Fetch `url` (with `headers`) to `path`, reporting bytes; resolves the HTTP
   *  status, the response's total size (from Content-Range total, else
   *  Content-Length) and its Content-Type (to spot an error body).
   *  `onTask` (optional) registers the native task's cancel so a transfer can be
   *  stopped (e.g. on app background) instead of letting iOS restart it from 0. */
  fetchToPath: (
    url: string,
    headers: Record<string, string>,
    path: string,
    onBytes: (received: number, total: number) => void,
    onTask?: OnTask,
  ) => Promise<{ status: number; total: number; contentType?: string | null }>;
  /** Which answers are error bodies (default `isErrorBody`). */
  isError?: (status: number, contentType?: string | null) => boolean;
}

/** Parse the TOTAL from a `Content-Range: bytes A-B/TOTAL` header (case-insensitive). */
function parseContentRangeTotal(headers: Record<string, string>): number {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'content-range');
  const v = key ? headers[key] : undefined;
  const m = v ? /\/(\d+)\s*$/.exec(v) : null;
  return m ? Number(m[1]) : 0;
}

const rnbuResumeDeps: ResumeDeps = {
  statSize: async (path) => {
    try {
      return Number((await ReactNativeBlobUtil.fs.stat(path)).size) || 0;
    } catch {
      return 0;
    }
  },
  exists: (path) => ReactNativeBlobUtil.fs.exists(path),
  unlink: async (path) => {
    try {
      await ReactNativeBlobUtil.fs.unlink(path);
    } catch {
      /* gone */
    }
  },
  appendFile: async (dest, src) => {
    await ReactNativeBlobUtil.fs.appendFile(dest, src, 'uri');
  },
  finalSize: async (path) => {
    try {
      return Number((await ReactNativeBlobUtil.fs.stat(path)).size) || 0;
    } catch {
      return 0;
    }
  },
  fetchToPath: async (url, headers, path, onBytes, onTask) => {
    const task = ReactNativeBlobUtil.config(rnbuDownloadConfig(path)).fetch('GET', url, headers);
    onTask?.(() => {
      try {
        task.cancel();
      } catch {
        /* already settled — nothing to cancel */
      }
    });
    const res = await task.progress((received, total) => onBytes(Number(received), Number(total)));
    const info = res.info();
    const respHeaders = (info.headers ?? {}) as Record<string, string>;
    const clKey = Object.keys(respHeaders).find((k) => k.toLowerCase() === 'content-length');
    const total = parseContentRangeTotal(respHeaders) || Number(clKey ? respHeaders[clKey] : 0);
    return { status: info.status, total, contentType: contentTypeOf(respHeaders) };
  },
};

/**
 * Resumable single-file fetch (disk-as-source-of-truth). Drop-in `FetchFile`.
 * - No partial on disk → normal GET to `savePath`.
 * - Partial on disk → `Range: bytes=<E>-`: 206 appends the remainder; 416 means
 *   already complete (skip); 200 means the server ignored the range (overwrite).
 * After a 206 append, verifies the final on-disk size == the Content-Range total;
 * on mismatch, re-fetches the whole file from 0 once. Reports `E + received` so
 * the aggregate progress math stays correct.
 */
export const resumableFetchFile = async (
  url: string,
  headers: Record<string, string>,
  savePath: string,
  onBytes: (received: number, total: number) => void,
  onTask?: OnTask,
  deps: ResumeDeps = rnbuResumeDeps,
): Promise<string> => {
  const partPath = `${savePath}.part`;
  const isError = deps.isError ?? isErrorBody;
  // Clean any leftover .part from an append interrupted last run.
  if (await deps.exists(partPath)) await deps.unlink(partPath);

  const existing = await deps.statSize(savePath);

  // Fresh download — straight to savePath (no Range), today's behavior. An
  // error answer leaves its body at savePath: delete it, so it is never taken
  // for the file or resumed onto later.
  const fresh = async (): Promise<string> => {
    const { status, contentType } = await deps.fetchToPath(
      url,
      headers,
      savePath,
      (r, t) => onBytes(r, t),
      onTask,
    );
    if (isError(status, contentType)) {
      await deps.unlink(savePath);
      throw new Error(`download failed: ${status} for ${url}`);
    }
    return savePath;
  };

  if (existing <= 0) return fresh();
  if (existing < MIN_RESUME_BYTES) {
    await deps.unlink(savePath);
    return fresh();
  }

  // Resume — request the remainder.
  const rangeHeaders = { ...headers, Range: `bytes=${existing}-` };
  const { status, total, contentType } = await deps.fetchToPath(
    url,
    rangeHeaders,
    partPath,
    (r, t) => onBytes(existing + r, t > 0 ? t : 0),
    onTask,
  );

  if (status === 416) {
    // Range not satisfiable → already complete. Report full + skip.
    onBytes(existing, existing);
    await deps.unlink(partPath);
    return savePath;
  }
  if (status === 200) {
    // Server ignored Range → the .part now holds the FULL file from 0. Overwrite.
    await deps.unlink(savePath);
    // Re-fetch directly to savePath to avoid a rename dependency.
    await deps.unlink(partPath);
    return fresh();
  }
  if (status === 206 && !isError(status, contentType)) {
    await deps.appendFile(savePath, partPath);
    await deps.unlink(partPath);
    const finalSz = await deps.finalSize(savePath);
    if (total > 0 && finalSz !== total) {
      // Corrupt/short append → start the file over once.
      await deps.unlink(savePath);
      return fresh();
    }
    return savePath;
  }
  // An error answer: the .part holds its body, never append it. The partial
  // at savePath is real file bytes (error bodies are deleted on write), so it
  // stays for the next resume.
  await deps.unlink(partPath);
  throw new Error(`download failed: ${status} for ${url}`);
};

/** The set of files (url → save path) to fetch for a given readable. */
interface DownloadPlan {
  type: OfflineManifest['type'];
  files: { url: string; savePath: string; size?: number }[];
  pageCount?: number;
  trackCount?: number;
}

/**
 * A failure with a reason the store and the UI act on (`unsafe-epub`,
 * `size-mismatch`, `epub-server-outdated`, ...), as opposed to a transient
 * fetch / IO error, which becomes `download-failed`.
 */
export class OfflineDownloadError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'OfflineDownloadError';
  }
}

/** More entries than this and the EPUB is refused (a hostile or broken zip). */
export const MAX_EPUB_ENTRIES = 5000;

/** Free space must exceed the EPUB's total bytes by this factor. */
export const EPUB_SPACE_FACTOR = 1.1;

/**
 * Whether an archive entry path is safe to write under the book's directory
 * (zip-slip): relative, forward slashes only, no `.` / `..` / empty segment,
 * no NUL, each segment at most 255 bytes. A hostile zip can list `../x`, and
 * the server would serve it, so the whole download is refused on one bad path.
 */
export function isSafeEntryPath(path: string): boolean {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  if (/^[A-Za-z]:/.test(path)) return false;
  for (const seg of path.split('/')) {
    if (seg === '' || seg === '.' || seg === '..') return false;
    if (utf8Length(seg) > 255) return false;
  }
  return true;
}

/**
 * The archive entry a spine href names, or null when it isn't safe to use on
 * the device. The name is resolved by the shared `epubEntryPath` (the server
 * and the web reader use the same one, so all three agree: `opfDir` as
 * written, each href segment percent-decoded unless it is malformed or would
 * decode to a `/`). On top of it: a `..` that would climb above the book's
 * root (also when spelled `%2e%2e`) or an unsafe result is refused, so an
 * entry can't name a file outside the book's folder.
 */
export function spineEntryPath(opfDir: string | undefined, href: string): string | null {
  const bare = href.split('#')[0] ?? '';
  let depth = 0;
  const step = (seg: string): boolean => {
    if (seg === '' || seg === '.') return true;
    if (seg === '..') {
      if (depth === 0) return false;
      depth -= 1;
      return true;
    }
    depth += 1;
    return true;
  };
  if (opfDir) for (const seg of opfDir.split('/')) if (!step(seg)) return null;
  for (const seg of bare.split('/')) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      decoded = seg;
    }
    if (!step(decoded.includes('/') ? seg : decoded)) return null;
  }
  const path = epubEntryPath(opfDir, bare);
  return isSafeEntryPath(path) ? path : null;
}

function utf8Length(str: string): number {
  let n = 0;
  for (const ch of str) {
    const c = ch.codePointAt(0) ?? 0;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/** One entry of `GET /api/reader/epub/<fileId>/entries`. */
export interface EpubEntry {
  path: string;
  size: number;
}

/** Fetch JSON with headers; resolves the status and the parsed body (or null). */
export type FetchJson = (
  url: string,
  headers: Record<string, string>,
) => Promise<{ status: number; body: unknown }>;

const defaultFetchJson: FetchJson = async (url, headers) => {
  const res = await fetch(url, { headers: { ...headers, Accept: 'application/json' } });
  const body: unknown = await res.json().catch(() => null);
  return { status: res.status, body };
};

/**
 * List an EPUB's entries, validated. Maps the route's answers to reasons:
 * a JSON 404 (`{ error }`, the file is gone from the server) is
 * `epub-file-missing`; any other 404 (an older server's page, without the
 * route) is `epub-server-outdated`; 403 `forbidden`, 415 `unsupported-readable`; a
 * malformed list, too many entries or an unsafe path is `unsafe-epub`. Any
 * other failure throws a plain error (transient: retried, then paused).
 */
export async function fetchEpubEntries(
  base: string,
  fileId: number,
  headers: Record<string, string>,
  fetchJson: FetchJson = defaultFetchJson,
  renew?: () => Promise<boolean>,
): Promise<{ entries: EpubEntry[]; totalBytes: number }> {
  const url = `${base}/api/reader/epub/${fileId}/entries`;
  let { status, body } = await fetchJson(url, headers);
  // An expired but refreshable token: renew once and ask again (ML6-1).
  if (status === 401 && renew && (await renew()))
    ({ status, body } = await fetchJson(url, headers));
  if (status === 404) {
    const json = body !== null && typeof body === 'object' && 'error' in body;
    throw new OfflineDownloadError(json ? 'epub-file-missing' : 'epub-server-outdated');
  }
  if (status === 403) throw new OfflineDownloadError('forbidden');
  if (status === 401) throw new OfflineDownloadError('unauthorized');
  if (status === 415) throw new OfflineDownloadError('unsupported-readable');
  if (status < 200 || status >= 300) throw new Error(`entries failed: ${status}`);
  const raw = (body ?? {}) as { entries?: unknown };
  if (!Array.isArray(raw.entries)) throw new OfflineDownloadError('unsafe-epub');
  if (raw.entries.length > MAX_EPUB_ENTRIES) throw new OfflineDownloadError('unsafe-epub');
  const entries: EpubEntry[] = [];
  const seen = new Set<string>();
  for (const e of raw.entries as unknown[]) {
    const path = (e as { path?: unknown })?.path;
    const size = (e as { size?: unknown })?.size;
    if (typeof path !== 'string' || typeof size !== 'number') {
      throw new OfflineDownloadError('unsafe-epub');
    }
    if (!Number.isInteger(size) || size < 0 || !isSafeEntryPath(path)) {
      throw new OfflineDownloadError('unsafe-epub');
    }
    if (seen.has(path)) continue;
    seen.add(path);
    entries.push({ path, size });
  }
  const totalBytes = entries.reduce((a, e) => a + e.size, 0);
  return { entries, totalBytes };
}

/** Entries that are book documents by name; `.html`/`.htm` are parsed as HTML. */
const HTML_ENTRY = /\.(x?html?|xht)$/i;
const HTML_PARSED = /\.html?$/i;

/** The entry paths of the spine items (unsafe hrefs are left out). */
function spineEntryPaths(manifest: ReaderManifest): Set<string> {
  const out = new Set<string>();
  for (const item of manifest.spine ?? []) {
    const path = spineEntryPath(manifest.opfDir, item.href);
    if (path !== null) out.add(path);
  }
  return out;
}

/** The relative directory an offline EPUB is unpacked into. */
export function epubDirFor(readableKey: string): string {
  return `${localReadableDir(readableKey)}/epub`;
}

/** Build the download plan for a manifest, or null if offline is unsupported. */
function planFor(manifest: ReaderManifest, serverUrl: string): DownloadPlan | null {
  const dir = localReadableDir(manifest.readableKey);
  const base = serverUrl.replace(/\/$/, '');

  if (manifest.format === 'pdf') {
    const parsed = parseReadableKey(manifest.readableKey);
    if (parsed.kind !== 'page') return null;
    return {
      type: 'pdf',
      files: [{ url: `${base}/api/reader/pdf/${parsed.fileId}`, savePath: `${dir}/doc.pdf` }],
    };
  }

  // MOBI / AZW3: foliate-js renders the raw file client-side, so — like pdf —
  // we cache the WHOLE file. It streams from the ebook download route (the
  // session bearer authenticates it; offline reading reads the local copy).
  if (manifest.format === 'mobi' || manifest.format === 'azw3') {
    const parsed = parseReadableKey(manifest.readableKey);
    if (parsed.kind !== 'page') return null;
    return {
      type: 'ebook',
      files: [
        {
          url: `${base}/api/reader/ebook/${parsed.fileId}/download`,
          savePath: `${dir}/book.${manifest.format}`,
        },
      ],
    };
  }

  if (manifest.reader === 'audio') {
    const tracks = manifest.tracks ?? [];
    return {
      type: 'audio',
      trackCount: tracks.length,
      files: tracks.map((t, i) => ({
        url: `${base}/api/reader/audio/${t.fileId}`,
        savePath: `${dir}/track-${i}`,
      })),
    };
  }

  // Comics (manga/comic): one image per page.
  const parsed = parseReadableKey(manifest.readableKey);
  if (parsed.kind !== 'page') return null;
  const pageCount = Math.max(0, manifest.pageCount ?? 0);
  return {
    type: 'comics',
    pageCount,
    files: Array.from({ length: pageCount }, (_, n) => ({
      url: `${base}/api/reader/comics/${parsed.fileId}/page/${n}`,
      savePath: `${dir}/page-${n}`,
    })),
  };
}

/**
 * Download all of a readable's files to device storage, reporting aggregate
 * progress. Returns `{ ok:true, localPaths }` on success, or `{ ok:false,
 * reason }` (epub unsupported, or any fetch/IO error). Side effects: writes the
 * files plus an `offline.json` sidecar under `localReadableDir`.
 */
export async function downloadReadable(args: DownloadArgs): Promise<DownloadResult> {
  const { manifest, serverUrl, token, onProgress } = args;
  const fetchFile: FetchFile = withTokenRenewal(args.fetchFile ?? resumableFetchFile, serverUrl);

  if (manifest.format === 'epub') return downloadEpub(args, args.fetchFile);

  const plan = planFor(manifest, serverUrl);
  if (plan === null) return { ok: false, reason: 'unsupported-readable' };

  const headers = liveAuthHeaders(serverUrl, token);
  const total = plan.files.length;
  const localPaths: string[] = [];

  // Per-file byte tallies so aggregate progress can sum live bytes across files.
  const fileBytes = new Array<number>(total).fill(0);
  // Per-file expected sizes (0 = unknown), so the in-flight file counts by bytes.
  const fileTotals = new Array<number>(total).fill(0);

  try {
    // Ensure the target directory exists (no-op in mock).
    await fs.mkdir(localReadableDir(manifest.readableKey)).catch(() => undefined);

    for (let i = 0; i < plan.files.length; i++) {
      const { url, savePath } = plan.files[i]!;
      const path = await fetchFile(
        url,
        headers,
        savePath,
        (received, fileTotal) => {
          fileBytes[i] = received;
          fileTotals[i] = fileTotal > 0 ? fileTotal : 0;
          report(onProgress, i, total, fileBytes, fileTotals);
        },
        args.onTask,
      );
      // Store relative paths so the sidecar survives container UUID rotation on
      // app updates. The actual bytes are at the same relative location under any
      // DocumentDir, so resolveOffline(relPath) always yields the live path.
      localPaths.push(toRelative(path));
      // After a file completes, its share of progress is fully counted.
      report(onProgress, i + 1, total, fileBytes);
    }

    const coverPath = await fetchCover(args, fetchFile, headers);

    // Always emit a terminal 100% (covers zero-byte / no-progress fetches).
    const bytes = fileBytes.reduce((a, b) => a + b, 0);
    onProgress?.(100, bytes);

    await writeSidecarLast(args, {
      type: plan.type,
      localPaths,
      ...(plan.pageCount !== undefined ? { pageCount: plan.pageCount } : {}),
      ...(plan.trackCount !== undefined ? { trackCount: plan.trackCount } : {}),
      ...(coverPath !== undefined ? { coverPath } : {}),
    });

    return { ok: true, localPaths };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof OfflineDownloadError ? err.reason : 'download-failed',
    };
  }
}

/**
 * Cache the cover image so the Downloads list shows real art offline.
 * Best-effort: a missing/blocked cover must never fail the whole download.
 * Server covers (the `/api/img` proxy, `/api/covers/...`) sit behind the auth
 * gate, so a server-relative path or an absolute URL on the server's own
 * origin is fetched WITH the bearer. An external CDN URL (MangaDex / Google
 * Books / ...) must never receive the server token.
 */
async function fetchCover(
  args: DownloadArgs,
  fetchFile: FetchFile,
  headers: Record<string, string>,
): Promise<string | undefined> {
  if (!args.coverUrl) return undefined;
  const dir = localReadableDir(args.manifest.readableKey);
  const base = args.serverUrl.replace(/\/$/, '');
  const relative = args.coverUrl.startsWith('/') && !args.coverUrl.startsWith('//');
  const coverFetchUrl = relative ? `${base}${args.coverUrl}` : args.coverUrl;
  const sameOrigin = relative || isServerAssetUri(base, coverFetchUrl);
  try {
    const rawCoverPath = await fetchFile(
      coverFetchUrl,
      sameOrigin ? headers : {},
      `${dir}/cover.img`,
      () => {},
    );
    return toRelative(rawCoverPath);
  } catch {
    return undefined;
  }
}

/**
 * Store the reader manifest (so the copy opens with no network), then the
 * sidecar LAST: a crash before it leaves a partial that never looks complete.
 * localPaths and coverPath are RELATIVE to fs.dirs.DocumentDir; use
 * resolveOffline() for the live absolute path.
 */
async function writeSidecarLast(
  args: DownloadArgs,
  layout: Pick<
    OfflineManifest,
    | 'type'
    | 'localPaths'
    | 'pageCount'
    | 'trackCount'
    | 'coverPath'
    | 'entryCount'
    | 'totalBytes'
    | 'skippedEntries'
  >,
): Promise<void> {
  const { manifest } = args;
  await writeStoredReaderManifest(manifest);
  const sidecar: OfflineManifest = {
    ...layout,
    ...(args.coverUrl ? { coverUrl: args.coverUrl } : {}),
    ...(args.title ? { title: args.title } : {}),
    ...(args.contentType ? { contentType: args.contentType } : {}),
    ...(args.seriesName ? { seriesName: args.seriesName } : {}),
    ...(args.volumeLabel ? { volumeLabel: args.volumeLabel } : {}),
    seriesId: manifest.seriesId,
    ...(manifest.volumeId != null ? { volumeId: manifest.volumeId } : {}),
    downloadedAt: Date.now(),
  };
  await fs.writeFile(offlineManifestPath(manifest.readableKey), JSON.stringify(sidecar), 'utf8');
}

/** On-disk size of a file, or -1 when it doesn't exist / can't be read. */
async function sizeOnDisk(path: string): Promise<number> {
  try {
    if (!(await fs.exists(path))) return -1;
    return Number((await fs.stat(path)).size);
  } catch {
    return -1;
  }
}

/**
 * The EPUB download: list the entries, refuse unsafe layouts and books that
 * don't fit (counting only the bytes still missing, so a resume isn't refused
 * for space it already used), then fetch every entry from the resource route
 * into `epub/<path>` (an entry already on disk at its listed size is skipped,
 * so a paused book resumes per entry). An entry is judged by its status, a
 * JSON error body and its size against the list (`size-mismatch` otherwise,
 * and the bad file is deleted), never by its content type: `.html` chapters
 * are served as `text/html`. Book documents then get the script-blocking CSP
 * meta (a document that can't take it refuses the book), SVG spine items get
 * their image wrapper page, and the sidecar is written last.
 */
async function downloadEpub(
  args: DownloadArgs,
  injectedFetch: FetchFile | undefined,
): Promise<DownloadResult> {
  const { manifest, serverUrl, token, onProgress } = args;
  const parsed = parseReadableKey(manifest.readableKey);
  if (parsed.kind !== 'page') return { ok: false, reason: 'unsupported-readable' };
  const base = serverUrl.replace(/\/$/, '');
  const headers = liveAuthHeaders(serverUrl, token);
  const root = epubDirFor(manifest.readableKey);
  const fetchFile: FetchFile = withTokenRenewal(injectedFetch ?? resumableFetchFile, serverUrl);
  const fetchEntry = (entryPath: string): FetchFile =>
    withTokenRenewal(
      injectedFetch ??
        ((url, h, savePath, onBytes, onTask) =>
          resumableFetchFile(url, h, savePath, onBytes, onTask, {
            ...rnbuResumeDeps,
            isError: (status, ct) => isEpubEntryErrorBody(status, ct, entryPath),
          })),
      serverUrl,
    );

  try {
    const { entries, totalBytes } = await fetchEpubEntries(
      base,
      parsed.fileId,
      headers,
      args.fetchJson,
      () => renewBearer(serverUrl),
    );

    // Disk is the source of truth: entries already saved at their listed size
    // are done, and only the rest needs room.
    const done = new Set<string>();
    let doneBytes = 0;
    for (const entry of entries) {
      if ((await sizeOnDisk(`${root}/${entry.path}`)) === entry.size) {
        done.add(entry.path);
        doneBytes += entry.size;
      }
    }
    const space = await diskSpace();
    if (space && space.free < (totalBytes - doneBytes) * EPUB_SPACE_FACTOR) {
      throw new OfflineDownloadError('insufficient-storage');
    }

    await fs.mkdir(localReadableDir(manifest.readableKey)).catch(() => undefined);
    const made = new Set<string>();
    const ensureDir = async (dir: string) => {
      if (made.has(dir)) return;
      made.add(dir);
      await fs.mkdir(dir).catch(() => undefined);
    };

    const emit = (inFlight: number) => {
      if (!onProgress) return;
      const bytes = doneBytes + inFlight;
      const pct = totalBytes === 0 ? 100 : Math.min(99, Math.floor((bytes / totalBytes) * 100));
      onProgress(pct, bytes);
    };
    emit(0);

    for (const entry of entries) {
      if (done.has(entry.path)) continue;
      const savePath = `${root}/${entry.path}`;
      const slash = savePath.lastIndexOf('/');
      await ensureDir(savePath.slice(0, slash));
      if (entry.size === 0) {
        await fs.writeFile(savePath, '', 'utf8');
        continue;
      }
      // Bigger than listed (a page patched by an earlier run, then the book
      // changed): start it over rather than ask for bytes past its end.
      if ((await sizeOnDisk(savePath)) > entry.size)
        await fs.unlink(savePath).catch(() => undefined);
      await fetchEntry(entry.path)(
        `${base}/api/reader/epub/${parsed.fileId}/resource?path=${encodeURIComponent(entry.path)}`,
        headers,
        savePath,
        (received) => emit(Math.min(received, entry.size)),
        args.onTask,
      );
      if ((await sizeOnDisk(savePath)) !== entry.size) {
        await fs.unlink(savePath).catch(() => undefined);
        throw new OfflineDownloadError('size-mismatch');
      }
      doneBytes += entry.size;
      emit(0);
    }

    // File loads drop the server's CSP header: pin it in every document that
    // can become the reader's page. A spine page that can't take it (no
    // anchor, an image, an empty file) is replaced by a placeholder and read
    // from the server online; other documents are patched where they can be
    // (offline the reader never navigates to them). Only a book with no
    // protectable spine page at all is refused.
    const spine = spineEntryPaths(manifest);
    const skipped: string[] = [];
    let protectedPages = 0;
    for (const entry of entries) {
      const isSpine = spine.has(entry.path);
      if (!HTML_ENTRY.test(entry.path) && !isSpine) continue;
      const path = `${root}/${entry.path}`;
      if (IMAGE_PAGE.test(entry.path)) {
        // An image page (SVG or raster) can't take the meta: the reader shows
        // it as an <img> inside a wrapper page.
        await fs.writeFile(
          `${root}/${svgWrapperPath(entry.path)}`,
          svgWrapperXhtml(entry.path),
          'utf8',
        );
        if (isSpine) protectedPages += 1;
        continue;
      }
      const raw = await fs.readFile(path, 'base64');
      const b64 = typeof raw === 'string' ? raw : '';
      const root0 = documentRoot(documentText(b64));
      const next =
        root0 === 'svg'
          ? null
          : patchDocumentBase64(b64, HTML_PARSED.test(entry.path) ? 'html' : 'xml');
      if (next !== null) {
        if (next !== b64) await fs.writeFile(path, next, 'base64');
        if (isSpine) protectedPages += 1;
        continue;
      }
      if (isSpine) {
        await fs.writeFile(path, epubPlaceholderXhtml(), 'utf8');
        skipped.push(entry.path);
      }
    }
    if (spine.size > 0 && protectedPages === 0) throw new OfflineDownloadError('unsafe-epub');

    const coverPath = await fetchCover(args, fetchFile, headers);
    onProgress?.(100, totalBytes);
    const localPaths = [toRelative(root)];
    await writeSidecarLast(args, {
      type: 'epub',
      localPaths,
      entryCount: entries.length,
      totalBytes,
      ...(skipped.length > 0 ? { skippedEntries: skipped } : {}),
      ...(coverPath !== undefined ? { coverPath } : {}),
    });
    return { ok: true, localPaths, ...(skipped.length > 0 ? { skipped } : {}) };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof OfflineDownloadError ? err.reason : 'download-failed',
    };
  }
}

/**
 * Emit aggregate progress: completed files contribute a full share, the
 * in-flight file contributes its received/total fraction when the server
 * reported a size (else nothing; its bytes are still summed for the byte
 * readout). Never 100 until `done` = total. `done` = files fully complete.
 */
function report(
  onProgress: DownloadArgs['onProgress'],
  done: number,
  total: number,
  fileBytes: number[],
  fileTotals: number[] = [],
): void {
  if (!onProgress) return;
  const cur = done < total ? (fileTotals[done] ?? 0) : 0;
  const frac = cur > 0 ? Math.min(1, (fileBytes[done] ?? 0) / cur) : 0;
  const raw = total === 0 ? 100 : Math.round(((done + frac) / total) * 100);
  const pct = done < total ? Math.min(99, raw) : Math.min(100, raw);
  const bytes = fileBytes.reduce((a, b) => a + b, 0);
  onProgress(pct, bytes);
}

/** Delete a readable's entire offline directory (best-effort). */
export async function deleteOfflineReadable(readableKey: string): Promise<void> {
  try {
    await fs.unlink(localReadableDir(readableKey));
  } catch {
    // Already gone / never downloaded — nothing to clean up.
  }
}

/** A single offline-resident readable + its on-disk size. */
export interface OfflineEntry {
  readableKey: string;
  manifest: OfflineManifest;
  bytes: number;
  lastReadAt: number; // epoch ms; 0 if unavailable
}

/**
 * Scan `<DocumentDir>/reader/` for every sub-directory with a valid
 * `offline.json`. Returns one entry per readable, with the on-disk byte
 * total (sum of `localPaths` file sizes). Failures on individual entries
 * are silently skipped — the manager UI never refuses to render because
 * one stale folder is corrupt.
 */
export function enumerateOfflineReadables(): Promise<OfflineEntry[]> {
  return enumerateOfflineReadablesIn(offlineRoot());
}

/** `enumerateOfflineReadables` for another root (another account's, MP7-5). */
export async function enumerateOfflineReadablesIn(root: string): Promise<OfflineEntry[]> {
  let dirs: string[];
  try {
    dirs = (await fs.ls(root)) ?? [];
  } catch {
    return [];
  }
  const entries: OfflineEntry[] = [];
  for (const dirname of dirs) {
    // `_runtime` (and any `_` folder) holds app files, never a download.
    if (dirname.startsWith('_')) continue;
    const dir = `${root}/${dirname}`;
    const sidecarPath = `${dir}/offline.json`;
    let manifest: OfflineManifest;
    try {
      const raw = await fs.readFile(sidecarPath, 'utf8');
      manifest = JSON.parse(raw) as OfflineManifest;
    } catch {
      continue;
    }

    // MIGRATION: if localPaths or coverPath are absolute (legacy sidecars written
    // before this fix), convert them to relative paths and rewrite the sidecar.
    // This is a one-time migration per sidecar: subsequent reads will be clean.
    // The migration is robust to old iOS container UUIDs: toRelative() splits on
    // '/reader/' so `reader/<key>/...` is preserved regardless of the prefix.
    const needsMigration =
      manifest.localPaths.some((p) => p.startsWith('/')) ||
      (manifest.coverPath !== undefined && manifest.coverPath.startsWith('/'));
    if (needsMigration) {
      manifest = {
        ...manifest,
        localPaths: manifest.localPaths.map(toRelative),
        ...(manifest.coverPath !== undefined ? { coverPath: toRelative(manifest.coverPath) } : {}),
      };
      // Persist the migrated sidecar so this only happens once.
      try {
        await fs.writeFile(sidecarPath, JSON.stringify(manifest), 'utf8');
      } catch {
        /* migration write failed — proceed with migrated in-memory copy anyway */
      }
    }

    let bytes = 0;
    let lastReadAt = 0;
    // Sum the content files plus the cached cover (when present) so the size
    // readout reflects everything on disk for this readable.
    // IMPORTANT: resolve stored (relative) paths to absolute before stat.
    // An EPUB's one local path is its directory: its size is the listed total.
    const contentPaths = manifest.type === 'epub' ? [] : manifest.localPaths;
    if (manifest.type === 'epub') bytes += Number(manifest.totalBytes ?? 0) || 0;
    const sizedPaths = manifest.coverPath ? [...contentPaths, manifest.coverPath] : contentPaths;
    for (const p of sizedPaths) {
      try {
        const resolved = resolveOffline(p);
        const stat = await fs.stat(resolved);
        // rnbu's stat returns { size, lastModified } where size is a string of bytes
        const size = Number(stat?.size ?? 0);
        if (Number.isFinite(size)) bytes += size;
        const mtime = Number(stat?.lastModified ?? 0);
        if (mtime > lastReadAt) lastReadAt = mtime;
      } catch {
        /* skip stat failures */
      }
    }
    // Re-derive the readableKey from the safe-key directory name when possible —
    // for that we'd need a reverse map; for now stash the safe key and let the
    // hook join with library data using a sidecar field instead. The
    // `enumerateOfflineReadables` returns the directory name as `readableKey`
    // (which is the safe-key — consumers should treat it as opaque or look it
    // up against their own state).
    entries.push({ readableKey: dirname, manifest, bytes, lastReadAt });
  }
  return entries;
}

/**
 * Remove a readable's offline directory + all files within. Safe to call when
 * nothing is there.
 */
export async function removeOfflineReadable(readableKey: string): Promise<void> {
  const dir = localReadableDir(readableKey);
  try {
    await fs.unlink(dir);
  } catch {
    /* directory may already be gone; intentionally lenient */
  }
}

/**
 * Remove download folders nobody owns: no `offline.json` (never finished) and
 * no entry in the download store (`liveSafeKeys`, the safe-key dirnames of
 * every known download, finished or not). They are left by a crash
 * mid-download after the store was cleared, or a failed wipe, and are
 * otherwise invisible to Downloads and the expiry sweep. Also drops the
 * `_runtime` folder older builds wrote. Returns the dirnames removed.
 */
export async function sweepOrphanOfflineDirs(
  liveSafeKeys: ReadonlySet<string> | (() => ReadonlySet<string>),
  now: number = Date.now(),
): Promise<string[]> {
  const live = typeof liveSafeKeys === 'function' ? liveSafeKeys : () => liveSafeKeys;
  const root = offlineRoot();
  let dirs: string[];
  try {
    dirs = (await fs.ls(root)) ?? [];
  } catch {
    return [];
  }
  const removed: string[] = [];
  for (const dir of dirs) {
    if (dir === '_runtime') {
      await fs.unlink(`${root}/${dir}`).catch(() => undefined);
      removed.push(dir);
      continue;
    }
    if (dir.startsWith('_')) continue;
    if (await fs.exists(`${root}/${dir}/offline.json`).catch(() => true)) continue;
    // A folder touched in the last minutes may belong to a download that
    // started while this ran; the store is read again right before removing.
    const mtime = await fs
      .stat(`${root}/${dir}`)
      .then((st) => Number(st?.lastModified ?? 0))
      .catch(() => now);
    if (!Number.isFinite(mtime) || now - mtime < ORPHAN_GRACE_MS) continue;
    if (live().has(dir)) continue;
    await fs.unlink(`${root}/${dir}`).catch(() => undefined);
    removed.push(dir);
  }
  return removed;
}

/** A sidecar-less folder younger than this is left alone by the orphan sweep. */
export const ORPHAN_GRACE_MS = 10 * 60 * 1000;

/**
 * Delete stream chunk files (`bk-book-chunk-*`) the MOBI reader left in the
 * cache when the app died mid-stream; a file from the last minutes may belong
 * to a reader that is open, so it stays.
 */
export async function sweepChunkLeftovers(now: number = Date.now()): Promise<number> {
  const dir = fs.dirs.CacheDir;
  let names: string[];
  try {
    names = (await fs.ls(dir)) ?? [];
  } catch {
    return 0;
  }
  let n = 0;
  for (const name of names) {
    if (!name.startsWith('bk-book-chunk-')) continue;
    const mtime = await fs
      .stat(`${dir}/${name}`)
      .then((st) => Number(st?.lastModified ?? 0))
      .catch(() => now);
    if (now - mtime < ORPHAN_GRACE_MS) continue;
    await fs.unlink(`${dir}/${name}`).catch(() => undefined);
    n += 1;
  }
  return n;
}

/** How long offline content is kept before the expiry sweep removes it. */
export const OFFLINE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const OFFLINE_TTL_DAYS = 30;

/**
 * Delete offline copies older than `ttlMs`. Age is taken from the sidecar's
 * `downloadedAt`, falling back to the newest file mtime for copies predating that
 * field. Entries with no determinable age are kept (never wipe blindly). Returns
 * the safe-key dirnames removed so callers can also clear the persisted store.
 */
export async function wipeExpiredOfflineReadables(
  ttlMs: number = OFFLINE_TTL_MS,
  now: number = Date.now(),
): Promise<string[]> {
  const entries = await enumerateOfflineReadables();
  const removed: string[] = [];
  for (const e of entries) {
    const stamp = e.manifest.downloadedAt ?? e.lastReadAt;
    if (!stamp || stamp <= 0) continue; // unknown age → keep
    if (now - stamp > ttlMs) {
      await removeOfflineReadable(e.readableKey);
      removed.push(e.readableKey);
    }
  }
  return removed;
}

/**
 * Whether a download may proceed under the Wi-Fi-only preference. Best-effort:
 * blocks only when we can positively confirm a cellular connection; an unknown
 * or unreadable network type allows the download (never block on uncertainty).
 */
export async function networkAllowsDownload(wifiOnly: boolean): Promise<boolean> {
  if (!wifiOnly) return true;
  try {
    const s = await NetInfo.fetch();
    if (s.type === 'cellular') return false;
    return true;
  } catch {
    return true;
  }
}

/** Free and total device storage in bytes, or null if it can't be read. */
export async function diskSpace(): Promise<{ free: number; total: number } | null> {
  try {
    const d = (await fs.df()) as Record<string, number | string | undefined>;
    // iOS reports { free, total }; Android { internal_free, internal_total, ... }.
    const f = Number(d.free ?? d.internal_free);
    const tot = Number(d.total ?? d.internal_total);
    if (!Number.isFinite(f) || !Number.isFinite(tot) || tot <= 0) return null;
    return { free: f, total: tot };
  } catch {
    return null;
  }
}

/**
 * Fraction of device storage that is free (0..1), or null if it can't be read.
 * Used to refuse a download when space is critically low.
 */
export async function freeDiskFraction(): Promise<number | null> {
  try {
    const d = await diskSpace();
    return d ? d.free / d.total : null;
  } catch {
    return null;
  }
}
