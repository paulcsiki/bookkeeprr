import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient, type ApiClient } from '@/api/client';
import {
  parseReadableKey,
  ProgressPutBody,
  type ReaderContentType,
  type ReaderLocator,
  type ReaderManifest,
  type ReaderProgress,
} from '@/api/schemas';
import { getDeviceId, getDeviceName } from '@/lib/device-id';
import { FINISH_THRESHOLD, progressAfterCommit } from '@/features/reader/lib/loc';
import { isOnlineNow } from '@/state/connectivityStore';
import {
  enqueueProgress,
  queuedState,
  removeThrough,
  flushQueue,
  withReadableLock,
  type FlushResult,
  type ReplayOutcome,
} from '@/features/reader/lib/offline-queue';
import type { Credentials } from '@/auth/token-store';
import { sameServer, sameSession } from '@/auth/live-session';
import { updateStoredReaderProgress } from '@/features/reader/lib/offline-download';

const DEBOUNCE_MS = 800;

/** The fields a `commit` needs that don't come from the readableKey. */
export interface ReadingProgressContext {
  seriesId: number;
  volumeId?: number | null;
  contentType: ReaderContentType;
  /** Optional debounce override (ms). Defaults to {@link DEBOUNCE_MS}. Mainly for tests. */
  debounceMs?: number;
}

export interface UseReadingProgress {
  /** The seed progress this readable was opened with, if any. */
  progress: ReaderProgress | undefined;
  /** Record a new position + locator. Debounced (~800ms) before it hits the server. */
  commit: (position: number, locator: ReaderLocator) => void;
  /** Send the latest pending position immediately (e.g. on exit). */
  flush: () => void;
  /** The stable device UUID for this installation (resolved asynchronously). */
  deviceId: string;
  /**
   * Sync state of the latest commit, for the reader's save indicator:
   * `saving` while a write is pending or in flight, `failed` when the last
   * write did not reach the server (kept for the next commit), else `saved`.
   */
  syncState: SyncState;
}

export type SyncState = 'saved' | 'saving' | 'failed';

/** Derive the libraryFileId a `page:file:<id>` key addresses; null otherwise. */
function libraryFileIdFor(readableKey: string): number | null {
  try {
    const parsed = parseReadableKey(readableKey);
    return parsed.kind === 'page' ? parsed.fileId : null;
  } catch {
    return null;
  }
}

function progressUrl(readableKey: string): string {
  return `/api/reader/progress/${encodeURIComponent(readableKey)}`;
}

/**
 * A rejected progress write that retrying can't fix (bad body, forbidden, the
 * series or file is gone, conflict): don't queue it, drop it from the queue.
 * 401 (sign back in), 408, 429, 5xx and network failures stay retryable.
 */
export function isPermanentProgressError(err: unknown): boolean {
  return err instanceof ApiError && [400, 403, 404, 409, 410, 422].includes(err.status);
}

/**
 * PUT a replayed (queued) progress write, stamped with when it was made
 * (`clientUpdatedAt`) so the server skips it if newer progress was saved
 * since. A server that predates the stamp rejects the unknown key with a 400;
 * resend it unstamped then, so a newer app keeps syncing with an older server.
 */
async function putReplay(
  client: ApiClient,
  readableKey: string,
  body: ProgressPutBody,
  at: number,
): Promise<ReplayOutcome> {
  const plain: ProgressPutBody = { ...body };
  delete plain.clientUpdatedAt;
  let res: unknown;
  try {
    res = await client.put(progressUrl(readableKey), { ...plain, clientUpdatedAt: at });
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 400) throw err;
    await client.put(progressUrl(readableKey), plain);
    return { stale: false };
  }
  return { stale: (res as { stale?: unknown } | null)?.stale === true };
}

/**
 * Replay the progress writes queued while offline (see `offline-queue.ts`).
 * Called on reconnect, app foreground and sign-in by `ProgressQueueFlusher`.
 * Writes that still fail stay queued for the next trigger.
 */
