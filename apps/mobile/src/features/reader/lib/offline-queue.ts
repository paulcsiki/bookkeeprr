// AsyncStorage-backed write queue for reading-progress commits that fail while
// the device is offline (or the server is unreachable). When `useReadingProgress`
// can't PUT a position to `/api/reader/progress/<key>`, it enqueues the intended
// write here; a later `flushQueue` (triggered on reconnect / app-foreground by
// `ProgressQueueFlusher`) drains the queue by re-issuing each write via an
// injected `putFn`.
//
// Last write wins per readable: a newer write replaces the queued one, except
// that a queued finish is kept ahead of a later write so the server still
// records the finish (exactly what it would have seen online).
//
// All logic is pure over an injected `putFn` + AsyncStorage so it can be
// unit-tested at the storage boundary. A corrupted blob is treated as an empty
// queue: progress is advisory, never a source of truth.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ProgressPutBody } from '@/api/schemas';
import { FINISH_THRESHOLD } from './loc';
import { sameServer } from '@/auth/live-session';

export const OFFLINE_QUEUE_KEY = 'reader/offline-progress-queue/v2';
/** Older builds' queue (entries not tied to a server/account); migrated once. */
export const LEGACY_QUEUE_KEY = 'reader/offline-progress-queue/v1';

/** Queued writes older than this are dropped instead of sent. */
export const QUEUE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const expired = (e: ProgressEntry, now: number): boolean => now - e.at > QUEUE_MAX_AGE_MS;

/** A single deferred progress write: the PUT body for `readableKey`. */
export interface ProgressEntry {
  /** The server and account the write belongs to; only that session sends it. */
  serverUrl: string;
  /** The server's stable id when known: another address of it matches (N8-1). */
  serverId?: string;
  /** Null when the account wasn't known yet (then any account on the server). */
  userId: number | null;
  readableKey: string;
  body: ProgressPutBody;
  /** epoch ms the write was attempted; used for ordering / debugging. */
  at: number;
}

/** Outcome of a flush: how many entries were sent vs. left for next time. */
export interface FlushResult {
  flushed: number;
  remaining: number;
}

const isEntry = (e: unknown): e is ProgressEntry =>
  typeof e === 'object' &&
  e !== null &&
  typeof (e as ProgressEntry).readableKey === 'string' &&
  typeof (e as ProgressEntry).serverUrl === 'string' &&
  typeof (e as ProgressEntry).body === 'object' &&
  (e as ProgressEntry).body !== null;

/** Load the persisted queue. Returns `[]` for an empty or corrupted store. */
export async function loadQueue(): Promise<ProgressEntry[]> {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    // Entries from the older shape (no PUT body) can't be replayed: drop them.
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

async function saveQueue(entries: ProgressEntry[]): Promise<void> {
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(entries));
}

// Every read-modify-write runs one at a time, so concurrent commits from
// several readers (or a commit racing a flush) never drop each other's writes.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

// Per-readable lock: a replayed write and a live write of the same readable
// never overlap, so an older position can't reach the server after a newer
// one. Live writes take it around their PUT (+ queue update); the flush takes
// it around its "still queued?" check and PUT.
const readableChains = new Map<string, Promise<unknown>>();

/** Run `fn` once every earlier write of `readableKey` has settled. */
export function withReadableLock<T>(readableKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = readableChains.get(readableKey) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  readableChains.set(readableKey, tail);
  void tail.then(() => {
    if (readableChains.get(readableKey) === tail) readableChains.delete(readableKey);
  });
  return run;
}

const isFinish = (e: ProgressEntry): boolean => e.body.position >= FINISH_THRESHOLD;

/** Same readable, same server and account. */
const sameSlot = (
  a: ProgressEntry,
  b: Pick<ProgressEntry, 'serverUrl' | 'userId' | 'readableKey'>,
) => a.readableKey === b.readableKey && a.serverUrl === b.serverUrl && a.userId === b.userId;

type Who = Pick<ProgressEntry, 'serverUrl' | 'userId'> & { serverId?: string | undefined };

const sameAccount = (e: ProgressEntry, who: Who): boolean =>
  sameServer(e, who) && e.userId === who.userId;

