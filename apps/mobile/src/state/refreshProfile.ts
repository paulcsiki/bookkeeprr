// Side-effecting profile refresh (NOT a hook, so App.tsx can call it
// imperatively post-login / on foreground). Fetches /api/mobile/me, caches the
// identity in the profile store, and resolves the avatar to a LOCAL file so the
// Home greeting renders offline with no network at paint time:
//   server avatar route → else Gravatar(email) (MD5, d=404) → else null.
// Skipped offline (the cached copy stands). Best-effort: a failed avatar
// download leaves the prior cached image intact. The avatar fetch is injectable
// so tests exercise this without the native blob-util module. `now`/`fetchAvatar`
// are the only injection seams; identity timestamps live here (never a reducer).

import { md5 } from 'js-md5';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { createApiClient } from '@/api/client';
import { MeResponse } from '@/api/schemas';
import type { Credentials } from '@/auth/token-store';
import { knownDeviceStore } from '@/auth/known-device-store';
import { isLiveSession } from '@/auth/live-session';
import { isOnlineNow } from '@/state/connectivityStore';
import { useProfile } from '@/state/profileStore';
import { resolveOffline, toRelative } from '@/features/reader/lib/offline-download';

const fs = ReactNativeBlobUtil.fs;

/**
 * The cached avatar's file, RELATIVE to DocumentDir, named after its source so
 * a different photo always lands in a different file (RN's image caches key on
 * the uri, so rewriting one path would keep showing the old photo):
 *   server avatar with a version (`?v=<ms>`, changes on upload and removal) ->
 *   `profile/avatar-v<ms>`; Gravatar -> `profile/avatar-g`; a server avatar
 *   without a version (older servers) -> `profile/avatar`.
 */
export function avatarFileFor(avatarUrl: string | null): string {
  if (avatarUrl === null) return 'profile/avatar-g';
  const v = /[?&]v=(\d{1,20})(?:&|$)/.exec(avatarUrl);
  return v ? `profile/avatar-v${v[1]}` : 'profile/avatar';
}

/** Injectable file fetch (url + headers → save path). Defaults to rnbu. */
export type AvatarFetch = (
  url: string,
  headers: Record<string, string>,
  savePath: string,
) => Promise<string>;

/**
 * Native timeout (ms) for the avatar fetch. Without it, a hung connection never
 * resolves → `setAvatar` is never called and the greeting is stuck on initials
 * forever. rnbu's native `timeout` rejects the fetch so the best-effort path
 * falls through (the prior cache stands, and a later refresh retries).
 */
const AVATAR_TIMEOUT_MS = 15_000;

/**
 * Downloads to `<savePath>.part` and moves it over `savePath` only for a 2xx
 * image (MP7-7): rn-blob-util writes the body whatever the status, so a 5xx or
 * a captive portal's HTML page must never land on the kept photo.
 */
export const rnbuAvatarFetch: AvatarFetch = async (url, headers, savePath) => {
  const part = `${savePath}.part`;
  try {
    const res = await ReactNativeBlobUtil.config({
      path: part,
      timeout: AVATAR_TIMEOUT_MS,
    }).fetch('GET', url, headers);
    const info = res.info();
    const status = info.status;
    if (status < 200 || status >= 300) throw new Error(`avatar fetch failed: ${status}`);
    const respHeaders = (info.headers ?? {}) as Record<string, string>;
    const ctKey = Object.keys(respHeaders).find((k) => k.toLowerCase() === 'content-type');
    const ct = ctKey ? (respHeaders[ctKey] ?? '').toLowerCase() : '';
    if (ct && !ct.startsWith('image/'))
      throw new Error(`avatar fetch failed: not an image (${ct})`);
    await ReactNativeBlobUtil.fs.unlink(savePath).catch(() => undefined);
    await ReactNativeBlobUtil.fs.mv(part, savePath);
    return savePath;
  } catch (err) {
    await ReactNativeBlobUtil.fs.unlink(part).catch(() => undefined);
    throw err;
  }
};

/** Gravatar URL for an email — MD5, d=404 (matches the web @bookkeeprr/ui Avatar). */
function gravatarUrl(email: string): string {
  return `https://www.gravatar.com/avatar/${md5(email.trim().toLowerCase())}?d=404&s=160`;
}

interface RefreshDeps {
  now?: () => number;
  fetchAvatar?: AvatarFetch;
}

