import type { QueryClient } from '@tanstack/react-query';
import { resetServerReachability } from './connectivityStore';
import { resetDiscoverAdds } from './discoverAddStore';
import { resetLinksBanner } from '@/features/suwayomi/linksBanner';
import { clearUserLocalData, type SessionChange } from './userLocalData';
import TrackPlayer from 'react-native-track-player';
import { setNowPlaying } from './nowPlayingStore';

/**
 * Runs on every sign-in and sign-out (AuthProvider `onSessionChange`): nothing
 * cached or marked locally for one account may be shown to, or used for, the
 * next. Covers the query cache, client-side overlays on server data, and the
 * previous server's reachability and dismissed notices, and the account's
 * data kept on the device (recent searches, profile snapshots, Discover
 * filter, notification history: `clearUserLocalData`).
 */
export function resetSessionState(queryClient: QueryClient, change?: SessionChange): void {
  queryClient.clear();
  resetDiscoverAdds();
  resetServerReachability();
  resetLinksBanner();
  void clearUserLocalData(change);
  // The previous account's audiobook stops and its mini player goes (MP6-3):
  // the next account must not see it, and its progress must not be committed
  // under the new sign-in.
  setNowPlaying(null);
  void Promise.resolve()
    .then(() => TrackPlayer.reset())
    .catch(() => undefined);
}
