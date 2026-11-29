// Per-readable offline-download state, tracked in a zustand store and persisted
// to AsyncStorage so the "downloaded" badge survives cold starts.
//
// The store records *download intent + progress* keyed by `readableKey`
// (`page:file:<id>` / `audio:vol:<id>`). The state-transition logic lives in the
// pure `reduce*` helpers below so it's unit-testable without the store/storage;
// the store is a thin wrapper that applies a reducer and persists the result.
//
// The actual byte download is performed by
// `features/reader/lib/offline-download.ts` (backed by react-native-blob-util);
// this store records the download STATE + the resolved on-device paths so the
// reader can resolve a local copy and the UI can show progress / an OFFLINE
// badge. The exported `downloadReadable` action orchestrates: enqueue → fetch
// the manifest → download files (reporting progress) → complete/fail.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, type AppStateStatus } from 'react-native';
import { create } from 'zustand';
import { createApiClient } from '@/api/client';
import { ReaderManifest, buildReadableKey, parseReadableKey } from '@/api/schemas';
import type { ContentType } from '@/api/schemas';
import {
  downloadReadable as downloadFiles,
  deleteOfflineReadable,
  enumerateOfflineReadables,
  wipeExpiredOfflineReadables,
  freeDiskFraction,
  listStoredReaderManifests,
  networkAllowsDownload,
  readStoredReaderManifest,
  safeKey,
  sweepChunkLeftovers,
  sweepOrphanOfflineDirs,
} from '@/features/reader/lib/offline-download';
import { loadOfflineSettings } from '@/features/reader/lib/offline-settings';
import {
  currentDownloadsSlug,
  downloadsOwnerReady,
  ownerSlug,
  readerBaseDir,
  urlSlug,
  setDownloadsSlug,
  type DownloadsOwner,
} from './downloadsOwner';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { sameServer } from '@/auth/live-session';

/**
 * Refuse a download when free storage is below this fraction of the disk. The
 * Maestro harness (EXPO_PUBLIC_MOBILE_E2E) lowers it: an iOS simulator reports
 * the Mac's disk, whose free space swings with swap and other agents' builds,
 * and a flaky 10% floor made every download flow fail on a busy Mac.
 */
const MIN_FREE_DISK_FRACTION = process.env.EXPO_PUBLIC_MOBILE_E2E === '1' ? 0.02 : 0.1;

/** How many times to (re)try an interrupted download before wiping it. */
const DOWNLOAD_MAX_ATTEMPTS = 3;

/**
 * Download results that retrying can't fix: the partial and the entry are
 * wiped and the caller tells the user why (`unsupported-readable`, an older
 * server without the EPUB entries route, an unsafe EPUB layout, a file the
 * user may not read).
 */
export const TERMINAL_DOWNLOAD_REASONS: readonly string[] = [
  'unsupported-readable',
  'epub-server-outdated',
  'epub-file-missing',
  'unsafe-epub',
  'forbidden',
];

export const DOWNLOADS_STORAGE_KEY = 'reader/downloads/v1';

export type DownloadState = 'queued' | 'downloading' | 'paused' | 'done' | 'error';

/** Optional descriptive metadata captured at enqueue time (for list UIs). */
export interface DownloadMeta {
  title?: string;
  /** Mobile content-type (manga/comic/novel/ebook/audio) for the row pill. */
  contentType?: ContentType;
  /** Series display name, so the Downloads list groups + labels without a library join. */
  seriesName?: string;
  /** Cover art URL, so the Downloads row renders without a library join. */
  coverUrl?: string | null;
  /** Volume identifier label (e.g. "Vol. 3"), so the Downloads list can show
   * which volume is downloaded instead of repeating the series name. */
  volumeLabel?: string;
  /** Series id, so the Downloads manager files an in-flight item under the
   * same series group as its finished siblings (disk sidecars carry it too). */
  seriesId?: number;
}

export interface DownloadEntry extends DownloadMeta {
  state: DownloadState;
  /** 0..100 percent complete. */
  pct: number;
  /** Bytes written so far. */
  bytes: number;
  /**
   * Filesystem path once `complete`; undefined until then. For multi-file
   * readables (comics pages / audio tracks) this is the FIRST path — the full
   * list is in `localPaths`. Kept for backward compatibility with prior callers.
   */
  localPath?: string;
  /** All on-device file paths once `complete` (pages / tracks / the pdf). */
  localPaths?: string[];
  /** Why the last attempt failed (`'wifi-required'` = waiting for Wi-Fi). */
  failReason?: string;
  /** EPUB: spine pages that couldn't be prepared offline (read online). */
  skippedEntries?: string[];
  /** Paused by the user: the automatic resume triggers leave it alone. */
  userPaused?: boolean;
}

export type DownloadMap = Record<string, DownloadEntry>;

// ---------------------------------------------------------------------------
// Pure reducers — these never touch the store or AsyncStorage so they can be
// unit-tested directly. Each returns a NEW map (the prior map is untouched).
// ---------------------------------------------------------------------------

/** Seed a fresh `queued` entry (overwriting any prior entry for the key). */
export function reduceEnqueue(map: DownloadMap, key: string, meta: DownloadMeta): DownloadMap {
  return { ...map, [key]: { state: 'queued', pct: 0, bytes: 0, ...meta } };
}

/** Record progress; flips a `queued` entry to `downloading`. No-op if unknown. */
export function reduceProgress(
  map: DownloadMap,
  key: string,
  pct: number,
  bytes: number,
): DownloadMap {
  const prev = map[key];
  if (!prev) return map;
  return { ...map, [key]: { ...prev, state: 'downloading', pct, bytes } };
}

/**
 * Mark a download complete at 100% with its on-device paths. No-op if unknown.
 * Accepts either a single path or a list; `localPath` is set to the first.
 */
