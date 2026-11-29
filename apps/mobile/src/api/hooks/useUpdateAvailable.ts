import { Platform } from 'react-native';
import { LATEST_MOBILE_APP } from '@bookkeeprr/logic';
import { AppConfig } from '@/lib/appConfig';
import type { VersionResponse } from '@/api/schemas/version';
import { useVersionCheck } from './useVersionCheck';

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10));
  const pb = b.split('.').map((x) => parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Where this platform installs the app: the server's store link, else the
 * one this build knows (the same shared constant the server reads).
 */
export function storeUrlFor(
  v: Pick<VersionResponse, 'app_store_url' | 'play_store_url'> | undefined,
  os: string = Platform.OS,
): string {
  return os === 'ios'
    ? (v?.app_store_url ?? LATEST_MOBILE_APP.appStoreUrl)
    : (v?.play_store_url ?? LATEST_MOBILE_APP.playStoreUrl);
}

/**
 * "Update available": this app is older than `app_latest`, the newest build
 * live in both stores as the server knows it. Never compared with the server's
 * own version (server releases don't ship app builds). No prompt when the
 * server doesn't say (older servers, or `null`).
 */
export function useUpdateAvailable() {
  const v = useVersionCheck();
  const mobile = AppConfig.version;
  const latest = v.data?.app_latest ?? null;
  const available = latest !== null && compareSemver(mobile, latest) < 0;
  return {
    available,
    mobile,
    latest,
    storeUrl: storeUrlFor(v.data),
    isLoading: v.isLoading,
  };
}
