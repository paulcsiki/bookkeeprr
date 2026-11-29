import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ContentType } from '@/server/content-type';
import type { CalendarEntry } from '@/server/db/calendar';
import {
  calendarQuery,
  daysAwayLabel,
  formatMonthDay,
  formatMonthName,
  monthKey,
  parseYmd,
  localToday,
  startOfMonthUtc,
  unitLabelBesideTitle,
  emptyCalendarHint,
} from './lib';

type Props = {
  monthStart: Date;
  nextRelease: CalendarEntry | null;
  type?: ContentType;
  /** The day counts start from (defaults to the viewer's local date). */
  today?: Date;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function EmptyMonthBanner({
  monthStart,
  nextRelease,
  type,
  today = localToday(),
}: Props): React.JSX.Element {
  const monthName = formatMonthName(monthStart);
  let detail: React.ReactNode;
  let action: React.ReactNode;
  if (nextRelease) {
    const when = parseYmd(nextRelease.date);
    const days = Math.max(0, Math.round((when.getTime() - today.getTime()) / DAY_MS));
    const targetMonth = formatMonthName(when);
    const unit = unitLabelBesideTitle(nextRelease);
    const name = unit ? `${nextRelease.seriesTitle} ${unit}` : nextRelease.seriesTitle;
    detail = `Next release: ${name} on ${formatMonthDay(when)} - ${daysAwayLabel(days)}`;
    action = (
      <Button asChild variant="outline" size="sm">
        <Link
          href={{
            pathname: '/calendar',
            query: calendarQuery({ month: monthKey(startOfMonthUtc(when)), type }),
          }}
        >
          {`Jump to ${targetMonth} ->`}
        </Link>
      </Button>
    );
  } else {
    detail = `Nothing is scheduled yet. ${emptyCalendarHint(type)}`;
    action = (
      <Button asChild variant="outline" size="sm">
        <Link href="/discover">Find series on Discover</Link>
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-l-2 border-border border-l-primary bg-elevated px-5 py-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated-2 text-primary">
        <Sparkles className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-display text-base font-semibold tracking-tight">
          No releases scheduled in {monthName}.
        </div>
        <div className="mt-0.5 text-[13px] text-muted-foreground">{detail}</div>
      </div>
      {action}
    </div>
  );
}
