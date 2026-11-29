/**
 * react-native-track-player wiring for the audiobook reader.
 *
 * The native playback service must be registered at the JS entry point, BEFORE
 * `AppRegistry.registerComponent`, so the OS headless task can drive transport
 * from the lock screen / notification when the app is backgrounded. Register it
 * in `index.js`:
 *
 *   import TrackPlayer from 'react-native-track-player';
 *   import { PlaybackService } from './src/features/reader/lib/track-player-setup';
 *   TrackPlayer.registerPlaybackService(() => PlaybackService);
 *
 * That registration is native/CI-verified — it is a no-op in jest (TrackPlayer
 * is mocked) and cannot be exercised on this host (no emulator).
 */
import { isServerAssetUri } from '@/api/asset';
import { onCredentialsRotated } from '@/auth/session-refresh';
import { getLiveCreds } from '@/auth/live-session';
import TrackPlayer, {
  Capability,
  Event,
  State,
  type AddTrack,
  type Track,
} from 'react-native-track-player';
import ReactNativeBlobUtil from 'react-native-blob-util';
import type { ReaderManifest } from '@/api/schemas';
import {
  contentTypeOf,
  isErrorBody,
  offlineManifestPath,
  resolveOffline,
  safeKey,
} from './offline-download';

/**
 * A single audio track in the player queue. Network tracks carry the session
 * bearer; offline tracks play from a local `file://` URL and omit the header.
 */
export interface QueueTrack extends AddTrack {
  url: string;
  title: string;
  artist?: string;
  duration?: number;
  headers?: { Authorization: string };
}

/** The serving route a single audio file is fetched from. */
function audioUrl(serverUrl: string, fileId: number): string {
  return `${serverUrl}/api/reader/audio/${fileId}`;
}

/** Normalize a device path to a `file://` URI (idempotent). */
function toFileUri(path: string): string {
  return path.startsWith('file://') ? path : `file://${path}`;
}

/**
 * Build the TrackPlayer queue from a manifest's tracks. Pure (no native calls)
 * so it can be unit-tested: each track points at the bearer-authed serving
 * route and carries the volume title as the artist for the lock-screen.
 *
 * When `offlinePaths` is provided (a per-track list of on-device file paths,
 * track idx at index idx), the matching track plays from its local `file://`
 * copy and carries NO Authorization header (a local file is not fetched).
 */
export function buildQueue(
  manifest: ReaderManifest,
  serverUrl: string,
  token: string,
  offlinePaths?: string[] | null,
): QueueTrack[] {
  const tracks = manifest.tracks ?? [];
  return tracks.map((t, i) => {
    const local = offlinePaths?.[i];
    // resolveOffline() converts stored relative paths to absolute before toFileUri().
    const base: QueueTrack = {
      id: `track-${t.fileId}`,
      url: local ? toFileUri(resolveOffline(local)) : audioUrl(serverUrl, t.fileId),
      title: t.title ?? `Track ${i + 1}`,
      artist: manifest.author ?? manifest.title,
      album: manifest.title,
    };
    if (!local) base.headers = { Authorization: `Bearer ${token}` };
    if (t.durationSec != null && t.durationSec > 0) base.duration = t.durationSec;
    return base;
  });
}

/**
 * The lock-screen / notification artwork for an audiobook, as a URL the native
 * player can load WITHOUT headers (it can't send the bearer):
 *   - the offline copy's cached `cover.img`, when the book is downloaded;
 *   - a server cover (`/api/img`, `/api/covers`, auth-gated) downloaded once
 *     with the bearer into the cache directory;
 *   - an external CDN cover as-is (never sent the token).
 * Null when there is no cover or the download fails (best-effort).
 */
/** The offline copy's cover file, as listed by its sidecar (`coverPath`). */
async function offlineCoverPath(readableKey: string): Promise<string | null> {
  try {
    const raw = await ReactNativeBlobUtil.fs.readFile(offlineManifestPath(readableKey), 'utf8');
    const coverPath = (JSON.parse(raw) as { coverPath?: unknown }).coverPath;
    return typeof coverPath === 'string' && coverPath ? resolveOffline(coverPath) : null;
  } catch {
    return null;
  }
}

