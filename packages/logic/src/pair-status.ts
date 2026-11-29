/**
 * The pairing code's status as the web dialog and the mobile "Sign in another
 * device" screen show it, from `POST /api/mobile/pair-code/status`. Shared so
 * both surfaces use the same words. Pure and RN-safe; never put the code in
 * any of these strings.
 */

/** What the status route answers (`pending` until a device redeems the code). */
export type PairCodeStatus = 'pending' | 'scanned' | 'done' | 'failed' | 'expired';

/** Why a redeemed code signed nothing in (the status route's `reason`). */
export type PairFailReason = 'account_disabled' | 'must_change_password' | 'error';

/** How often a screen showing a code asks for its status. */
export const PAIR_STATUS_POLL_MS = 2000;

/**
 * How many times the phone renews a code on its own before it lets the code
 * run out (about 15 minutes of exposure); the web never renews silently.
 */
export const MAX_PAIR_AUTO_RENEWALS = 3;

/**
 * The failure reason as a sentence. `subject` names what was not signed in
 * ("the phone" on the web, "the other device" on the phone).
 */
export function pairFailureCopy(reason: string | null | undefined, subject: string): string {
  switch (reason) {
    case 'account_disabled':
      return `This account is disabled, so ${subject} was not signed in. Ask an admin to enable it.`;
    case 'must_change_password':
      return 'This account has a temporary password. Change it in the web app, then make a new code.';
    default:
      return `The server could not finish signing ${subject} in. Make a new code and try again.`;
  }
}

/** Headlines for each state; `device` is the server's label, when it has one. */
export const pairStatusCopy = {
  scanned: (device: string) => `Signing in ${device}...`,
  done: (device: string) => `Signed in on ${device}`,
  failed: 'Not signed in',
  expired: 'Code expired',
  expiredDetail:
    "Codes last 5 minutes so an old screenshot can't be used. Make a new one when you're ready.",
} as const;
