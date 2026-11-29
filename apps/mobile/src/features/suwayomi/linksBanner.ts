import { create } from 'zustand';
import { usePendingLinkCount, useSuwayomiSettings } from '@/api/hooks/useSuwayomi';

/**
 * Dismissed for this app session only (web: per page load); never persisted,
 * and cleared on every sign-in and sign-out (sessionReset), so another
 * account or server starts with the banner back.
 */
export const useLinksBannerDismissed = create<{ dismissed: boolean; dismiss: () => void }>(
  (set) => ({ dismissed: false, dismiss: () => set({ dismissed: true }) }),
);

export function resetLinksBanner(): void {
  useLinksBannerDismissed.setState({ dismissed: false });
}

/**
 * Home's "N Suwayomi links need review" banner (web PendingLinksBanner): for
 * an admin whose server has Suwayomi enabled with a URL, counting proposed
 * plus broken links. Nothing while loading, on an error, at zero or for
 * members (the settings route is admin-only, so members never ask).
 */
export function useSuwayomiLinksBanner(isAdmin: boolean): {
  count: number;
  visible: boolean;
  dismiss: () => void;
} {
  const settings = useSuwayomiSettings(isAdmin);
  const configured = isAdmin && !!settings.data?.enabled && !!settings.data.baseUrl.trim();
  const count = usePendingLinkCount(configured);
  const { dismissed, dismiss } = useLinksBannerDismissed();
  return { count, visible: configured && count > 0 && !dismissed, dismiss };
}

export function linksBannerCopy(count: number): string {
  return `${count} Suwayomi ${count === 1 ? 'link needs' : 'links need'} review`;
}