export function flushQueuedProgress(
  creds: Credentials,
  opts: { userId?: number | null; onAuthFail?: () => void } = {},
): Promise<FlushResult> {
  const client = createApiClient(creds, opts.onAuthFail ? { onAuthFail: opts.onAuthFail } : {});
  const userId = opts.userId ?? null;
  return flushQueue(
    async (e, { stamped }) => {
      // Stamped with when the write was made, so the server skips it if another
      // device has saved newer progress since; unstamped when it follows one
      // of this device's writes that just applied (see flushQueue).
      if (stamped) return putReplay(client, e.readableKey, e.body, e.at);
      await client.put(progressUrl(e.readableKey), e.body);
      return { stale: false };
    },
    // Only this server and account's writes (an entry queued before the
    // account was known goes with any account on that server).
    (e) => sameServer(e, creds) && (e.userId === null || e.userId === userId),
    isPermanentProgressError,
  );
}

/**
 * Debounced reading-progress sync for a single readable.
 *
 * `commit` schedules a debounced PUT so rapid page turns collapse into a single
 * write. The latest pending value is flushed — via a DIRECT, fire-and-forget PUT
 * (not a component-bound mutation that React may tear down) — when the reader
 * unmounts (back out), when the app is backgrounded, or when `flush()` is called
 * explicitly. A finished read (position ≥ 0.999) is sent immediately rather than
 * debounced, so a quick exit on the last page can't drop the "finished" signal.
 */
