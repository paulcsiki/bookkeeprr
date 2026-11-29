import { cn } from '@/lib/utils';
import type { DownloadCounts } from './useDownloadCounts';

/**
 * Solid count pill for the Activity nav item. Failures from the last day take
 * priority (destructive); otherwise the active download count (primary). Old
 * failures alone do not badge.
 */
export function ActivityNavBadge({ counts }: { counts: DownloadCounts }): React.JSX.Element | null {
  const failing = counts.failedRecent > 0;
  const n = failing ? counts.failedRecent : counts.active;
  if (n <= 0) return null;
  const label = failing ? `${n} failed in the last day` : `${n} active downloads`;
  return (
    <span
      data-testid="activity-nav-badge"
      title={label}
      className={cn(
        'rounded-full px-1.5 py-px font-mono text-[10.5px] leading-4',
        failing
          ? 'bg-destructive text-destructive-foreground'
          : 'bg-primary text-primary-foreground',
      )}
    >
      <span aria-hidden>{n}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
