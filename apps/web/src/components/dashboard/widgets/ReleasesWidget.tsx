import Link from 'next/link';
import { CalendarDays, Compass } from 'lucide-react';
import { ContentTypePill } from '@/components/ContentTypePill';
import { cn } from '@/lib/utils';
import { WidgetEmpty } from './WidgetEmpty';
import { BTN, DashCover, SeeAll, WidgetCard, WidgetHead } from './parts';
import type { ReleaseItem } from '../../../app/(app)/dashboard/data';

/** "Nov" + 20 from a YYYY-MM-DD day string (UTC). */
function dateParts(date: string): { month: string; day: number } {
  const d = new Date(`${date}T00:00:00.000Z`);
  return {
    month: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
    day: d.getUTCDate(),
  };
}

/**
 * Upcoming releases: the next monitored volumes/issues, each with a date tile
 * (primary-filled when it lands today/tomorrow), a small cover, the title, a
 * solid type pill and the detail. Empty → "No upcoming releases" with Discover.
 */
export function ReleasesWidget({ items }: { items: ReleaseItem[] }): React.JSX.Element {
  return (
    <WidgetCard>
      <WidgetHead
        icon={CalendarDays}
        title="Upcoming releases"
        action={items.length > 0 ? <SeeAll href="/calendar" label="Calendar" /> : undefined}
      />
      {items.length === 0 ? (
        <WidgetEmpty
          variant="primary"
          icon={<CalendarDays />}
          title="No upcoming releases"
          body="New volumes and issues for series you monitor will land here."
          action={
            <Link href="/discover" className={cn(BTN.base, BTN.sm, BTN.primary)}>
              <Compass className="size-[15px]" aria-hidden /> Discover series
            </Link>
          }
          minHeight={220}
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((r) => {
            const { month, day } = dateParts(r.date);
            return (
              <li key={r.volumeId}>
                <Link
                  href={`/library/${r.seriesId}`}
                  className="grid grid-cols-[44px_28px_minmax(0,1fr)] items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-hover"
                >
                  <span
                    data-testid="release-date"
                    className={cn(
                      'flex h-11 flex-col items-center justify-center rounded-lg border',
                      r.soon
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-elevated text-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'font-mono text-[9.5px] uppercase tracking-[0.1em]',
                        !r.soon && 'text-muted-foreground',
                      )}
                    >
                      {month}
                    </span>
                    <span className="font-display text-[17px] font-semibold leading-none tabular-nums">
                      {day}
                    </span>
                  </span>
                  <DashCover
                    src={r.coverUrl}
                    title={r.title}
                    contentType={r.contentType}
                    className="aspect-[2/3] w-[28px]"
                    rounded="rounded"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-[14.5px] font-medium text-foreground">
                      {r.title}
                    </span>
                    <span className="mt-1 flex min-w-0 items-center gap-1.5">
                      <ContentTypePill type={r.contentType} variant="solid" size="xs" />
                      <span className="truncate font-mono text-[12px] text-muted-foreground">
                        {r.detail}
                      </span>
                      {r.soon && (
                        <span className="ml-auto shrink-0 font-mono text-[12px] font-semibold text-primary">
                          {r.whenLabel}
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </WidgetCard>
  );
}
