import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  withReadableLock,
  clearQueue,
  dropUntagged,
  migrateLegacyQueue,
  LEGACY_QUEUE_KEY,
  removeThrough,
  queuedState,
  enqueueProgress,
  loadQueue,
  flushQueue,
  dropQueued,
  OFFLINE_QUEUE_KEY,
  type ProgressEntry,
} from '@/features/reader/lib/offline-queue';
import type { ProgressPutBody } from '@/api/schemas';

const body = (position: number, over: Partial<ProgressPutBody> = {}): ProgressPutBody => ({
  position,
  locator: { page: Math.round(position * 100) },
  seriesId: 1,
  volumeId: 2,
  libraryFileId: 1,
  contentType: 'manga',
  deviceId: 'dev',
  deviceName: 'phone',
  ...over,
});

// Recent: entries older than 30 days are expired.
const T0 = Date.now() - 60_000;
const who = { serverUrl: 'https://srv', userId: 1 };
const entryA: ProgressEntry = {
  ...who,
  readableKey: 'page:file:1',
  body: body(0.25),
  at: T0 + 1000,
};
const entryB: ProgressEntry = {
  ...who,
  readableKey: 'audio:vol:2',
  body: body(0.5, { locator: { sec: 120 }, libraryFileId: null, contentType: 'audiobook' }),
  at: T0 + 2000,
};

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('offline-queue', () => {
  it('starts empty', async () => {
    expect(await loadQueue()).toEqual([]);
  });

  it('enqueueProgress appends entries for different readables in order', async () => {
    await enqueueProgress(entryA);
    await enqueueProgress(entryB);
    expect(await loadQueue()).toEqual([entryA, entryB]);
  });

  it('keeps only the latest write per readable (last write wins)', async () => {
    await enqueueProgress(entryA);
    await enqueueProgress(entryB);
    const later = { ...entryA, body: body(0.4), at: T0 + 3000 };
    await enqueueProgress(later);
    expect(await loadQueue()).toEqual([entryB, later]);
  });

  it('keeps a queued finish ahead of a later restart, so the finish still reaches the server', async () => {
    const finish = { ...entryA, body: body(1), at: T0 + 2000 };
    await enqueueProgress(entryA);
    await enqueueProgress(finish);
    const restart = { ...entryA, body: body(0.05), at: T0 + 3000 };
    await enqueueProgress(restart);
    expect(await loadQueue()).toEqual([finish, restart]);
    // A newer position after the restart still replaces the restart only.
    const further = { ...entryA, body: body(0.1), at: T0 + 4000 };
    await enqueueProgress(further);
    expect(await loadQueue()).toEqual([finish, further]);
  });

  it('concurrent enqueues do not lose writes', async () => {
    await Promise.all([enqueueProgress(entryA), enqueueProgress(entryB)]);
    expect(await loadQueue()).toHaveLength(2);
  });

  it('dropQueued forgets a readable once a live write reached the server', async () => {
    await enqueueProgress(entryA);
    await enqueueProgress(entryB);
    await dropQueued('page:file:1');
    expect(await loadQueue()).toEqual([entryB]);
  });

  it('tolerates a corrupted blob (resets to empty)', async () => {
    await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, 'not json{');
    expect(await loadQueue()).toEqual([]);
    await enqueueProgress(entryA);
    expect(await loadQueue()).toEqual([entryA]);
  });

  it('flushQueue drains the whole queue on success', async () => {
    await enqueueProgress(entryA);
    await enqueueProgress(entryB);
    const seen: ProgressEntry[] = [];
    const putFn = jest.fn(async (e: ProgressEntry) => {
      seen.push(e);
    });
    const result = await flushQueue(putFn);
    expect(seen).toEqual([entryA, entryB]);
    expect(result).toEqual({ flushed: 2, remaining: 0 });
    expect(await loadQueue()).toEqual([]);
  });

  it('flushQueue retains entries that fail, drops the ones that succeed', async () => {
    await enqueueProgress(entryA);
    await enqueueProgress(entryB);
    const putFn = jest.fn(async (e: ProgressEntry) => {
      if (e.readableKey === entryB.readableKey) throw new Error('offline');
    });
    const result = await flushQueue(putFn);
    expect(result).toEqual({ flushed: 1, remaining: 1 });
    expect(await loadQueue()).toEqual([entryB]);
  });

  it('after a failed write, later writes for that readable wait (order is kept)', async () => {
    const finish = { ...entryA, body: body(1), at: T0 + 2000 };
    const restart = { ...entryA, body: body(0.05), at: T0 + 3000 };
    await enqueueProgress(finish);
    await enqueueProgress(restart);
    const putFn = jest.fn(async (e: ProgressEntry) => {
      if (e.body.position === 1) throw new Error('offline');
    });
    const result = await flushQueue(putFn);
    expect(putFn).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ flushed: 0, remaining: 2 });
    expect(await loadQueue()).toEqual([finish, restart]);
  });

  it('keeps writes queued while a flush is sending', async () => {
    await enqueueProgress(entryA);
    const putFn = jest.fn(async () => {
      await enqueueProgress(entryB);
    });
    await flushQueue(putFn);
    expect(await loadQueue()).toEqual([entryB]);
  });

  it('only flushes the current account on the current server; keeps the rest', async () => {
    const otherUser = { ...entryA, userId: 2, readableKey: 'page:file:9' };
    const otherServer = { ...entryA, serverUrl: 'https://other', readableKey: 'page:file:8' };
    await enqueueProgress(entryA);
    await enqueueProgress(otherUser);
    await enqueueProgress(otherServer);
    const sent: string[] = [];
    const res = await flushQueue(
      async (e) => {
        sent.push(e.readableKey);
      },
      (e) => e.serverUrl === 'https://srv' && e.userId === 1,
    );
    expect(sent).toEqual(['page:file:1']);
    expect(res).toEqual({ flushed: 1, remaining: 2 });
    expect(await loadQueue()).toEqual([otherUser, otherServer]);
  });

  it('the same readable queued by two accounts keeps both writes', async () => {
    await enqueueProgress(entryA);
    const other = { ...entryA, userId: 2, body: body(0.9) };
    await enqueueProgress(other);
    expect(await loadQueue()).toEqual([entryA, other]);
  });

  it("clearQueue removes only the given account's writes (explicit sign-out)", async () => {
    const other = { ...entryA, userId: 2 };
    const otherServer = { ...entryA, serverUrl: 'https://other' };
    await enqueueProgress(entryA);
    await enqueueProgress(other);
    await enqueueProgress(otherServer);
    await clearQueue({ serverUrl: 'https://srv', userId: 1 });
    expect(await loadQueue()).toEqual([other, otherServer]);
  });

  it('removeThrough drops a sent write and older ones, never a newer write queued meanwhile', async () => {
    const finish = { ...entryA, body: body(1), at: T0 + 2000 };
    const sent = { ...entryA, body: body(0.05), at: T0 + 3000 };
    await enqueueProgress(finish);
    await enqueueProgress(sent);
    const newer = { ...entryA, body: body(0.1), at: T0 + 4000 };
    await enqueueProgress(newer); // replaces `sent`, keeps `finish`
    await removeThrough(sent);
    expect(await loadQueue()).toEqual([newer]);
  });

  it('queuedState tells queued, superseded and gone apart', async () => {
    await enqueueProgress(entryA);
    expect(await queuedState(entryA)).toBe('queued');
    const newer = { ...entryA, body: body(0.4), at: T0 + 5000 };
    await enqueueProgress(newer);
    expect(await queuedState(entryA)).toBe('superseded');
    await removeThrough(newer);
    expect(await queuedState(entryA)).toBe('gone');
  });

  it('dropUntagged removes writes queued before the account was known', async () => {
    const untagged = { ...entryB, userId: null };
    await enqueueProgress(entryA);
    await enqueueProgress(untagged);
    await dropUntagged();
    expect(await loadQueue()).toEqual([entryA]);
  });

  it("dropQueued only drops the given account's writes", async () => {
    const other = { ...entryA, userId: 2 };
    const untagged = { ...entryA, userId: null };
    await enqueueProgress(entryA);
    await enqueueProgress(other);
    await enqueueProgress(untagged);
    await dropQueued('page:file:1', { serverUrl: 'https://srv', userId: 1 });
    expect(await loadQueue()).toEqual([other, untagged]);
  });

  it('a live write waits for a replayed write of the same readable, so it lands last', async () => {
    await enqueueProgress(entryA);
    const landed: number[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const flush = flushQueue(async (e) => {
      await gate;
      landed.push(e.body.position);
    });
    // Let the flush take the readable's lock first.
    await new Promise((r) => setTimeout(r, 0));
    const live = withReadableLock('page:file:1', async () => {
      landed.push(0.9);
    });
    release();
    await Promise.all([flush, live]);
    expect(landed).toEqual([0.25, 0.9]);
  });

  it('a replayed write a live write already superseded is not sent', async () => {
    await enqueueProgress(entryA);
    const sent: number[] = [];
    // The live write holds the lock, lands and drops the queued entry first.
    const live = withReadableLock('page:file:1', async () => {
      await new Promise((r) => setTimeout(r, 5));
      sent.push(0.9);
      await dropQueued('page:file:1');
    });
    const flush = flushQueue(async (e) => {
      sent.push(e.body.position);
    });
    await Promise.all([live, flush]);
    expect(sent).toEqual([0.9]);
  });

  it('drops writes the server rejects for good, keeps retryable failures', async () => {
    const keys = [
      'page:file:400',
      'page:file:404',
      'page:file:401',
      'page:file:503',
      'page:file:0',
    ];
    for (const k of keys) await enqueueProgress({ ...entryA, readableKey: k });
    const status = (k: string) => Number(k.split(':')[2]);
    const res = await flushQueue(
      async (e) => {
        throw Object.assign(new Error('x'), { status: status(e.readableKey) });
      },
      () => true,
      (err) => [400, 404].includes((err as { status: number }).status),
    );
    expect(res).toEqual({ flushed: 0, remaining: 3 });
    expect((await loadQueue()).map((e) => e.readableKey)).toEqual([
      'page:file:401',
      'page:file:503',
      'page:file:0',
    ]);
  });

  it('expires writes older than 30 days instead of sending them', async () => {
    const stale = { ...entryA, at: Date.now() - 31 * 24 * 3600_000 };
    await enqueueProgress(stale);
    await enqueueProgress(entryB);
    const sent: string[] = [];
    const res = await flushQueue(async (e) => {
      sent.push(e.readableKey);
    });
    expect(sent).toEqual(['audio:vol:2']);
    expect(res).toEqual({ flushed: 1, remaining: 0 });
    expect(await loadQueue()).toEqual([]);
  });

  it('upgrade: old-format writes adopt the current server and account (v1 -> v2)', async () => {
    const legacyNoTag = { readableKey: 'page:file:5', body: body(0.3), at: T0 };
    const legacyTagged = { ...entryB }; // already carries its own account
    const unusable = { readableKey: 'page:file:6', position: 0.5, locator: null, at: T0 };
    await AsyncStorage.setItem(
      LEGACY_QUEUE_KEY,
      JSON.stringify([legacyNoTag, legacyTagged, unusable]),
    );
    await migrateLegacyQueue({ serverUrl: 'https://srv', userId: 9 });
    expect(await loadQueue()).toEqual([
      { ...legacyNoTag, serverUrl: 'https://srv', userId: 9 },
      legacyTagged,
    ]);
    expect(await AsyncStorage.getItem(LEGACY_QUEUE_KEY)).toBeNull();
    expect(OFFLINE_QUEUE_KEY).not.toBe(LEGACY_QUEUE_KEY);
  });

  it('upgrade is a no-op without old data', async () => {
    await enqueueProgress(entryA);
    await migrateLegacyQueue({ serverUrl: 'https://srv', userId: 9 });
    expect(await loadQueue()).toEqual([entryA]);
  });

  it('flushQueue on an empty queue is a no-op', async () => {
    const putFn = jest.fn(async () => undefined);
    const result = await flushQueue(putFn);
    expect(putFn).not.toHaveBeenCalled();
    expect(result).toEqual({ flushed: 0, remaining: 0 });
  });
});