export async function artworkFor(
  manifest: Pick<ReaderManifest, 'readableKey' | 'coverUrl'>,
  serverUrl: string,
  token: string,
  offlinePaths?: string[] | null,
): Promise<string | null> {
  const fs = ReactNativeBlobUtil.fs;
  try {
    if (offlinePaths && offlinePaths.length > 0) {
      // Only a cover the sidecar lists: a `cover.img` without one is an error
      // body saved by an older download, not an image.
      const local = await offlineCoverPath(manifest.readableKey);
      if (local && (await fs.exists(local))) return toFileUri(local);
    }
    const cover = manifest.coverUrl;
    if (!cover) return null;
    const base = serverUrl.replace(/\/$/, '');
    const relative = cover.startsWith('/') && !cover.startsWith('//');
    const url = relative ? `${base}${cover}` : cover;
    if (!relative && !isServerAssetUri(base, url)) return url;
    const path = `${fs.dirs.CacheDir}/artwork/${safeKey(manifest.readableKey)}.img`;
    if (!(await fs.exists(path))) {
      const res = await ReactNativeBlobUtil.config({ path }).fetch('GET', url, {
        Authorization: `Bearer ${token}`,
      });
      const info = res.info();
      if (isErrorBody(info.status, contentTypeOf(info.headers as Record<string, string>))) {
        await fs.unlink(path).catch(() => undefined);
        return null;
      }
    }
    return toFileUri(path);
  } catch {
    return null;
  }
}

let setupPromise: Promise<void> | null = null;

/**
 * Idempotently set up the player and its lock-screen capabilities. Repeated
 * calls share one in-flight setup; if `setupPlayer` rejects because the player
 * already exists (a hot-reload / remount), that's swallowed.
 */
export function setupTrackPlayer(): Promise<void> {
  if (setupPromise) return setupPromise;
  setupPromise = (async () => {
    try {
      await TrackPlayer.setupPlayer();
    } catch {
      // Already initialized (e.g. a remount) — safe to proceed to options.
    }
    await TrackPlayer.updateOptions({
      capabilities: [
        Capability.Play,
        Capability.Pause,
        Capability.JumpForward,
        Capability.JumpBackward,
        Capability.SeekTo,
      ],
      compactCapabilities: [Capability.Play, Capability.Pause],
      forwardJumpInterval: 30,
      backwardJumpInterval: 15,
      // Progress events (seconds) keep the last good position for a reload
      // after a playback error (see onPlayerAuthEvent).
      progressUpdateEventInterval: 5,
    });
  })();
  return setupPromise;
}

/** Reset the memoized setup (tests / teardown). */
export function resetTrackPlayerSetup(): void {
  setupPromise = null;
}

/**
 * The background playback service. Wires the lock-screen / remote transport
 * events back to the player. Registered natively (see the file header); a no-op
 * under jest. Device/CI-verified.
 */
export async function PlaybackService(): Promise<void> {
  TrackPlayer.addEventListener(Event.RemotePlay, () => TrackPlayer.play());
  TrackPlayer.addEventListener(Event.RemotePause, () => TrackPlayer.pause());
  TrackPlayer.addEventListener(Event.RemoteJumpForward, (e) => TrackPlayer.seekBy(e.interval));
  TrackPlayer.addEventListener(Event.RemoteJumpBackward, (e) => TrackPlayer.seekBy(-e.interval));
  TrackPlayer.addEventListener(Event.RemoteSeek, (e) => TrackPlayer.seekTo(e.position));
  // A refreshed bearer reaches the active track on its next pause, stop,
  // playback error or track change (see onPlayerAuthEvent).
  TrackPlayer.addEventListener(
    Event.PlaybackError,
    () => void onPlayerAuthEvent({ type: 'error' }),
  );
  TrackPlayer.addEventListener(
    Event.PlaybackState,
    (e) => void onPlayerAuthEvent({ type: 'state', state: e.state }),
  );
  TrackPlayer.addEventListener(
    Event.PlaybackProgressUpdated,
    (e) => void onPlayerAuthEvent({ type: 'progress', position: e.position }),
  );
  TrackPlayer.addEventListener(
    Event.PlaybackActiveTrackChanged,
    () => void onPlayerAuthEvent({ type: 'track-changed' }),
  );
}

/**
 * `t` with the live bearer, when it is a server track of `serverUrl` whose
 * header is not the live one; null for local files and current tracks.
 */
function withBearer(t: Track | undefined, serverUrl: string, token: string): Track | null {
  if (!t || typeof t.url !== 'string') return null;
  const prefix = `${serverUrl.replace(/\/$/, '')}/api/reader/audio/`;
  if (!t.url.startsWith(prefix)) return null;
  const headers = (t as { headers?: Record<string, string> }).headers;
  if (!headers || headers.Authorization === `Bearer ${token}`) return null;
  return { ...t, headers: { ...headers, Authorization: `Bearer ${token}` } } as Track;
}

/** One reload of the active track at a time (its own events must not start another). */
let reloading = false;
/** The active track's last known position, for a reload after an error reset it. */
let lastPosition = 0;

