import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { UserProfileResponse } from '@/api/schemas';
import { useProfile } from '@/state/profileStore';
import { useMe } from './useMe';

/** Prefix of every stored profile snapshot (cleared on sign-in / sign-out). */
export const PROFILE_SNAPSHOT_PREFIX = 'profile-dossier/v1:';

/** AsyncStorage key for the last good profile payload of a server + user. */
export function profileSnapshotKey(serverUrl: string, userId: number): string {
  return `${PROFILE_SNAPSHOT_PREFIX}${serverUrl.replace(/\/$/, '')}:${userId}`;
}

type Snapshot = { at: number; data: unknown };

/**
 * The signed-in user's id: the cached profile (works offline and on a cold
 * start) first, else `GET /api/mobile/me`.
 */
export function useOwnProfileId(): number | null {
  const cached = useProfile((s) => s.id);
  const me = useMe();
  return cached ?? me.data?.id ?? null;
}

/**
 * Fetch + validate a profile dossier (lifetime stats, in-progress + finished
 * titles, recent activity, format mix, trend, heatmap). The last good payload
 * is kept in AsyncStorage so the screen can show it offline, with
 * `dataUpdatedAt` set to when it was fetched.
 */
export function useUserProfile(userId: number | null) {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const valid = userId != null && Number.isInteger(userId) && userId > 0;
  const key = ['user-profile', userId] as const;

  // Seed the cache from the stored snapshot when nothing fresher is there yet.
  useEffect(() => {
    if (!valid || !serverUrl) return;
    let live = true;
    AsyncStorage.getItem(profileSnapshotKey(serverUrl, userId))
      .then((raw) => {
        if (!live || raw == null || qc.getQueryData(key) !== undefined) return;
        const snap = JSON.parse(raw) as Snapshot;
        const parsed = UserProfileResponse.safeParse(snap.data);
        if (parsed.success) qc.setQueryData(key, parsed.data, { updatedAt: snap.at });
      })
      .catch(() => {
        /* a missing or corrupt snapshot just means no offline copy */
      });
    return () => {
      live = false;
    };
  }, [valid, serverUrl, userId, qc]);

  return useQuery({
    enabled: state.status === 'authenticated' && valid,
    queryKey: key,
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const raw = await client.get(`/api/profile/${userId}`);
      const data = UserProfileResponse.parse(raw);
      const snap: Snapshot = { at: Date.now(), data: raw };
      AsyncStorage.setItem(profileSnapshotKey(serverUrl, userId!), JSON.stringify(snap)).catch(
        () => {
          /* best effort */
        },
      );
      return data;
    },
  });
}
