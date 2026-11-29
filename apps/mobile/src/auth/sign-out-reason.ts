// Why the app is signing out: a 401 (the session expired or was revoked) is
// told apart from the user pressing Sign out, without threading a flag through
// every API client. The client notes the expiry just before it calls its
// `onAuthFail` (which signs out); `signOut` reads and resets the note.

/** How long after a 401 a sign-out still counts as caused by it. */
const EXPIRY_WINDOW_MS = 5_000;

let expiredAt = 0;
let expiredKind: SessionEndKind = 'revoked';

/**
 * Why the server stopped taking the session: `lifetime` when the sign-in ran
 * out (its token reached `expiresAt` and could not be refreshed, as single
 * sign-on phones do after 7 days), `revoked` for anything else.
 */
export type SessionEndKind = 'revoked' | 'lifetime';

/** Record that the server just answered 401 (and could not be refreshed). */
export function noteSessionExpired(kind: SessionEndKind = 'revoked'): void {
  expiredAt = Date.now();
  expiredKind = kind;
}

/** Why the sign-out happening now followed a 401, or null. Resets the note. */
export function takeSessionExpiry(): SessionEndKind | null {
  const recent = expiredAt > 0 && Date.now() - expiredAt < EXPIRY_WINDOW_MS;
  const kind = expiredKind;
  expiredAt = 0;
  expiredKind = 'revoked';
  return recent ? kind : null;
}

/** Whether the sign-out happening now follows a 401. Resets the note. */
export function signOutWasExpiry(): boolean {
  return takeSessionExpiry() !== null;
}

/**
 * Forget a recent 401. A sign-out the user just chose (say, after "Sign out
 * everywhere" revoked this phone's token) must stay an explicit one even if
 * a request in flight came back 401 a moment earlier.
 */
export function forgetSessionExpiry(): void {
  expiredAt = 0;
  expiredKind = 'revoked';
}
