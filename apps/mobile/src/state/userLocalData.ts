// Per-account data the app keeps on the device, removed on every sign-in and
// sign-out (MA5-1: a shared phone must not show one account's reading history
// or searches to the next). Push settings are per account too (MP6-1), kept
// across an expiry sign-out for the same account (MP7-1).
// Per-device settings stay: appearance, reader text and offline settings, the
// tablet layout, the recent server list, the device id, the "update
// dismissed" note and the changelog marker.
// Offline downloads and the offline progress queue follow their own,
// documented sign-out policy (AuthContext.signOut).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRecentSearches, RECENT_SEARCHES_KEY } from './recentSearchesStore';
import { useDiscoverFilter, DISCOVER_FILTER_KEY } from '@/features/discover/filterStore';
import { PROFILE_SNAPSHOT_PREFIX } from '@/api/hooks/useUserProfile';
import { NOTIFICATION_HISTORY_KEY } from '@/push/notificationHistory';
import { FAIL_BANNER_DISMISS_KEY } from '@/features/activity/useBannerDismissal';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { PUSH_SETTINGS_KEY, pushSettings } from '@/lib/pushSettings';
import { deleteFcmTokenSoon } from '@/push/pushOwner';
import { sameServer } from '@/auth/live-session';

/** Fixed AsyncStorage keys that belong to the signed-in account. */
/** What changed the session (AuthProvider `onSessionChange`). */
export type SessionChange =
  | { kind: 'sign-in'; serverUrl: string; serverId?: string }
  /** `expired`: the sign-in ended on its own (a 401 / refused refresh). */
  | { kind: 'sign-out'; expired: boolean };

/** Fixed AsyncStorage keys that belong to the signed-in account. */
export const USER_LOCAL_KEYS: readonly string[] = [
  RECENT_SEARCHES_KEY, // recent search terms
  DISCOVER_FILTER_KEY, // Discover provider / Suwayomi source choices
  NOTIFICATION_HISTORY_KEY, // pushes this account received
  FAIL_BANNER_DISMISS_KEY, // dismissed "downloads failed" banner count
];

/**
 * Whether the push opt-in survives this change (MP7-1): an expiry sign-out
 * keeps it (the same account pairing again gets pushes back; the owner check
 * in `pushOwner` drops it for anyone else), and so does a sign-in on the same
 * server as the opt-in's owner (the account is verified once it is known).
 * An explicit sign-out, or a sign-in on another server, drops it.
 */
async function pushSurvives(change: SessionChange | undefined): Promise<boolean> {
  if (change === undefined) return false;
  if (change.kind === 'sign-out') return change.expired;
  const s = await pushSettings.get().catch(() => null);
  return !!s?.userOptedIn && !!s.owner && sameServer(s.owner, change);
}

/**
 * Forget this account's local data: the in-memory stores at once (nothing is
 * shown to the next account), then the stored copies, including every
 * profile snapshot (reading history, stats, activity) and, on a sign-out, the
 * cached profile photo files. The stored data goes before the FCM token is
 * deleted, which is never waited for (MP7-3). Best effort.
 */
export async function clearUserLocalData(change?: SessionChange): Promise<void> {
  useRecentSearches.setState({ terms: [], hydrated: true });
  useDiscoverFilter.setState({ providers: {}, suwayomiSources: {}, hydrated: true });
  const keepPush = await pushSurvives(change);
  const push = keepPush ? null : await pushSettings.get().catch(() => null);
  try {
    const all = await AsyncStorage.getAllKeys();
    const snapshots = all.filter((k) => k.startsWith(PROFILE_SNAPSHOT_PREFIX));
    await AsyncStorage.removeMany([
      ...USER_LOCAL_KEYS,
      ...(keepPush ? [] : [PUSH_SETTINGS_KEY]),
      ...snapshots,
    ]);
  } catch {
    // Storage unavailable: the in-memory state is already clear.
  }
  // The previous account's photo files (MP7-6). Only on a sign-out: a sign-in
  // may already be caching the new account's photo there.
  if (change?.kind === 'sign-out') {
    await ReactNativeBlobUtil.fs
      .unlink(`${ReactNativeBlobUtil.fs.dirs.DocumentDir}/profile`)
      .catch(() => undefined);
  }
  // A dropped opt-in also drops the device's FCM token, so a registration the
  // server still holds (a 401 sign-out couldn't remove it) reaches a dead
  // token. Not awaited: it can hang offline (MP7-3).
  if (push?.userOptedIn) deleteFcmTokenSoon();
}