/**
 * Remove queued writes: the given account's (explicit sign-out), plus with
 * `untagged` that server's writes queued before any account was known; or
 * all of them when no account is given.
 */
export function clearQueue(who?: Who, opts: { untagged?: boolean } = {}): Promise<void> {
  return serial(async () => {
    const queue = await loadQueue();
    const goes = (e: ProgressEntry): boolean =>
      !who ||
      sameAccount(e, who) ||
      (opts.untagged === true && sameServer(e, who) && e.userId === null);
    await saveQueue(queue.filter((e) => !goes(e)));
  });
}

/**
 * Remove writes queued before the account was known (a 401 sign-out: with
 * the session gone they can no longer be attributed to anyone).
 */
export function dropUntagged(): Promise<void> {
  return serial(async () => {
    const queue = await loadQueue();
    const next = queue.filter((e) => e.userId !== null);
    if (next.length !== queue.length) await saveQueue(next);
  });
}

/** Queue a deferred progress write (last write wins per readable, finishes kept). */
export function enqueueProgress(entry: ProgressEntry): Promise<void> {
  return serial(async () => {
    const queue = await loadQueue();
    const same = queue.filter((e) => sameSlot(e, entry));
    const others = queue.filter((e) => !sameSlot(e, entry));
    // Keep the most recent queued finish when this write isn't one itself.
    const finish = isFinish(entry) ? undefined : [...same].reverse().find(isFinish);
    await saveQueue([...others, ...(finish ? [finish] : []), entry]);
  });
}

/**
 * Move writes queued by older builds into this queue (once, then the old key
 * is removed). Entries that predate account tagging adopt the given (current)
 * server and account; entries already tagged keep their own. Entries without
 * a PUT body can't be replayed and are dropped.
 */
export function migrateLegacyQueue(current: Who): Promise<void> {
  return serial(async () => {
    const raw = await AsyncStorage.getItem(LEGACY_QUEUE_KEY);
    if (raw === null) return;
    let legacy: unknown[] = [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) legacy = parsed;
    } catch {
      /* corrupted: nothing to keep */
    }
    const adopted: ProgressEntry[] = [];
    for (const item of legacy) {
      if (typeof item !== 'object' || item === null) continue;
      const e = item as Partial<ProgressEntry>;
      if (typeof e.readableKey !== 'string' || typeof e.body !== 'object' || e.body === null) {
        continue;
      }
      const tagged = typeof e.serverUrl === 'string';
      adopted.push({
        serverUrl: tagged ? e.serverUrl! : current.serverUrl,
        userId: tagged ? (e.userId ?? null) : current.userId,
        readableKey: e.readableKey,
        body: e.body,
        at: typeof e.at === 'number' ? e.at : Date.now(),
      });
    }
    if (adopted.length > 0) await saveQueue([...(await loadQueue()), ...adopted]);
    await AsyncStorage.removeItem(LEGACY_QUEUE_KEY);
  });
}

/**
 * Forget a readable's queued writes (a newer live write reached the server),
 * for the given server and account only (omitted = every account).
 */
export function dropQueued(readableKey: string, who?: Who): Promise<void> {
  return serial(async () => {
    const queue = await loadQueue();
    const covers = (e: ProgressEntry): boolean =>
      e.readableKey === readableKey && (!who || sameAccount(e, who));
    const next = queue.filter((e) => !covers(e));
    if (next.length !== queue.length) await saveQueue(next);
  });
}

const sameEntry = (a: ProgressEntry, b: ProgressEntry): boolean =>
  sameSlot(a, b) && a.at === b.at && a.body.position === b.body.position;

/**
 * Where a write-ahead entry stands: still `queued`, `superseded` by a newer
 * write of the same readable and account, or `gone` (sent, dropped).
 */
export async function queuedState(entry: ProgressEntry): Promise<'queued' | 'superseded' | 'gone'> {
  const queue = await serial(loadQueue);
  if (queue.some((e) => sameEntry(e, entry))) return 'queued';
  return queue.some((e) => sameSlot(e, entry) && e.at >= entry.at) ? 'superseded' : 'gone';
}

