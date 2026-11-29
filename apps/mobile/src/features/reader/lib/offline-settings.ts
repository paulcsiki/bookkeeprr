import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';

export interface OfflineSettings {
  autoDownloadNext: boolean;
  wifiOnly: boolean;
  /** Delete a downloaded item from this phone once it is marked finished. */
  autoRemoveFinished: boolean;
}

const KEY = 'reader/offline-settings/v1';
const DEFAULTS: OfflineSettings = {
  autoDownloadNext: true,
  wifiOnly: true,
  autoRemoveFinished: false,
};

export async function loadOfflineSettings(): Promise<OfflineSettings> {
  const raw = await AsyncStorage.getItem(KEY);
  if (raw === null) return { ...DEFAULTS };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      const p = parsed as Partial<OfflineSettings>;
      return {
        autoDownloadNext:
          typeof p.autoDownloadNext === 'boolean' ? p.autoDownloadNext : DEFAULTS.autoDownloadNext,
        wifiOnly: typeof p.wifiOnly === 'boolean' ? p.wifiOnly : DEFAULTS.wifiOnly,
        autoRemoveFinished:
          typeof p.autoRemoveFinished === 'boolean'
            ? p.autoRemoveFinished
            : DEFAULTS.autoRemoveFinished,
      };
    }
  } catch {
    /* fall through */
  }
  return { ...DEFAULTS };
}

export async function saveOfflineSettings(next: OfflineSettings): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

export function useOfflineSettings(): {
  settings: OfflineSettings;
  /** Setters resolve once the change is persisted (downloads read it from storage). */
  setAutoDownloadNext: (v: boolean) => Promise<void>;
  setWifiOnly: (v: boolean) => Promise<void>;
  setAutoRemoveFinished: (v: boolean) => Promise<void>;
} {
  const [settings, setSettings] = useState<OfflineSettings>(DEFAULTS);
  const current = useRef<OfflineSettings>(DEFAULTS);

  useEffect(() => {
    let cancelled = false;
    loadOfflineSettings().then((s) => {
      if (cancelled) return;
      current.current = s;
      setSettings(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function update(patch: Partial<OfflineSettings>): Promise<void> {
    const next = { ...current.current, ...patch };
    current.current = next;
    setSettings(next);
    return saveOfflineSettings(next).catch(() => {
      /* best-effort persistence */
    });
  }

  return {
    settings,
    setAutoDownloadNext: (v) => update({ autoDownloadNext: v }),
    setWifiOnly: (v) => update({ wifiOnly: v }),
    setAutoRemoveFinished: (v) => update({ autoRemoveFinished: v }),
  };
}