export function reduceComplete(
  map: DownloadMap,
  key: string,
  localPaths: string | string[],
  skipped?: string[],
): DownloadMap {
  const prev = map[key];
  if (!prev) return map;
  const paths = Array.isArray(localPaths) ? localPaths : [localPaths];
  const first = paths[0];
  const next: DownloadEntry = {
    ...prev,
    state: 'done',
    pct: 100,
    localPaths: paths,
    ...(first !== undefined ? { localPath: first } : {}),
  };
  delete next.failReason;
  if (skipped && skipped.length > 0) next.skippedEntries = skipped;
  else delete next.skippedEntries;
  return { ...map, [key]: next };
}

/**
 * Mark a download errored, preserving its last-known pct/bytes and recording
 * why (`reason`, e.g. `'wifi-required'`). No-op if unknown.
 */
export function reduceFail(map: DownloadMap, key: string, reason?: string): DownloadMap {
  const prev = map[key];
  if (!prev) return map;
  const next: DownloadEntry = { ...prev, state: 'error' };
  if (reason !== undefined) next.failReason = reason;
  else delete next.failReason;
  return { ...map, [key]: next };
}

/**
 * Mark a download paused (resumable), preserving its last pct/bytes. `byUser`
 * marks a user pause, which the automatic resume triggers skip; a system pause
 * (background, transient failure) keeps any earlier user flag. `reason` is why
 * the last attempt stopped (retries used up), shown on the Downloads row; a
 * pause without one clears it. No-op if unknown.
 */
export function reducePause(
  map: DownloadMap,
  key: string,
  byUser = false,
  reason?: string,
): DownloadMap {
  const prev = map[key];
  if (!prev) return map;
  const next: DownloadEntry = {
    ...prev,
    state: 'paused',
    ...(byUser ? { userPaused: true } : {}),
  };
  if (reason !== undefined) next.failReason = reason;
  else delete next.failReason;
  return { ...map, [key]: next };
}

/**
 * Whether the automatic resume triggers (cold start, foreground, reconnect,
 * Wi-Fi regained) should restart this entry: interrupted work that the user did
 * not pause, plus downloads that were waiting for Wi-Fi.
 */
export function shouldAutoResume(e: DownloadEntry): boolean {
  if (e.userPaused) return false;
  // Stopped on an expired sign-in: retrying would only fail again; it waits
  // for the user (Resume), after signing in again.
  if (e.failReason === 'unauthorized') return false;
  if (e.state === 'queued' || e.state === 'downloading' || e.state === 'paused') return true;
  return e.state === 'error' && e.failReason === 'wifi-required';
}

/** Drop a key from the map entirely. */
export function reduceRemove(map: DownloadMap, key: string): DownloadMap {
  if (!(key in map)) return map;
  const next = { ...map };
  delete next[key];
  return next;
}

/**
 * Drop every entry whose readableKey maps to the given safe-key dirname.
 * Offline files live under `<DocumentDir>/reader/<safeKey>` and the Downloads
 * manager deletes by that dirname, but the store is keyed by the ORIGINAL
 * readableKey. Without this, deleting an offline copy left a stale `done` entry
 * whose `localPaths` pointed at now-deleted files — the reader then served those
 * dead `file://` paths (black pages) instead of streaming. No-op when nothing
 * matches.
 */
export function reduceRemoveBySafeKey(map: DownloadMap, safeDir: string): DownloadMap {
  let changed = false;
  const next: DownloadMap = {};
  for (const [k, v] of Object.entries(map)) {
    if (safeKey(k) === safeDir) {
      changed = true;
      continue;
    }
    next[k] = v;
  }
  return changed ? next : map;
}

// ---------------------------------------------------------------------------
// Persistence (hydrate on init, persist on every change).
// ---------------------------------------------------------------------------

/** Parse a persisted blob into a `DownloadMap`; `{}` for empty/corrupted. */
function parseStored(raw: string | null): DownloadMap {
  if (raw === null) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as DownloadMap) : {};
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Store.
// ---------------------------------------------------------------------------

interface ReaderDownloadsState {
  downloads: DownloadMap;
  enqueue: (key: string, meta: DownloadMeta) => void;
  setProgress: (key: string, pct: number, bytes: number) => void;
  complete: (key: string, localPaths: string | string[], skipped?: string[]) => void;
  fail: (key: string, reason?: string) => void;
  pause: (key: string, byUser?: boolean, reason?: string) => void;
  remove: (key: string) => void;
  /** Remove any entry whose readableKey maps to the given safe-key dirname. */
  removeBySafeKey: (safeDir: string) => void;
  getDownload: (key: string) => DownloadEntry | undefined;
}

export const useReaderDownloads = create<ReaderDownloadsState>((set, get) => ({
  downloads: {},
  enqueue: (key, meta) => set((s) => ({ downloads: reduceEnqueue(s.downloads, key, meta) })),
  setProgress: (key, pct, bytes) =>
    set((s) => ({ downloads: reduceProgress(s.downloads, key, pct, bytes) })),
  complete: (key, localPaths, skipped) =>
    set((s) => ({ downloads: reduceComplete(s.downloads, key, localPaths, skipped) })),
  fail: (key, reason) => set((s) => ({ downloads: reduceFail(s.downloads, key, reason) })),
  pause: (key, byUser, reason) =>
    set((s) => ({ downloads: reducePause(s.downloads, key, byUser, reason) })),
  remove: (key) => set((s) => ({ downloads: reduceRemove(s.downloads, key) })),
  removeBySafeKey: (safeDir) =>
    set((s) => ({ downloads: reduceRemoveBySafeKey(s.downloads, safeDir) })),
  getDownload: (key) => get().downloads[key],
}));

/**
 * Reader-side selector: the completed offline file paths for a readable, or
 * `null` when there's no finished download. Subscribed to the store so a reader
 * re-renders to its local copy the instant a download completes. The reader
 * indexes into `localPaths` (comics page n / audio track idx / the pdf at [0])
 * and prefixes `file://` to load from disk instead of the network.
 */
export function useOfflineSource(readableKey: string): string[] | null {
  return useReaderDownloads((s) => {
    const entry = s.downloads[readableKey];
    if (!entry || entry.state !== 'done') return null;
    return entry.localPaths && entry.localPaths.length > 0 ? entry.localPaths : null;
  });
}

