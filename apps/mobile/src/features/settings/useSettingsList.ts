import { useAuth } from '@/auth/AuthContext';
import { AppConfig } from '@/lib/appConfig';
import { useMe, useServerVersion, useUpdatesSettings } from '@/api/hooks';
import { useIsOnline } from '@/features/system/online';
import { fmtBytes } from '@/features/downloads/model';
import { useOfflineDownloads } from '@/features/reader/lib/useOfflineDownloads';
import type { SettingsNavItem } from '@/features/settings/settings-nav';

/** Name, email and role of the signed-in user, falling back to the server host. */
export function useIdentity() {
  const { state } = useAuth();
  const me = useMe();
  const host =
    state.status === 'authenticated'
      ? state.creds.serverUrl.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
      : 'local';
  const name = me.data?.displayName?.trim() || me.data?.username || 'You';
  const email = me.data?.email ?? `${host}@local`;
  const isAdmin = me.data?.role === 'admin';
  return { host, name, email, isAdmin, role: isAdmin ? 'Admin' : 'Member' };
}

/** What a settings list row shows on its trailing side. */
export interface RowMeta {
  valueOf: (item: SettingsNavItem) => string | undefined;
  badgeOf: (item: SettingsNavItem) => { label: string; tone: 'primary' | 'warn' } | undefined;
  footer: string;
}

/**
 * The shared facts of the settings list, phone and tablet alike: the Downloads
 * size, the app version, the "Update available" badge and the mono footer.
 */
export function useRowMeta(isAdmin: boolean, host: string): RowMeta {
  const online = useIsOnline();
  const updates = useUpdatesSettings({ enabled: isAdmin && online });
  const downloads = useOfflineDownloads();
  const serverVersion = useServerVersion();
  const downloadedBytes = (downloads.items ?? []).reduce((sum, i) => sum + i.bytes, 0);
  return {
    valueOf: (item) => {
      if (item.key === 'downloads') return fmtBytes(downloadedBytes);
      if (item.key === 'version') return AppConfig.version;
      return undefined;
    },
    badgeOf: (item) =>
      item.key === 'updates' && updates.data?.updateAvailable
        ? { label: 'Update available', tone: 'primary' }
        : undefined,
    footer: [host, `app ${AppConfig.version}`, serverVersion ? `server ${serverVersion}` : null]
      .filter(Boolean)
      .join(' · '),
  };
}