/**
 * Fetch /api/mobile/me, cache the identity, and resolve the avatar to a LOCAL
 * file so the greeting renders offline with no network at paint time. Skipped
 * offline (the cached copy stands). Best-effort: a failed avatar download leaves
 * the prior cached image intact. `now`/`fetchAvatar` are injectable for tests.
 */
export async function refreshProfile(creds: Credentials, deps: RefreshDeps = {}): Promise<void> {
  if (!isOnlineNow()) return; // offline — cached copy stands
  const now = deps.now ?? (() => Date.now());
  const fetchAvatar = deps.fetchAvatar ?? rnbuAvatarFetch;

  // Send the known-device token when we have one: an install that signed in
  // before the server had them gets one back (and keeps it below), so a
  // later sign-in still works while someone else has the account locked.
  const device = await knownDeviceStore.get(creds.serverUrl).catch(() => null);

  let me: MeResponse;
  try {
    const client = createApiClient(creds, { onAuthFail: () => {} });
    me = MeResponse.parse(
      await client.get(
        '/api/mobile/me',
        device !== null ? { headers: { 'X-Bookkeeprr-Device': device } } : undefined,
      ),
    );
  } catch {
    return; // transient — keep the cache
  }

  // Signed out or switched account while /me was in flight: this identity is
  // no longer the signed-in one, so never show it.
  if (!isLiveSession(creds)) return;

  if (me.knownDeviceToken) {
    await knownDeviceStore.save(creds.serverUrl, me.knownDeviceToken).catch(() => undefined);
    if (!isLiveSession(creds)) return; // the session changed during the save
  }

  useProfile.getState().setIdentity(
    {
      id: me.id,
      username: me.username,
      displayName: me.displayName,
      email: me.email,
      avatarUrl: me.avatarUrl ?? null,
    },
    now(),
  );

  // Resolve the avatar to disk: server route → else Gravatar(email) → else null.
  const headers = { Authorization: `Bearer ${creds.token}` };
  const base = creds.serverUrl.replace(/\/$/, '');
  const url = me.avatarUrl ? `${base}${me.avatarUrl}` : me.email ? gravatarUrl(me.email) : null;
  const prior = useProfile.getState().avatarLocalPath;
  if (url === null) {
    // No server avatar and no email: there is no image, so a cached one is stale.
    if (prior) {
      useProfile.getState().setAvatar(null);
      await dropFile(prior);
    }
    return;
  }
  await fs.mkdir(`${fs.dirs.DocumentDir}/profile`).catch(() => undefined);

  // A versioned server avatar names its own file (see `avatarFileFor`), so an
  // unchanged one that is already on disk needs no download. Gravatar and
  // unversioned server avatars carry no change signal: re-download them into
  // the same file on every throttle-allowed refresh. A missing file (e.g.
  // after an iOS container UUID rotation) is simply downloaded again.
  // Offline rendering is handled by Avatar.tsx via resolveOffline(avatarLocalPath).
  const target = avatarFileFor(me.avatarUrl ?? null);
  const savePath = resolveOffline(target);
  const versioned = target.startsWith('profile/avatar-v');
  if (versioned && prior !== null && toRelative(prior) === target) {
    if (await fs.exists(savePath).catch(() => false)) return;
  }
  try {
    // Gravatar 404 (d=404) and the unauth server route both throw → caught here.
    const path = await fetchAvatar(url, me.avatarUrl ? headers : {}, savePath);
    if (!isLiveSession(creds)) return; // the session changed during the download
    // Store a RELATIVE path (relative to DocumentDir) so the cached avatar
    // survives iOS app-container UUID rotation on app updates. Avatar.tsx uses
    // resolveOffline() to turn the relative path back into a live absolute URI.
    const next = toRelative(path);
    useProfile.getState().setAvatar(next);
    if (prior && toRelative(prior) !== next) await dropFile(prior);
  } catch (err) {
    // Best effort: a failed download keeps the cached file, even one from
    // another source (an older version): a short drop or a 5xx must not swap
    // the photo for initials (MA5-2). Only an answer that there is no image
    // (404: the server photo is gone, Gravatar has none) clears it.
    const noImage = err instanceof Error && /\b404\b/.test(err.message);
    if (noImage && prior && toRelative(prior) !== target && isLiveSession(creds)) {
      useProfile.getState().setAvatar(null);
      await dropFile(prior);
    }
  }
}

/** Delete a cached avatar file (best effort). */
async function dropFile(stored: string): Promise<void> {
  await fs.unlink(resolveOffline(stored)).catch(() => undefined);
}