/** Normalize a stored device path to a `file://` URI (idempotent). */
export function toFileUri(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`;
}

/**
 * Where the current owner's download index is stored (MP7-5): the legacy key
 * when owners were never configured, one key per server + account otherwise,
 * nothing while there is no owner.
 */
export function downloadsStorageKey(slug: string | null | undefined): string | null {
  if (slug === undefined) return DOWNLOADS_STORAGE_KEY;
  return slug === null ? null : `${DOWNLOADS_OWNER_KEY_PREFIX}${slug}`;
}

/** Per-account index keys: `reader/downloads/v2:@<slug>`. */
export const DOWNLOADS_OWNER_KEY_PREFIX = 'reader/downloads/v2:';

// Persist on every change. Fire-and-forget; download state is advisory.
useReaderDownloads.subscribe((s) => {
  const key = downloadsStorageKey(currentDownloadsSlug());
  if (key !== null) void AsyncStorage.setItem(key, JSON.stringify(s.downloads));
});

/**
 * Resolves once the persisted download map has been read back from AsyncStorage.
 * Callers that need to act on the restored state (e.g. reconciling against disk
 * on startup) await this so they don't race the hydration.
 */
let markHydrated!: () => void;
export const downloadsHydrated = new Promise<void>((resolve) => {
  markHydrated = resolve;
});

/**
 * Drop `done` entries whose on-disk offline directory no longer exists. An entry
 * can outlive its files when a copy was deleted by an older build (which removed
 * files but not the store entry), by the OS under storage pressure, or by a
 * sideways reinstall. Without this, the library/Continue-Reading rail shows an
 * OFFLINE badge for a copy the Downloads manager (which scans disk) reports as
 * gone — the two views disagree. Run on startup after hydration.
 */
export async function reconcileDownloadsWithDisk(): Promise<void> {
  let onDisk: Set<string>;
  try {
    const entries = await enumerateOfflineReadables();
    onDisk = new Set(entries.map((e) => e.readableKey)); // dir names = safe-keys
  } catch {
    return; // can't read disk — leave the store untouched
  }
  const map = useReaderDownloads.getState().downloads;
  for (const key of Object.keys(map)) {
    if (map[key]?.state === 'done' && !onDisk.has(safeKey(key))) {
      useReaderDownloads.getState().remove(key);
    }
  }
  // Folders with neither a finished copy nor a store entry (a crash mid-
  // download after the store forgot it) are never shown or swept: drop them.
  // The store is read again for each folder, so a download that starts
  // meanwhile keeps its folder.
  await sweepOrphanOfflineDirs(
    () => new Set(Object.keys(useReaderDownloads.getState().downloads).map(safeKey)),
  ).catch(() => undefined);
  await sweepChunkLeftovers().catch(() => undefined);
}

/**
 * Delete offline content older than the 30-day TTL and clear the matching store
 * entries. Called on app startup and on foreground-resume. Best-effort.
 */
export async function expireOldDownloads(): Promise<number> {
  let removed: string[];
  try {
    removed = await wipeExpiredOfflineReadables();
  } catch {
    return 0;
  }
  for (const safeDir of removed) {
    useReaderDownloads.getState().removeBySafeKey(safeDir);
  }
  return removed.length;
}

// Hydrate from AsyncStorage on module init.
void AsyncStorage.getItem(DOWNLOADS_STORAGE_KEY)
  .then((raw) => {
    const stored = parseStored(raw);
    if (Object.keys(stored).length > 0) {
      useReaderDownloads.setState({ downloads: stored });
    }
  })
  .finally(() => markHydrated());

// ---------------------------------------------------------------------------
// Owner (MP7-5): which account's downloads are in view.
// ---------------------------------------------------------------------------

/** Set once the legacy downloads were moved to the account signed in at upgrade. */
export const DOWNLOADS_MIGRATED_KEY = 'reader/downloads/migrated/v1';

let ready: Promise<void> = downloadsHydrated;

/** Resolves once the current owner's downloads index is loaded. */
export function downloadsReady(): Promise<void> {
  return ready;
}

/** `reader/<dir>/...` (relative or absolute) moved under `reader/<slug>/`. */
function underOwner(path: string, slug: string): string {
  return path.replace(/(^|\/)reader\/(?![@_])/, `$1reader/${slug}/`);
}

/**
 * Move downloads from before accounts were tracked (folders straight under
 * `reader/` and the `reader/downloads/v1` index) to `slug`, once: they belong
 * to the account signed in at upgrade.
 */
async function migrateLegacyDownloads(slug: string): Promise<void> {
  if ((await AsyncStorage.getItem(DOWNLOADS_MIGRATED_KEY).catch(() => null)) !== null) return;
  const fs = ReactNativeBlobUtil.fs;
  const base = readerBaseDir();
  const names: string[] = await fs.ls(base).catch(() => [] as string[]);
  const legacy = names.filter((n) => !n.startsWith('_') && !n.startsWith('@'));
  if (legacy.length > 0) await fs.mkdir(`${base}/${slug}`).catch(() => undefined);
  for (const name of legacy) {
    try {
      await fs.mv(`${base}/${name}`, `${base}/${slug}/${name}`);
      const sidecar = `${base}/${slug}/${name}/offline.json`;
      const raw = await fs.readFile(sidecar, 'utf8').catch(() => null);
      if (typeof raw === 'string' && raw) {
        const m = JSON.parse(raw) as { localPaths?: string[]; coverPath?: string };
        if (Array.isArray(m.localPaths))
          m.localPaths = m.localPaths.map((p) => underOwner(p, slug));
        if (typeof m.coverPath === 'string') m.coverPath = underOwner(m.coverPath, slug);
        await fs.writeFile(sidecar, JSON.stringify(m), 'utf8');
      }
    } catch {
      // One folder that can't move stays where it was (unlisted).
    }
  }
  const legacyMap = parseStored(
    await AsyncStorage.getItem(DOWNLOADS_STORAGE_KEY).catch(() => null),
  );
  if (Object.keys(legacyMap).length > 0) {
    const moved: DownloadMap = {};
    for (const [k, e] of Object.entries(legacyMap)) {
      moved[k] = {
        ...e,
        ...(e.localPath ? { localPath: underOwner(e.localPath, slug) } : {}),
        ...(e.localPaths ? { localPaths: e.localPaths.map((p) => underOwner(p, slug)) } : {}),
      };
    }
    const key = downloadsStorageKey(slug)!;
    const existing = parseStored(await AsyncStorage.getItem(key).catch(() => null));
    await AsyncStorage.setItem(key, JSON.stringify({ ...moved, ...existing }));
  }
  await AsyncStorage.removeItem(DOWNLOADS_STORAGE_KEY).catch(() => undefined);
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, slug).catch(() => undefined);
}

/**
 * Show `owner`'s downloads (null: none, signed out or account not known yet).
 * Running downloads of the previous owner pause first; the new owner's index
 * is loaded, healed against its files and expired. Calls run in order.
 */
/** The owner shown now (null: none or not known). */
let currentOwner: DownloadsOwner | null = null;

export function setDownloadsOwner(owner: DownloadsOwner | null): Promise<void> {
  const slug = owner ? ownerSlug(owner) : null;
  ready = ready
    .catch(() => undefined)
    .then(async () => {
      if (slug === currentDownloadsSlug()) return;
      pauseInFlightForBackground();
      setDownloadsSlug(slug);
      currentOwner = slug !== null ? owner : null;
      let map: DownloadMap = {};
      if (slug !== null && owner !== null) {
        await migrateLegacyDownloads(slug).catch(() => undefined);
        await adoptOwnFolders(owner, slug).catch(() => undefined);
        map = parseStored(await AsyncStorage.getItem(downloadsStorageKey(slug)!).catch(() => null));
      }
      // The owner may have changed again while this one loaded.
      if (currentDownloadsSlug() !== slug) return;
      useReaderDownloads.setState({ downloads: map });
      if (slug !== null) {
        await reconcileDownloadsWithDisk().catch(() => undefined);
        await expireOldDownloads().catch(() => undefined);
      }
    });
  return ready;
}

/** The file in each account's folder saying whose it is (server id, URL, account). */
const OWNER_FILE = 'owner.json';

type OwnerFile = { serverId?: string; serverUrl: string; userId: number };

/** `reader/<from>/...` (relative or absolute) moved under `reader/<to>/`. */
function rehome(path: string, from: string, to: string): string {
  return path.split(`reader/${from}/`).join(`reader/${to}/`);
}

/**
 * Move one account folder (and its index) into another slug of the same
 * account, child by child: sidecar and index paths are rewritten. When the
 * target already has that title, the finished copy wins (a partial target is
 * replaced; a finished one makes the source a duplicate, dropped). A child
 * that can't move (or two partial copies) stays where it is, with its index
 * entry, and the source folder is kept for the next run (R9-3); only a fully
 * moved source is deleted.
 */
async function moveOwnerFolder(from: string, to: string): Promise<void> {
  const fs = ReactNativeBlobUtil.fs;
  const base = readerBaseDir();
  const children: string[] = await fs.ls(`${base}/${from}`).catch(() => [] as string[]);
  await fs.mkdir(`${base}/${to}`).catch(() => undefined);
  const moved = new Set<string>();
  const replaced = new Set<string>();
  const leftover = new Set<string>();
  for (const name of children) {
    if (name === OWNER_FILE) continue;
    const src = `${base}/${from}/${name}`;
    const dst = `${base}/${to}/${name}`;
    if (await fs.exists(dst).catch(() => false)) {
      const srcDone = await fs.exists(`${src}/offline.json`).catch(() => false);
      const dstDone = await fs.exists(`${dst}/offline.json`).catch(() => false);
      // The finished copy wins; of two unfinished ones, the bigger (R10-5),
      // the target on a tie. The loser is deleted, so nothing is kept forever.
      const srcWins = !dstDone && (srcDone || (await folderBytes(src)) > (await folderBytes(dst)));
      try {
        if (!srcWins) {
          await fs.unlink(src);
          continue;
        }
        await fs.unlink(dst);
        replaced.add(name);
      } catch {
        leftover.add(name); // retried on the next owner load
        continue;
      }
    }
    // The sidecar is pointed at the new place before the move, and put back
    // when the move fails: a kill between the two leaves a sidecar the rerun
    // rewrites to the same paths (R10-6).
    const sidecar = `${src}/offline.json`;
    const raw = await fs.readFile(sidecar, 'utf8').catch(() => null);
    let rewrote = false;
    try {
      if (typeof raw === 'string' && raw) {
        const m = JSON.parse(raw) as { localPaths?: string[]; coverPath?: string };
        if (Array.isArray(m.localPaths))
          m.localPaths = m.localPaths.map((p) => rehome(p, from, to));
        if (typeof m.coverPath === 'string') m.coverPath = rehome(m.coverPath, from, to);
        await fs.writeFile(sidecar, JSON.stringify(m), 'utf8');
        rewrote = true;
      }
      await fs.mv(src, dst);
      moved.add(name);
    } catch {
      if (rewrote) await fs.writeFile(sidecar, raw as string, 'utf8').catch(() => undefined);
      leftover.add(name); // stays in the source folder, retried next time
    }
  }
  const old = parseStored(await AsyncStorage.getItem(downloadsStorageKey(from)!).catch(() => null));
  const stay: DownloadMap = {};
  const fresh: DownloadMap = {};
  const keep: DownloadMap = {};
  for (const [k, e] of Object.entries(old)) {
    const child = safeKey(k);
    if (!moved.has(child) && children.includes(child)) {
      // Not moved: a leftover (stays) or a finished duplicate (dropped).
      if (leftover.has(child)) stay[k] = e;
      continue;
    }
    const entry: DownloadEntry = {
      ...e,
      ...(e.localPath ? { localPath: rehome(e.localPath, from, to) } : {}),
      ...(e.localPaths ? { localPaths: e.localPaths.map((p) => rehome(p, from, to)) } : {}),
    };
    if (replaced.has(child)) fresh[k] = entry;
    else keep[k] = entry;
  }
  if (Object.keys(fresh).length + Object.keys(keep).length > 0) {
    const key = downloadsStorageKey(to)!;
    const existing = parseStored(await AsyncStorage.getItem(key).catch(() => null));
    await AsyncStorage.setItem(key, JSON.stringify({ ...keep, ...existing, ...fresh }));
  }
  if (leftover.size > 0) {
    await AsyncStorage.setItem(downloadsStorageKey(from)!, JSON.stringify(stay)).catch(
      () => undefined,
    );
    return;
  }
  await AsyncStorage.removeItem(downloadsStorageKey(from)!).catch(() => undefined);
  await fs.unlink(`${base}/${from}`).catch(() => undefined);
}

/**
 * The same account's downloads made under another key of this server (N8-1):
 * the URL-keyed folder of this address (made before the server sent its id),
 * and any folder whose owner file names this server id and account. They move
 * into `slug`. Then this folder's owner file is (re)written.
 */
async function adoptOwnFolders(owner: DownloadsOwner, slug: string): Promise<void> {
  const fs = ReactNativeBlobUtil.fs;
  const base = readerBaseDir();
  const names: string[] = await fs.ls(base).catch(() => [] as string[]);
  for (const name of names) {
    if (!name.startsWith('@') || name === slug) continue;
    if (await ownsFolder(name, owner)) await moveOwnerFolder(name, slug);
  }
  await fs.mkdir(`${base}/${slug}`).catch(() => undefined);
  const file: OwnerFile = {
    ...(owner.serverId ? { serverId: owner.serverId } : {}),
    serverUrl: owner.serverUrl,
    userId: owner.userId,
  };
  await fs
    .writeFile(`${base}/${slug}/${OWNER_FILE}`, JSON.stringify(file), 'utf8')
    .catch(() => undefined);
}

/**
 * Whether the account folder `name` is `owner`'s (R9-1): its owner file names
 * this account and this server (by id when both have one, else by URL); a
 * folder without one only as this address's URL-keyed folder of this account.
 */
async function ownsFolder(name: string, owner: DownloadsOwner): Promise<boolean> {
  const raw = await ReactNativeBlobUtil.fs
    .readFile(`${readerBaseDir()}/${name}/${OWNER_FILE}`, 'utf8')
    .catch(() => null);
  let o: Partial<OwnerFile> | null;
  try {
    o = typeof raw === 'string' && raw ? (JSON.parse(raw) as Partial<OwnerFile>) : null;
  } catch {
    o = null;
  }
  if (!o) return owner.serverId !== undefined && name === urlSlug(owner);
  if (o.userId !== owner.userId) return false;
  if (o.serverId && owner.serverId) return o.serverId === owner.serverId;
  return (
    !o.serverId &&
    typeof o.serverUrl === 'string' &&
    sameServer({ serverUrl: o.serverUrl }, { serverUrl: owner.serverUrl })
  );
}

/**
 * Bytes under `path`, every file counted (unfinished downloads too), except
 * an account folder's owner file: a folder holding only that is empty (R10-3).
 */
async function folderBytes(path: string, top = true): Promise<number> {
  const fs = ReactNativeBlobUtil.fs;
  if (!(await fs.isDir(path).catch(() => false))) {
    const st = await fs.stat(path).catch(() => null);
    const n = Number(st?.size ?? 0);
    return Number.isFinite(n) ? n : 0;
  }
  let total = 0;
  const children: string[] = await fs.ls(path).catch(() => [] as string[]);
  for (const c of children) {
    if (top && c === OWNER_FILE) continue;
    total += await folderBytes(`${path}/${c}`, false);
  }
  return total;
}

/**
 * Downloads on this device that the signed-in account can't see: other
 * accounts' (or servers') folders, a signed-out leftover, and folders the
 * one-time migration couldn't move. Every file counts, finished or not.
 */
export async function otherAccountsDownloads(): Promise<{ bytes: number; slugs: string[] }> {
  // Only once this account is known and its folders are re-homed (R9-2):
  // before that, its own folders would count (and be removable) as others'.
  await downloadsReady();
  const cur = currentDownloadsSlug();
  if (typeof cur !== 'string') return { bytes: 0, slugs: [] };
  const base = readerBaseDir();
  const names: string[] = await ReactNativeBlobUtil.fs.ls(base).catch(() => [] as string[]);
  const owner = currentOwner;
  const slugs: string[] = [];
  for (const n of names) {
    if (n === cur || n === '_runtime') continue;
    // This account's own leftover (a move that has not finished) is not
    // another account's (R10-5); the next owner load retries it.
    if (owner && n.startsWith('@') && (await ownsFolder(n, owner))) continue;
    slugs.push(n);
  }
  let bytes = 0;
  for (const s of slugs) bytes += await folderBytes(`${base}/${s}`);
  return { bytes, slugs };
}

/**
 * Remove every other account's downloads from this device. Rejects when a
 * folder could not be deleted, so the screen says so instead of "Removed".
 */
export async function removeOtherAccountsDownloads(): Promise<void> {
  const { slugs } = await otherAccountsDownloads();
  let failed = 0;
  for (const s of slugs) {
    try {
      await ReactNativeBlobUtil.fs.unlink(`${readerBaseDir()}/${s}`);
    } catch {
      failed += 1;
      continue;
    }
    const key = s.startsWith('@') ? downloadsStorageKey(s) : null;
    if (key) await AsyncStorage.removeItem(key).catch(() => undefined);
  }
  if (failed > 0) throw new Error(`${failed} folder(s) could not be removed`);
}

/** The signed-in account's downloads, resolved before the account goes (R10-4). */
export type AccountDownloads = { slug: string; owner: DownloadsOwner };

/** This account's downloads target (null: account not known). */
export async function currentAccountDownloads(): Promise<AccountDownloads | null> {
  await downloadsReady();
  const slug = currentDownloadsSlug();
  return typeof slug === 'string' && currentOwner ? { slug, owner: currentOwner } : null;
}

/** Bytes of the signed-in account's own downloads on this device (R9-6). */
export async function currentAccountDownloadsBytes(): Promise<number> {
  const target = await currentAccountDownloads();
  return target ? folderBytes(`${readerBaseDir()}/${target.slug}`) : 0;
}

/**
 * Remove an account's downloads from this device (deleting the account,
 * R9-6): its folder and every other folder its owner file gives to the same
 * account and server (R10-4). Running downloads stop first when it is the
 * one shown. A folder that can't be deleted keeps its index; rejects then.
 */
export async function removeAccountDownloads(target: AccountDownloads): Promise<void> {
  const shown = currentDownloadsSlug() === target.slug;
  if (shown) pauseInFlightForBackground();
  const base = readerBaseDir();
  const names: string[] = await ReactNativeBlobUtil.fs.ls(base).catch(() => [] as string[]);
  const folders = [target.slug];
  for (const n of names) {
    if (n.startsWith('@') && n !== target.slug && (await ownsFolder(n, target.owner))) {
      folders.push(n);
    }
  }
  let failed = 0;
  for (const f of folders) {
    try {
      await ReactNativeBlobUtil.fs.unlink(`${base}/${f}`);
    } catch {
      failed += 1; // its index (shown or stored) stays as it is (R11-3)
      continue;
    }
    // Only once the files are gone: the shown map persists to this index.
    if (shown && f === target.slug && currentDownloadsSlug() === target.slug) {
      useReaderDownloads.setState({ downloads: {} });
    }
    await AsyncStorage.removeItem(downloadsStorageKey(f)!).catch(() => undefined);
  }
  if (failed > 0) throw new Error(`${failed} folder(s) could not be removed`);
}

/**
 * The stored reader manifest of a FINISHED offline download, addressed the way
 * the reader route is (`fileId`, or `volumeId` for audio and paged volumes
 * opened by volume). Null when there's no finished copy with a stored
 * manifest. Waits for the download map to hydrate first.
 */
export async function loadOfflineManifest(params: {
  fileId?: number;
  volumeId?: number;
}): Promise<ReaderManifest | null> {
  await downloadsReady();
  const isDone = (key: string) => useReaderDownloads.getState().downloads[key]?.state === 'done';
  if (params.fileId !== undefined) {
    const key = buildReadableKey({ kind: 'page', fileId: params.fileId });
    return isDone(key) ? readStoredReaderManifest(key) : null;
  }
  if (params.volumeId === undefined) return null;
  const audioKey = buildReadableKey({ kind: 'audio', volumeId: params.volumeId });
  if (isDone(audioKey)) {
    const audio = await readStoredReaderManifest(audioKey);
    if (audio) return audio;
  }
  const all = await listStoredReaderManifests();
  return all.find((m) => m.volumeId === params.volumeId && isDone(m.readableKey)) ?? null;
}

/** What the caller passes alongside the readableKey to drive a real download. */
export interface DownloadOptions extends DownloadMeta {
  /** Backend base URL (from the auth creds). */
  serverUrl: string;
  /** Session bearer (from the auth creds). */
  token: string;
}

export type DownloadActionResult =
  | { ok: true; /** EPUB pages left to the server (not saved offline). */ skipped?: number }
  | { ok: false; reason: string };

/**
 * Keys with an in-flight `downloadReadable` orchestration. Used to prevent a
 * foreground resume (`resumeInterruptedDownloads`) from double-starting a
 * download that is already running for the same readable. Module-level because
 * the orchestration is module-scoped (not stored), and a resume can be triggered
 * concurrently with an in-progress user-initiated download.
 */
const inFlight = new Set<string>();

/**
 * Per-key cancel functions for the CURRENTLY in-flight native transfer. An
 * orchestration registers its current rnbu task's `.cancel()` here (keyed by
 * `readableKey`) while a file is downloading, and clears it when the fetch
 * settles. `pauseInFlightForBackground()` reads this to proactively stop a
 * running transfer on app background — otherwise iOS suspends the NSURLSession
 * and RESTARTS it from 0 on foreground (the bug this fixes). The partial bytes
 * stay on disk (rnbu writes directly to the target path), so the foreground
 * resume continues via HTTP Range instead of starting over.
 */
const cancelHandlers = new Map<string, () => void>();

/**
 * Keys we deliberately cancelled for app-background. A cancel rejects the
 * in-flight fetch, which `runDownload`'s catch would otherwise treat as a
 * transient blip and RETRY (2 more attempts) while the app is suspended. This
 * flag tells `runDownload` to stop retrying immediately and settle as `paused`,
 * keeping the partial for the foreground Range-resume. Cleared once consumed.
 */
const backgroundCancelled = new Set<string>();

/** Keys the user paused while they were running (see `pauseDownload`). */
const userPauseRequested = new Set<string>();

/**
 * Whether an `AppState` transition should cancel in-flight downloads.
 *
 * Leaving the foreground (`'background'`/`'inactive'`) cancels + pauses the
 * transfer so a foreground task can't be silently restarted from 0 by iOS —
 * BUT only off iOS. On iOS the download uses a background NSURLSession
 * (`rnbuDownloadConfig`) that the OS carries across suspension, so cancelling
 * it would defeat the whole point. Pure so it's unit-testable.
 */
export function shouldCancelInFlightOnAppState(status: AppStateStatus): boolean {
  if (Platform.OS === 'ios') return false;
  return status === 'background' || status === 'inactive';
}

/**
 * Download a readable's files to device storage, tracking progress in the store.
 *
 * Orchestration: enqueue (`queued`) → fetch the reader manifest for this
 * readable (the rail only has the `readableKey`) → run the real file download
 * (`features/reader/lib/offline-download`), forwarding aggregate progress to the
 * store (`downloading`) → mark `done` with the resolved `localPaths`, or `error`
 * on any failure (manifest fetch, unsupported format, or download IO).
 *
 * A terminal reason (`TERMINAL_DOWNLOAD_REASONS`) wipes the entry and comes
 * back in the result; `insufficient-storage` (the EPUB didn't fit) leaves an
 * `error` entry, keeping finished entries for a later retry.
 */
export async function downloadReadable(
  key: string,
  opts: DownloadOptions,
): Promise<DownloadActionResult> {
  // A resume (or a re-tap) must not double-start a download already running for
  // this readable — that would race two writers onto the same on-disk files.
  if (inFlight.has(key)) return { ok: false, reason: 'in-flight' };
  // Downloads belong to a known account (MP7-5): none starts while signed out
  // or before the account of a fresh sign-in is known.
  if (!downloadsOwnerReady()) return { ok: false, reason: 'not-signed-in' };
  inFlight.add(key);
  // Clear any stale background-cancel flag from a prior run before starting.
  backgroundCancelled.delete(key);
  try {
    return await runDownload(key, opts);
  } finally {
    inFlight.delete(key);
    cancelHandlers.delete(key);
    backgroundCancelled.delete(key);
    userPauseRequested.delete(key);
  }
}

/** Store methods that do nothing: a download's writes after its owner changed. */
const NO_OP_STORE: ReaderDownloadsState = {
  downloads: {},
  enqueue: () => undefined,
  setProgress: () => undefined,
  complete: () => undefined,
  fail: () => undefined,
  pause: () => undefined,
  remove: () => undefined,
  removeBySafeKey: () => undefined,
  getDownload: () => undefined,
};

async function runDownload(key: string, opts: DownloadOptions): Promise<DownloadActionResult> {
  // Writes go to the owner this download started for: after an account
  // switch (its run is being cancelled) a late progress, pause, completion or
  // wipe must not touch the new account's index or files (N8-4).
  const startSlug = currentDownloadsSlug();
  const mine = () => currentDownloadsSlug() === startSlug;
  const own = (): ReaderDownloadsState => (mine() ? useReaderDownloads.getState() : NO_OP_STORE);
  const store = own();
  const { serverUrl, token, ...meta } = opts;
  store.enqueue(key, meta);

  // Honor "download on Wi-Fi only": refuse on a confirmed cellular connection.
  const settings = await loadOfflineSettings();
  if (!(await networkAllowsDownload(settings.wifiOnly))) {
    store.fail(key, 'wifi-required');
    return { ok: false, reason: 'wifi-required' };
  }

  // Refuse when storage is critically low (< 10% free) so a download can't fill
  // the device. A null reading (can't determine) is treated as OK.
  const freeFrac = await freeDiskFraction();
  if (freeFrac != null && freeFrac < MIN_FREE_DISK_FRACTION) {
    store.fail(key, 'insufficient-storage');
    return { ok: false, reason: 'insufficient-storage' };
  }

  // Retry an interrupted download a few times (network blip / partial transfer).
  // On TERMINAL failure (`TERMINAL_DOWNLOAD_REASONS`) wipe
  // the partial immediately — a re-download would just fail the same way. On
  // TRANSIENT exhaustion, PAUSE and KEEP the partial on disk so the byte-range
  // resume (resumableFetchFile) can pick up where it left off; never wipe a
  // transient failure.
  const client = createApiClient({
    serverUrl,
    token,
    refreshToken: '',
    expiresAt: '',
    certFingerprint: null,
  });
  const parsed = parseReadableKey(key);
  const qs = parsed.kind === 'audio' ? `volumeId=${parsed.volumeId}` : `fileId=${parsed.fileId}`;

  let lastReason = 'download-failed';
  let terminal = false;
  for (let attempt = 1; attempt <= DOWNLOAD_MAX_ATTEMPTS; attempt++) {
    // Paused (by the user or for app-background) before this attempt started.
    if (backgroundCancelled.has(key)) break;
    try {
      const raw = await client.get(`/api/reader/manifest?${qs}`);
      const manifest = ReaderManifest.parse(raw);
      const res = await downloadFiles({
        manifest,
        serverUrl,
        token,
        coverUrl: meta.coverUrl ?? null,
        ...(meta.title !== undefined ? { title: meta.title } : {}),
        ...(meta.contentType !== undefined ? { contentType: meta.contentType } : {}),
        ...(meta.seriesName !== undefined ? { seriesName: meta.seriesName } : {}),
        onProgress: (pct, bytes) => {
          // A pause landed mid-transfer: keep the entry paused, not downloading.
          if (backgroundCancelled.has(key)) return;
          own().setProgress(key, pct, bytes);
        },
        // Register the current native task's cancel so a background event can
        // stop the transfer (the partial stays on disk for the Range-resume).
        // A pause requested before the task existed cancels it right away.
        onTask: (cancel) => {
          cancelHandlers.set(key, cancel);
          if (backgroundCancelled.has(key)) cancel();
        },
      });
      if (res.ok) {
        own().complete(key, res.localPaths, res.skipped);
        return res.skipped && res.skipped.length > 0
          ? { ok: true, skipped: res.skipped.length }
          : { ok: true };
      }
      lastReason = res.reason;
      // Terminal reasons: not worth retrying or keeping a partial for.
      if (TERMINAL_DOWNLOAD_REASONS.includes(res.reason)) {
        terminal = true;
        break;
      }
      if (res.reason === 'insufficient-storage') {
        own().fail(key, 'insufficient-storage');
        return { ok: false, reason: 'insufficient-storage' };
      }
    } catch {
      lastReason = 'download-failed';
    }
    // A deliberate background-cancel (or user pause) is transient but must NOT
    // retry — stop now and settle as `paused`, keeping the partial.
    if (backgroundCancelled.has(key)) break;
    if (attempt < DOWNLOAD_MAX_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }

  if (terminal) {
    // Wipe the partial + entry — a re-download would just fail again.
    if (mine()) await deleteOfflineReadable(key);
    own().remove(key);
    return { ok: false, reason: lastReason };
  }
  // Transient: KEEP the partial on disk and PAUSE so a trigger resumes it
  // (byte-resume continues from the on-disk offset). Never wipe here. A user
  // pause keeps its flag so the automatic triggers leave it paused.
  // A pause the user or the app asked for has no failure to report; retries
  // that ran out keep why, for the Downloads row.
  const stopped = userPauseRequested.has(key) || backgroundCancelled.has(key);
  own().pause(key, userPauseRequested.has(key), stopped ? undefined : lastReason);
  return { ok: false, reason: lastReason };
}

/**
 * Restart any download left interrupted by a background/suspend.
 *
 * A download orchestrated by `downloadReadable` is in-memory JS — when the app
 * is backgrounded mid-transfer the native fetch is suspended, and an entry can
 * be left at `queued`/`downloading`/`paused` with no live orchestration to
 * finish it. The triggers wired in `App.tsx` (cold start, foreground, and an
 * offline→online transition) call this to re-run `downloadReadable` for every
 * such entry NOT already in-flight, reusing the entry's stored meta. Each file
 * RESUMES from its on-disk byte offset via `resumableFetchFile` (HTTP Range) —
 * complete files are skipped, a partial continues where it left off.
 *
 * Best-effort: each key is attempted independently, errors are swallowed, and
 * this never throws. Runs sequentially to avoid hammering the server with a
 * burst of concurrent transfers on foreground.
 */
export async function resumeInterruptedDownloads(creds: {
  serverUrl: string;
  token: string;
}): Promise<void> {
  const map = useReaderDownloads.getState().downloads;
  const stuck = Object.entries(map).filter(([key, e]) => shouldAutoResume(e) && !inFlight.has(key));
  for (const [key] of stuck) {
    // Re-read: the user may have paused or removed it while earlier keys ran.
    const entry = useReaderDownloads.getState().downloads[key];
    if (!entry || !shouldAutoResume(entry)) continue;
    try {
      await downloadReadable(key, optionsFromEntry(entry, creds));
    } catch {
      /* best-effort per key — never let one stuck download block the rest */
    }
  }
}

/** Download options rebuilt from an entry's stored meta (resume / retry). */
export function optionsFromEntry(
  entry: DownloadEntry,
  creds: { serverUrl: string; token: string },
): DownloadOptions {
  return {
    serverUrl: creds.serverUrl,
    token: creds.token,
    ...(entry.title !== undefined ? { title: entry.title } : {}),
    ...(entry.contentType !== undefined ? { contentType: entry.contentType } : {}),
    ...(entry.seriesName !== undefined ? { seriesName: entry.seriesName } : {}),
    ...(entry.coverUrl !== undefined ? { coverUrl: entry.coverUrl } : {}),
    ...(entry.volumeLabel !== undefined ? { volumeLabel: entry.volumeLabel } : {}),
    ...(entry.seriesId !== undefined ? { seriesId: entry.seriesId } : {}),
  };
}

/**
 * Resume a paused download or retry a failed one (the Downloads manager's
 * Resume / Retry). Re-runs the orchestration with the entry's stored meta; the
 * byte resume continues from the on-disk offset. No-op for unknown keys.
 */
export async function retryDownload(
  key: string,
  creds: { serverUrl: string; token: string },
): Promise<DownloadActionResult> {
  const entry = useReaderDownloads.getState().downloads[key];
  if (!entry) return { ok: false, reason: 'unknown' };
  return downloadReadable(key, optionsFromEntry(entry, creds));
}

/**
 * Pause a download at the user's request: cancel the live native task (the
 * partial stays on disk for the byte resume), stop the retry loop and mark the
 * entry paused with `userPaused`, so foreground / reconnect triggers leave it
 * paused until the user resumes it. Works for queued and running entries.
 */
export function pauseDownload(key: string): void {
  const entry = useReaderDownloads.getState().downloads[key];
  if (!entry || entry.state === 'done') return;
  if (inFlight.has(key)) {
    userPauseRequested.add(key);
    backgroundCancelled.add(key);
    const cancel = cancelHandlers.get(key);
    if (cancel) {
      try {
        cancel();
      } catch {
        /* already settled */
      }
    }
  }
  useReaderDownloads.getState().pause(key, true);
}

/**
 * Drop an unfinished download entirely: stop it, delete its partial files and
 * forget the entry (the manager's Remove on an in-progress item).
 */
export async function discardDownload(key: string): Promise<void> {
  pauseDownload(key);
  await deleteOfflineReadable(key);
  useReaderDownloads.getState().remove(key);
}

/** Pause every download that is not finished (the manager's "Pause all"). */
export function pauseAllDownloads(): void {
  for (const [key, e] of Object.entries(useReaderDownloads.getState().downloads)) {
    if (e.state !== 'done') pauseDownload(key);
  }
}

/**
 * Proactively stop every in-flight download because the app is going to the
 * BACKGROUND, and mark each `paused`.
 *
 * Why this exists: when a transfer is actively RUNNING and iOS suspends the app,
 * the native NSURLSession is suspended and — on foreground — RESTARTS the
 * transfer from byte 0. Because the entry is still `inFlight`,
 * `resumeInterruptedDownloads` skips it, so the user sees a download that was at
 * 20% start over. To prevent that, we cancel the native task here (rnbu writes
 * directly to the target path, so the PARTIAL bytes remain on disk) and mark the
 * entry `paused`. The subsequent foreground/online trigger then runs
 * `resumeInterruptedDownloads`, which Range-resumes from the on-disk offset
 * (`resumableFetchFile`) instead of restarting.
 *
 * The cancel rejects the in-flight `downloadReadable`, whose `finally` clears
 * `inFlight`; the `backgroundCancelled` flag stops its retry loop so it settles
 * as `paused` (a background-cancel is transient, never `error`). We also pause
 * the entry directly here so it ends `paused` even if the orchestration's own
 * pause races. Best-effort — never throws.
 */
export function pauseInFlightForBackground(): void {
  for (const key of Array.from(inFlight)) {
    // Mark so the orchestration's retry loop stops and settles as `paused`.
    backgroundCancelled.add(key);
    // Pause the entry now (transient, not an error) — keeps pct/bytes + partial.
    try {
      useReaderDownloads.getState().pause(key);
    } catch {
      /* best-effort */
    }
    // Cancel the live native task; its rejection unwinds the orchestration.
    const cancel = cancelHandlers.get(key);
    if (cancel) {
      try {
        cancel();
      } catch {
        /* already settled — nothing to cancel */
      }
    }
  }
}
