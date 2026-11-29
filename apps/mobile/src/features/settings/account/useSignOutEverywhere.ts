// "Sign out everywhere" (POST /api/auth/logout/all with this phone's Bearer
// token): the server revokes every browser session, every mobile token
// (this phone's too), every AI agent connection, unused pairing codes and
// known-device tokens, and replaces the calendar feed link. On success this
// phone signs out the explicit way (so its queued offline progress is
// dropped, like any sign-out the user chose) and lands on onboarding.
//
// The confirmation is a native Alert: a UIAlertController on iOS and a
// Material dialog on Android, the same as the app's other sign-out prompts.

import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useAuth } from '@/auth/AuthContext';
import { clearQueue } from '@/features/reader/lib/offline-queue';
import { createApiClient, ApiError, isSignedOut401 } from '@/api/client';
import { knownDeviceStore } from '@/auth/known-device-store';
import { forgetSessionExpiry } from '@/auth/sign-out-reason';
import { useOnlineGate } from '@/features/system/online';
import { deviceNounTitle, useDeviceNoun } from '@/components/kit';

export const SIGN_OUT_EVERYWHERE_TITLE = 'Sign out everywhere?';
/** The app on the user's other devices: "phones" from a phone, "devices" from a tablet. */
const others = (device: string) =>
  device === 'this phone' || device === 'this iPhone' ? 'your other phones' : 'your other devices';

/** The confirm text; `device` is the `useDeviceNoun()` noun ("this iPhone", "this phone", "this iPad"). */
export function signOutEverywhereMessage(device: string): string {
  return (
    `${deviceNounTitle(device)} is signed out, along with the app on ${others(device)}, ` +
    'every browser, every paired device and every AI agent you connected. Pairing codes ' +
    'not used yet stop working. Personal API keys keep working. Your calendar feed link ' +
    "is replaced, so re-add any calendar subscriptions. You'll need to sign in again."
  );
}

/** The Sessions page row description. */
export function signOutEverywhereDesc(device: string): string {
  return (
    `Signs out ${device}, ${others(device)}, every browser and paired device, and ` +
    'disconnects your AI agents. It also replaces your calendar feed link, so calendar ' +
    'subscriptions must be re-added. Use it if you think someone else has your password.'
  );
}

type Reply = { ok: true; knownDeviceToken?: string };

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const body = err.body as { message?: unknown } | null;
    if (body && typeof body.message === 'string' && body.message.length > 0) return body.message;
    if (err.status === 0) return 'The server did not answer. Try again.';
  }
  return 'Could not sign out everywhere. Try again.';
}

export function useSignOutEverywhere(): { confirm: () => void; pending: boolean } {
  const { state, signOut } = useAuth();
  const { gate } = useOnlineGate();
  const deviceNoun = useDeviceNoun();
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  async function run(): Promise<void> {
    if (state.status !== 'authenticated' || running.current) return;
    // A ref, not state: two alerts opened by a fast double tap both see the
    // same render's `pending`.
    running.current = true;
    const creds = state.creds;
    const client = createApiClient(creds, { onAuthFail: () => void signOut() });
    setPending(true);
    let reply: Reply | null;
    try {
      const device = await knownDeviceStore.get(creds.serverUrl).catch(() => null);
      reply = await client.post<Reply>(
        '/api/auth/logout/all',
        {},
        device !== null ? { headers: { 'X-Bookkeeprr-Device': device } } : undefined,
      );
    } catch (err) {
      setPending(false);
      running.current = false;
      // A 401 means this phone's token was already dead: onAuthFail signed
      // out and the reset to onboarding is the UX. A 403 (or anything else)
      // is an error to show; it must never sign out.
      // A renewal that failed for now (still signed in) is shown, not swallowed.
      if (isSignedOut401(err)) return;
      Alert.alert('Could not sign out everywhere', errorMessage(err));
      return;
    }
    // The old known-device token died with every other credential; the
    // server handed this phone a fresh one so it stays known. A proxy can
    // answer 200 with no JSON body (the client then returns null).
    const fresh = reply?.knownDeviceToken;
    if (fresh) {
      await knownDeviceStore.save(creds.serverUrl, fresh).catch(() => undefined);
    }
    // The user chose this sign-out, so this account's queued offline
    // progress goes, even if a request in flight saw the 401 first and
    // already signed out through the expiry path (which keeps the queue).
    await clearQueue(
      {
        serverUrl: creds.serverUrl,
        userId: creds.userId ?? null,
        ...(creds.serverId ? { serverId: creds.serverId } : {}),
      },
      { untagged: true },
    ).catch(() => undefined);
    setPending(false);
    running.current = false;
    forgetSessionExpiry();
    // The server already revoked this phone: no logout call.
    await signOut({ serverRevoked: true });
  }

  const confirm = gate(() => {
    if (pending || running.current) return;
    Alert.alert(SIGN_OUT_EVERYWHERE_TITLE, signOutEverywhereMessage(deviceNoun), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out everywhere', style: 'destructive', onPress: () => void run() },
    ]);
  });

  return { confirm: () => void confirm(), pending };
}
