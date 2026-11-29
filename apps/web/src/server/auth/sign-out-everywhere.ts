import { revokeAllSessionsForUser } from '@/server/db/sessions';
import { revokeAllGrantsForUser } from '@/server/oauth/store';
import { deleteAllMobileTokensForUser } from '@/server/mobile/tokens';
import { deleteAllExchangeCodesForUser } from '@/server/mobile/exchange-codes';
import { bumpCredentialEpoch } from '@/server/db/users';
import { rotateCalendarFeedTokenIfIssued } from '@/server/db/calendar-feed';
import { unregisterAllPushDevicesForUser } from '@/server/mobile/push-unregister';

/**
 * Revoke every credential a user is signed in with: web sessions, mobile
 * bearer + refresh tokens, unredeemed exchange / QR pair codes, and AI agent
 * (OAuth) grants, push registrations of the mobile app, plus pending TOTP challenges and known-device tokens (via
 * the credential epoch), and, when asked, the iCal feed link (rotated, so the
 * old URL stops working). Personal API keys are left alone (they are managed
 * explicitly).
 *
 * Used by "sign out everywhere", an admin password reset, and a user's own
 * password change. A self-service change then issues a fresh credential for
 * the device that made it (a new session cookie or mobile token, and a fresh
 * known-device token), so only the
 * user's other devices end up signed out. An admin resetting their OWN
 * password passes `keep` so the credential that made the request survives.
 */
export type KeepCredential = {
  /** Session cookie token of the request to leave signed in. */
  sessionToken?: string | null;
  /** Mobile bearer token of the request to leave signed in. */
  bearerToken?: string | null;
};

export type SignOutOptions = {
  /**
   * Also replace the iCal feed link. True for an explicit "sign out
   * everywhere" and an admin reset (the account may be compromised); false for
   * a voluntary password change, which should not break the user's calendar.
   */
  rotateCalendarFeed: boolean;
};

export async function signOutEverywhere(
  userId: number,
  keep: KeepCredential,
  opts: SignOutOptions,
): Promise<void> {
  await revokeAllSessionsForUser(userId, keep.sessionToken);
  await deleteAllMobileTokensForUser(userId, keep.bearerToken);
  // Unredeemed sign-in hand-off and QR pair codes would mint new tokens.
  await deleteAllExchangeCodesForUser(userId);
  await revokeAllGrantsForUser(userId);
  // Kills pending TOTP challenges and every known-device token.
  await bumpCredentialEpoch(userId);
  // The feed URL is a credential too; a leaked link must not survive an
  // explicit sign-out or an admin reset.
  if (opts.rotateCalendarFeed) await rotateCalendarFeedTokenIfIssued(userId);
  // Signed-out phones must stop receiving the account's notifications. A
  // phone that stays signed in (the one that changed the password) registers
  // again on its next launch or return to the foreground.
  try {
    await unregisterAllPushDevicesForUser(userId);
  } catch {
    // Best effort: every credential is already revoked.
  }
}