/**
 * A write reached the server: remove it and anything older queued for the
 * same readable and account, but never a newer write queued meanwhile.
 */
export function removeThrough(entry: ProgressEntry): Promise<void> {
  return serial(async () => {
    const queue = await loadQueue();
    const next = queue.filter((e) => !(sameSlot(e, entry) && e.at <= entry.at));
    if (next.length !== queue.length) await saveQueue(next);
  });
}

let flushing: Promise<FlushResult> | null = null;

/**
 * Drain the queue by calling `putFn` per entry in order. Entries whose `putFn`
 * resolves are removed; entries whose `putFn` rejects are retained, and so are
 * the later entries for that readable (unsent, to keep their order). Writes
 * queued while the flush is sending are kept. Overlapping calls share one run.
 */
/** How a replayed write went: `stale` = the server kept newer progress. */
export type ReplayOutcome = { stale: boolean };

export function flushQueue(
  /**
   * Send one entry. `stamped` = send it as a replay with its time (the server
   * may call it stale); unstamped = it is this device's own write following
   * one that just applied, so it must apply too.
   */
  putFn: (entry: ProgressEntry, opts: { stamped: boolean }) => Promise<ReplayOutcome | void>,
  /** Which entries this session may send (its server and account); the rest stay. */
  match: (entry: ProgressEntry) => boolean = () => true,
  /** A failure retrying can't fix (a rejected write): drop the entry, don't keep it. */
  isPermanent: (err: unknown) => boolean = () => false,
): Promise<FlushResult> {
  if (flushing) return flushing;
  const run = (async (): Promise<FlushResult> => {
    const now = Date.now();
    const all = await serial(loadQueue);
    // Writes older than 30 days are dropped, never sent.
    const done: ProgressEntry[] = all.filter((e) => expired(e, now));
    const snapshot = all.filter((e) => match(e) && !expired(e, now));
    if (snapshot.length === 0 && done.length === 0) return { flushed: 0, remaining: all.length };
    const sent: ProgressEntry[] = [];
    const blocked = new Set<string>();
    // A readable's writes replay oldest first (a tagged and an untagged one
    // alike: this session made both). Once one applied, the later ones are
    // this device's own follow-ups (e.g. a reread after a kept finish): the
    // applied one stamped the row with server time, so they go unstamped or
    // they would all be judged stale. If the first was stale, newer progress
    // exists elsewhere and the rest stay stamped.
    snapshot.sort((a, b) => a.at - b.at);
    const applied = new Set<string>();
    for (const entry of snapshot) {
      if (blocked.has(entry.readableKey)) continue;
      await withReadableLock(entry.readableKey, async () => {
        // Skip an entry a newer live write already superseded (dropQueued).
        const current = await serial(loadQueue);
        if (!current.some((e) => sameEntry(e, entry))) return;
        try {
          const outcome = await putFn(entry, { stamped: !applied.has(entry.readableKey) });
          if (!outcome || !outcome.stale) applied.add(entry.readableKey);
          sent.push(entry);
        } catch (err) {
          // Rejected for good (e.g. the file no longer exists): drop it.
          if (isPermanent(err)) done.push(entry);
          else blocked.add(entry.readableKey);
        }
      });
    }
    return serial(async () => {
      const current = await loadQueue();
      const gone = [...sent, ...done];
      const left = current.filter((e) => !gone.some((s) => sameEntry(s, e)));
      await saveQueue(left);
      return { flushed: sent.length, remaining: left.length };
    });
  })();
  flushing = run;
  void run.finally(() => {
    if (flushing === run) flushing = null;
  });
  return run;
}

/**
 * Stamp the server's stable id on queued writes made for `serverUrl` before
 * it was known (R9-4), so they flush and clear from any address of it.
 */
export function stampServerId(serverUrl: string, serverId: string): Promise<void> {
  return serial(async () => {
    const queue = await loadQueue();
    let changed = false;
    const next = queue.map((e) => {
      if (e.serverId || !sameServer(e, { serverUrl })) return e;
      changed = true;
      return { ...e, serverId };
    });
    if (changed) await saveQueue(next);
  });
}
