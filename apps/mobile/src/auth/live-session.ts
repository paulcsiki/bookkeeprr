// The signed-in credentials right now, readable outside React. AuthProvider
// updates it synchronously on every sign-in, sign-out and change, and a token
// refresh updates it as soon as the new pair is saved, so a slow side effect
// started for one session (a profile refresh) can check it still belongs to
// the current one before it writes anything.

import type { Credentials } from './token-store';

let live: Credentials | null = null;

/** Record the current credentials (null when signed out). */
export function setLiveCreds(creds: Credentials | null): void {
  live = creds;
}

/** The current credentials (null when signed out). */
export function getLiveCreds(): Credentials | null {
  return live;
}

/**
 * The bearer to send to `serverUrl` right now: the live token when the
 * signed-in session is on that server (a refresh may have rotated it since a
 * long job started), else `fallback`. Long-running native work (downloads,
 * audio streams) reads it per request instead of keeping its first token.
 */
export function currentBearer(serverUrl: string, fallback: string): string {
  return live !== null && live.serverUrl === serverUrl ? live.token : fallback;
}

/**
 * Whether two records name the same server: by its stable id when both have
 * one (the same server at another address matches), else by URL.
 */
export function sameServer(
  a: { serverUrl: string; serverId?: string | null | undefined },
  b: { serverUrl: string; serverId?: string | null | undefined },
): boolean {
  if (a.serverId && b.serverId) return a.serverId === b.serverId;
  return a.serverUrl.replace(/\/+$/, '') === b.serverUrl.replace(/\/+$/, '');
}

type SessionKey = Pick<Credentials, 'serverUrl' | 'token'> & { installId?: string | undefined };

/**
 * Whether two credentials are the same sign-in of this install. A token
 * refresh keeps the install id and changes the token, so credentials from
 * before a refresh still count as the same session; without ids (older
 * stored credentials, tests) the token decides, as before.
 */
export function sameSession(a: SessionKey, b: SessionKey): boolean {
  if (a.serverUrl !== b.serverUrl) return false;
  if (a.installId !== undefined && b.installId !== undefined) return a.installId === b.installId;
  return a.token === b.token;
}

/** Whether `creds` are still the signed-in session (same server and sign-in). */
export function isLiveSession(creds: SessionKey): boolean {
  return live !== null && sameSession(live, creds);
}

/**
 * Whether `creds` belong to a session that has been replaced: another session
 * is signed in now (a re-sign-in, a QR re-pair, a server switch). A late 401
 * from such a request must not sign out the new session. False while nobody
 * is signed in, so a 401 during onboarding still behaves as before. A token
 * refresh is not a replacement (same install id).
 */
export function isReplacedSession(creds: SessionKey): boolean {
  return live !== null && !isLiveSession(creds);
}