export function useReadingProgress(
  readableKey: string,
  ctx: ReadingProgressContext,
  seed?: ReaderProgress,
): UseReadingProgress {
  const { state, signOut } = useAuth();

  const pendingRef = useRef<ProgressPutBody | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('saved');
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const setSync = useCallback((s: SyncState) => {
    if (mountedRef.current) setSyncState(s);
  }, []);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deviceIdRef = useRef<string>('');
  const deviceNameRef = useRef<string>(getDeviceName());

  // Resolve the async device ID once on mount.
  useEffect(() => {
    void getDeviceId().then((id) => {
      deviceIdRef.current = id;
    });
  }, []);

  // Keep the latest auth + context available to the debounced timer without
  // re-creating `commit` (which would reset in-flight debounces).
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const keyRef = useRef(readableKey);
  keyRef.current = readableKey;
  const authRef = useRef(state);
  authRef.current = state;
  // The sign-in the latest commit was made under (see sendNow).
  const commitCredsRef = useRef<Credentials | null>(null);

  // Direct, fire-and-forget PUT. Used by the debounce timer, immediate-finish,
  // and flush. Independent of the React component lifecycle so it still goes out
  // when called from an unmount cleanup.
  const queryClient = useQueryClient();

  const sendNow = useCallback(
    (body: ProgressPutBody) => {
      const auth = authRef.current;
      if (auth.status !== 'authenticated') return;
      // Progress belongs to the sign-in it was made under: a pending write
      // flushed after a sign-out and another sign-in (an unmount flush in the
      // same render) is dropped, never sent as the new account (MP6-3).
      const madeUnder = commitCredsRef.current;
      if (madeUnder === null || !sameSession(madeUnder, auth.creds)) return;
      // Mirror the position into any cached manifest for this readable.
      // Reopening a volume renders the cached manifest first (the refetch runs
      // in the background) and the reader picks its start page from that
      // progress at mount, so without this a quick back-and-reopen resumed at
      // the stale page. A finished read is mirrored the way the server answers
      // it (back to the start, restartedFromFinish), so "Read again" right
      // after finishing doesn't open on the last page. The background refetch
      // still reconciles with the server's view. The spread keeps the
      // manifest's `fetchedAt`, which times the resource-token refresh (this
      // write resets the query's dataUpdatedAt, so that can't).
      const key = keyRef.current;
      queryClient.setQueriesData<ReaderManifest>({ queryKey: ['reader-manifest'] }, (old) =>
        old !== undefined && old.readableKey === key
          ? { ...old, progress: progressAfterCommit(old.progress, body.position, body.locator) }
          : old,
      );
      // And into the manifest stored with an offline copy, so reopening it
      // offline resumes here too (no-op without a stored manifest).
      void updateStoredReaderProgress(key, body.position, body.locator).catch(() => undefined);
      const client = createApiClient(auth.creds, { onAuthFail: () => signOut() });
      setSync('saving');
      const at = Date.now();
      const who = {
        serverUrl: auth.creds.serverUrl,
        ...(auth.creds.serverId ? { serverId: auth.creds.serverId } : {}),
        // The account these credentials belong to (learned from /me made
        // with them), never a cached identity that could be another account's.
        userId: auth.creds.userId ?? null,
      };
      // Write-ahead: the write is on disk before it is sent, so killing the
      // app mid-save loses nothing (the flusher replays it). Last write wins
      // per readable.
      const entry = { ...who, readableKey: key, body, at };
      const queued = enqueueProgress(entry);
      // Under the readable's lock, so a replayed offline write of it can't
      // land after this one.
      void withReadableLock(key, async () => {
        await queued;
        const state = await queuedState(entry);
        if (state === 'superseded') return; // a newer write will send itself
        if (state === 'gone') {
          // Already sent by the flusher.
          if (pendingRef.current === null) setSync('saved');
          return;
        }
        // Known offline: don't try; it stays queued for reconnect.
        if (!isOnlineNow()) {
          setSync('failed');
          return;
        }
        try {
          // Live writes carry no stamp and always apply: the phone's clock
          // (possibly wrong) only ever matters for offline replays.
          await client.put(progressUrl(key), body);
        } catch (err) {
          // Unreachable: it stays queued for reconnect / app foreground. A
          // write the server rejected for good is dropped.
          if (isPermanentProgressError(err)) await removeThrough(entry);
          setSync('failed');
          return;
        }
        await removeThrough(entry);
        if (pendingRef.current === null) setSync('saved');
        // A finish moves the series on (its Read button offers the next
        // volume or chapter, cards show it read): refetch what shows that,
        // now that the server has it.
        if (body.position >= FINISH_THRESHOLD) {
          void queryClient.invalidateQueries({ queryKey: ['series', body.seriesId] });
          void queryClient.invalidateQueries({ queryKey: ['series-chapters', body.seriesId] });
          void queryClient.invalidateQueries({ queryKey: ['library'] });
          void queryClient.invalidateQueries({ queryKey: ['continue-reading'] });
        }
      }).catch(() => undefined);
    },
    [signOut, queryClient, setSync],
  );

  /** Send the latest pending position now, cancelling any pending debounce. */
  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const body = pendingRef.current;
    pendingRef.current = null;
    if (body !== null) sendNow(body);
  }, [sendNow]);

  const commit = useCallback(
    (position: number, locator: ReaderLocator): void => {
      const c = ctxRef.current;
      const body: ProgressPutBody = {
        position,
        locator,
        seriesId: c.seriesId,
        volumeId: c.volumeId ?? null,
        libraryFileId: libraryFileIdFor(keyRef.current),
        contentType: c.contentType,
        deviceId: deviceIdRef.current || null,
        deviceName: deviceNameRef.current || null,
      };
      const a = authRef.current;
      commitCredsRef.current = a.status === 'authenticated' ? a.creds : null;
      pendingRef.current = body;
      setSync('saving');
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      // Persist a finished read immediately — don't risk losing it to the
      // debounce window if the user exits right after reaching the end.
      if (position >= FINISH_THRESHOLD) {
        pendingRef.current = null;
        sendNow(body);
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending !== null) sendNow(pending);
      }, ctxRef.current.debounceMs ?? DEBOUNCE_MS);
    },
    [sendNow, setSync],
  );

  // Flush the latest position on unmount (back out of the reader).
  useEffect(() => {
    return () => flush();
  }, [flush]);

  // Flush when the app is backgrounded — users often swipe the app away rather
  // than pressing back, which wouldn't unmount the reader.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (status) => {
      if (status === 'background' || status === 'inactive') flush();
    });
    return () => sub.remove();
  }, [flush]);

  return { progress: seed, commit, flush, deviceId: deviceIdRef.current, syncState };
}
