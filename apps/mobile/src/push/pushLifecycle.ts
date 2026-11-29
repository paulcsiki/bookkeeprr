// Keeps this install's push registration current while the user is opted in
// for this account (MP6-2, MP7-1): FCM rotates tokens, and a rotated token that is never registered
// silently ends pushes. At sign-in / launch and on every return to the
// foreground the current token is re-registered (`refreshToken`), and every
// rotation `onTokenRefresh` reports is registered at once. Always with the
// live credentials, never a token captured earlier.

import { AppState } from 'react-native';
import messaging from '@react-native-firebase/messaging';
import { getLiveCreds } from '@/auth/live-session';
import { isOnlineNow } from '@/state/connectivityStore';
import { PushService, registerRotatedToken } from './PushService';
import { checkPushOwner } from './pushOwner';

/** Start following the token; returns the cleanup. Safe while signed out. */
export function startPushLifecycle(): () => void {
  const refresh = () => {
    const live = getLiveCreds();
    if (live === null || !isOnlineNow()) return;
    // Only the account the opt-in belongs to (MP7-1): an expiry sign-out kept
    // it, and the same account signing in again gets its pushes back.
    void checkPushOwner(live)
      .then((v) =>
        v === 'ok'
          ? new PushService({ serverUrl: live.serverUrl, accessToken: live.token }).refreshToken()
          : undefined,
      )
      .catch(() => undefined);
  };
  refresh();
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') refresh();
  });
  let unsubscribe: (() => void) | null = null;
  try {
    unsubscribe = messaging().onTokenRefresh((token: string) => {
      const live = getLiveCreds();
      if (live === null) return;
      void checkPushOwner(live)
        .then((v) =>
          v === 'ok' ? registerRotatedToken(live.serverUrl, live.token, token) : undefined,
        )
        .catch(() => undefined);
    });
  } catch {
    // Messaging unavailable (no Firebase config): nothing to follow.
  }
  return () => {
    sub?.remove();
    unsubscribe?.();
  };
}
