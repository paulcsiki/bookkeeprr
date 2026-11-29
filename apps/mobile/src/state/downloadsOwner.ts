// Whose offline downloads are in view (MP7-5). Downloads, their index and
// their progress belong to one account on one server: each account's files
// live under `reader/@<slug>/` and its index under its own storage key, so
// another account never sees or opens them and ids can't collide across
// servers. Signing out keeps them on the phone for that account's return.
//
// Never configured (tests, the first moments of a cold start): the legacy
// `reader/` root. Configured with no owner (signed out, or the account is not
// known yet after a fresh sign-in): a hidden root where nothing is listed and
// no download starts.

import ReactNativeBlobUtil from 'react-native-blob-util';

export type DownloadsOwner = {
  serverUrl: string;
  userId: number;
  /** The server's stable id (newer servers): keys by server, not address (N8-1). */
  serverId?: string;
};

/** `undefined`: never configured; `null`: no owner; else the owner's slug. */
let current: string | null | undefined;

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * A short stable folder name for a server + account (`@` + FNV-1a hex): by
 * the server's stable id when known, so every address of one server shares
 * it (N8-1), else by the server URL (older servers).
 */
export function ownerSlug(o: DownloadsOwner): string {
  return o.serverId ? `@${fnv(`id:${o.serverId}|${o.userId}`)}` : urlSlug(o);
}

/** The URL-keyed slug (older servers, and folders made before server ids). */
export function urlSlug(o: Pick<DownloadsOwner, 'serverUrl' | 'userId'>): string {
  return `@${fnv(`${o.serverUrl.replace(/\/+$/, '').toLowerCase()}|${o.userId}`)}`;
}

export function setDownloadsSlug(slug: string | null): void {
  current = slug;
}

/** The current owner's slug (`null`: none; `undefined`: never configured). */
export function currentDownloadsSlug(): string | null | undefined {
  return current;
}

/** Where all offline readables of every account live. */
export function readerBaseDir(): string {
  return `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/reader`;
}

/** The current owner's offline root (see the file header). */
export function downloadsRoot(): string {
  if (current === undefined) return readerBaseDir();
  return `${readerBaseDir()}/${current ?? '_signed-out'}`;
}

/** Whether a download may start now (an owner is known, or never configured). */
export function downloadsOwnerReady(): boolean {
  return current !== null;
}

/** Test hook. */
export function __resetDownloadsOwner(): void {
  current = undefined;
}
