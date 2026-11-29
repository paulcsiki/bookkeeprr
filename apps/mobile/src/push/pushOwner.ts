// Whose push opt-in is stored on this phone, checked before the app
// re-registers it (MP7-1). An expiry sign-out keeps the opt-in, so a single
// sign-on phone that pairs again every 7 days keeps its notifications; it is
// only used again for the same account on the same server. Another account or
// server drops it (and the FCM token).

import messaging from '@react-native-firebase/messaging';
import type { Credentials } from '@/auth/token-store';
import { pushSettings, type PushOwner } from '@/lib/pushSettings';
import { sameServer } from '@/auth/live-session';

export type OwnerVerdict =
  /** Not opted in: nothing to do. */
  | 'none'
  /** The opt-in belongs to this sign-in: register. */
  | 'ok'
  /** Same server, account not known yet (first /me pending): wait. */
  | 'wait'
  /** Another account or server: the opt-in was dropped. */
  | 'other';

export function ownerOf(c: Credentials): PushOwner {
  return {
    serverUrl: c.serverUrl,
    ...(c.serverId ? { serverId: c.serverId } : {}),
    userId: c.userId ?? null,
    installId: c.installId ?? null,
  };
}

/** How long the FCM token deletion may take; nobody waits for it. */
const DELETE_TOKEN_TIMEOUT_MS = 5_000;

/**
 * Delete the FCM token without waiting (MP7-3): `deleteToken()` needs the
 * network on Android and can hang offline. Bounded, errors ignored.
 */
export function deleteFcmTokenSoon(): void {
  const timeout = new Promise<void>((r) => setTimeout(r, DELETE_TOKEN_TIMEOUT_MS));
  void Promise.race([
    Promise.resolve()
      .then(() => messaging().deleteToken())
      .catch(() => undefined),
    timeout,
  ]);
}

/** Forget the opt-in and the FCM token (another account or server). */
export async function dropPush(): Promise<void> {
  await pushSettings.clear().catch(() => undefined);
  deleteFcmTokenSoon();
}

/** Check (and, for this sign-in, refresh) the stored opt-in's owner. */
export async function checkPushOwner(live: Credentials): Promise<OwnerVerdict> {
  const s = await pushSettings.get();
  if (!s.userOptedIn) return 'none';
  const me = ownerOf(live);
  // Opted in before owners were recorded: it belongs to the session that is
  // signed in now (earlier builds cleared it on every session change).
  if (!s.owner) {
    await pushSettings.setEnabled(true, s.registeredToken, me);
    return 'ok';
  }
  const o = s.owner;
  if (!sameServer(o, live)) {
    await dropPush();
    return 'other';
  }
  if (o.installId !== null && o.installId === me.installId) {
    // Fill in what this sign-in learned since (the account id, the server's
    // stable id: R9-4), so another address of the server matches later.
    if ((o.userId === null && me.userId !== null) || (!o.serverId && me.serverId)) {
      await pushSettings.setEnabled(true, s.registeredToken, me, s.registeredAt);
    }
    return 'ok';
  }
  // Signed in again (a new sign-in on this phone): only the same account.
  if (me.userId === null) return 'wait';
  if (o.userId !== null && o.userId === me.userId) {
    await pushSettings.setEnabled(true, s.registeredToken, me);
    return 'ok';
  }
  await dropPush();
  return 'other';
}