/**
 * Reload the active track with the live bearer at its position, when it still
 * carries a bearer from before a token refresh. react-native-track-player 4
 * can't change a loaded track's headers, so `load` replaces it (silent while
 * paused). `resume` plays again afterwards (after a playback error). No-op
 * when the track is current, local, or nobody is signed in.
 */
export async function reloadActiveIfStale(opts: { resume: boolean }): Promise<boolean> {
  const live = getLiveCreds();
  if (live === null || reloading) return false;
  reloading = true;
  try {
    const active = await TrackPlayer.getActiveTrackIndex();
    if (active === undefined || active === null) return false;
    const queue = await TrackPlayer.getQueue();
    const next = withBearer(queue[active], live.serverUrl, live.token);
    if (!next) return false;
    const { position } = await TrackPlayer.getProgress();
    const at = position > 0 ? position : lastPosition;
    await TrackPlayer.load(next);
    await TrackPlayer.seekTo(at);
    if (opts.resume) await TrackPlayer.play();
    return true;
  } catch {
    return false;
  } finally {
    reloading = false;
  }
}

/**
 * Player events that re-apply a refreshed bearer to the active track (MS2-2):
 * - a playback error (a seek, a buffer refill or a reconnect answered 401
 *   because the old bearer died): reload at the saved position and play on;
 * - the next natural pause or stop: reload silently, so the next seek works;
 * - a track change: the track left behind gets the new bearer too.
 * A track that already has the live bearer is never touched, so a rotation
 * costs no audible glitch while the stream keeps working.
 */
export async function onPlayerAuthEvent(
  e:
    | { type: 'error' }
    | { type: 'state'; state: string | undefined }
    | { type: 'track-changed' }
    | { type: 'progress'; position: number },
): Promise<void> {
  try {
    if (e.type === 'progress') {
      // The player's own latest position, newer than the one saved at refresh
      // time: a reload after an error resumes where playback really was when
      // the player then reports 0 (MS3-1).
      if (e.position > 0) lastPosition = e.position;
      return;
    }
    if (e.type === 'error') {
      await reloadActiveIfStale({ resume: true });
      return;
    }
    if (e.type === 'state') {
      if (e.state === State.Paused || e.state === State.Stopped) {
        const { position } = await TrackPlayer.getProgress();
        if (position > 0) lastPosition = position;
        await reloadActiveIfStale({ resume: false });
      }
      return;
    }
    // A position saved on the previous track means nothing on this one.
    lastPosition = 0;
    const live = getLiveCreds();
    if (live !== null) await refreshQueueAuth(live.serverUrl, live.token);
  } catch {
    // Best effort: a failed reload leaves the player as it was.
  }
}

/**
 * After a token refresh (P-12) the old bearer stops working (at once, or
 * once its successor is used). Queued audiobook tracks carry their headers
 * from when the queue was built, so every queued server track gets the new
 * token. The active track is reloaded at its position only while nothing is
 * audible (paused, stopped, ready); while it plays it is left alone (a reload
 * would cut the sound) and is reloaded on its next pause, stop or playback
 * error instead (`onPlayerAuthEvent`). Local files carry no header. Best
 * effort (MR-5, MS2-2).
 */
export async function refreshQueueAuth(serverUrl: string, token: string): Promise<void> {
  try {
    const queue = await TrackPlayer.getQueue();
    const active = await TrackPlayer.getActiveTrackIndex();
    // Back to front, so replacing one never shifts the indexes still to do.
    for (let i = queue.length - 1; i >= 0; i--) {
      if (i === active) continue;
      const next = withBearer(queue[i], serverUrl, token);
      if (!next) continue;
      await TrackPlayer.remove(i);
      await TrackPlayer.add(next, i);
    }
    if (active === undefined || active === null) return;
    if (!withBearer(queue[active], serverUrl, token)) return;
    const { state } = await TrackPlayer.getPlaybackState();
    if (state === State.Playing || state === State.Buffering || state === State.Loading) {
      // Remember where it was, for a reload after a later error.
      const { position } = await TrackPlayer.getProgress();
      if (position > 0) lastPosition = position;
      return;
    }
    await reloadActiveIfStale({ resume: false });
  } catch {
    // No player yet, or it is gone: nothing queued to fix.
  }
}

/** Test hook: forget the reload guard and the saved position. */
export function __resetPlayerAuth(): void {
  reloading = false;
  lastPosition = 0;
}

onCredentialsRotated((creds) => {
  void refreshQueueAuth(creds.serverUrl, creds.token);
});
