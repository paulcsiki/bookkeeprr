import { usePendingLinkCount, useSuwayomiSettings } from '@/api/hooks/useSuwayomi';
import type { SettingsNavItem } from '@/features/settings/settings-nav';

/** The "n to review" badge of the Suwayomi links row (admins, Suwayomi configured). */
export function useSuwayomiBadge(
  enabled: boolean,
): (item: SettingsNavItem) => { label: string; tone: 'warn' } | undefined {
  const settings = useSuwayomiSettings(enabled);
  const configured = settings.data?.enabled === true && (settings.data?.baseUrl ?? '') !== '';
  const pending = usePendingLinkCount(enabled && configured);
  return (item) =>
    item.key === 'suwayomi-links' && pending > 0
      ? { label: `${pending} to review`, tone: 'warn' }
      : undefined;
}
