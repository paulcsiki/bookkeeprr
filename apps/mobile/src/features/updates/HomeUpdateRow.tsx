import { useEffect, useState, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useUpdateAvailable } from '@/api/hooks/useUpdateAvailable';
import { UpdateBanner } from './UpdateBanner';

export const UPDATE_DISMISSED_KEY = 'update-row/dismissed/v1';

/**
 * State behind the "Update available" row at the top of Home: the row to
 * render, or null when there is nothing to show (app current, not loaded yet,
 * or dismissed for this app version). Exposed as a hook so the screen can
 * leave the slot out entirely instead of reserving space for an empty row.
 */
export function useHomeUpdateRow(onOpenChangelog: () => void): ReactNode | null {
  const update = useUpdateAvailable();
  // undefined = not loaded yet (render nothing rather than flash the row).
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(UPDATE_DISMISSED_KEY)
      .then((v) => live && setDismissed(v))
      .catch(() => live && setDismissed(null));
    return () => {
      live = false;
    };
  }, []);

  const latest = update.latest;
  if (!update.available || latest === null || dismissed === undefined || dismissed === latest) {
    return null;
  }

  return (
    <UpdateBanner
      mobile={update.mobile}
      latest={latest}
      onInstall={() => {
        Linking.openURL(update.storeUrl).catch(() => {
          /* best effort: external link */
        });
      }}
      onOpenChangelog={onOpenChangelog}
      onDismiss={() => {
        setDismissed(latest);
        AsyncStorage.setItem(UPDATE_DISMISSED_KEY, latest).catch(() => {
          /* best effort */
        });
      }}
    />
  );
}

/**
 * The "Update available" row at the top of Home. Shown when the app is older
 * than the newest store build (`app_latest`); "Install" opens the App Store or
 * Google Play. Dismissing hides it until a newer build than the one dismissed
 * is out (remembered on the device).
 */
export function HomeUpdateRow({ onOpenChangelog }: { onOpenChangelog: () => void }) {
  const row = useHomeUpdateRow(onOpenChangelog);
  if (!row) return null;
  return <View style={{ marginTop: 4, marginBottom: 12 }}>{row}</View>;
}
