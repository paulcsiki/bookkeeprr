import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { flushQueuedProgress } from '@/api/hooks/useReadingProgress';
import { useMe } from '@/api/hooks/useMe';
import { migrateLegacyQueue } from '@/features/reader/lib/offline-queue';
import { isOnlineNow, useConnectivity } from '@/state/connectivityStore';

/**
 * Sends the reading progress queued while offline: once signed in, on every
 * app foreground and on each offline-to-online transition. When something was
 * sent, the progress-derived views (Continue reading, series read state) are
 * refreshed. Side-effect only; renders nothing. Mounted once in `App.tsx`.
 */
export function ProgressQueueFlusher() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  const creds = state.status === 'authenticated' ? state.creds : null;
  // Only this account's writes are sent, so wait until we know who it is: the
  // id pinned to these credentials by a /me made with them (useMe fetches it).
  useMe();
  const userId = creds?.userId ?? null;
  useEffect(() => {
    if (creds === null || userId === null) return;
    // Writes queued by an older build adopt this account first (once).
    const migrated = migrateLegacyQueue({ serverUrl: creds.serverUrl, userId }).catch(
      () => undefined,
    );
    const flush = () => {
      if (!isOnlineNow()) return;
      void migrated
        .then(() => flushQueuedProgress(creds, { userId, onAuthFail: () => signOut() }))
        .then((r) => {
          if (r.flushed === 0) return;
          void qc.invalidateQueries({ queryKey: ['continue-reading'] });
          void qc.invalidateQueries({ queryKey: ['series'] });
          void qc.invalidateQueries({ queryKey: ['library'] });
        })
        .catch(() => undefined);
    };
    flush();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') flush();
    });
    let wasOnline = isOnlineNow();
    const unsub = useConnectivity.subscribe(() => {
      const online = isOnlineNow();
      if (online && !wasOnline) flush();
      wasOnline = online;
    });
    return () => {
      sub.remove();
      unsub();
    };
  }, [creds, userId, signOut, qc]);
  return null;
}
