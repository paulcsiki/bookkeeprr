import { listCalendarEntries } from '@/server/db/calendar';
import { PageHeader } from '@/components/shell/PageHeader';
import { CalendarView } from './CalendarView';
import { SubscribeButton } from './SubscribeDialog';
import {
  addDaysUtc,
  addMonthsUtc,
  monthGridDays,
  monthKey,
  parseMonthKey,
  parseTypeFilter,
  startOfMonthUtc,
  todayUtc,
} from './lib';

export const dynamic = 'force-dynamic';

/** Rows read for the next-release banner and the Coming up strip. */
const UPCOMING_LIMIT = 50;

type SearchParams = Promise<{ month?: string; type?: string }>;

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<React.JSX.Element> {
  const { month, type: rawType } = await searchParams;
  const type = parseTypeFilter(rawType);
  // Without ?month= the server can only pick the UTC month; CalendarView
  // switches to the viewer's month if that differs.
  const monthStart = month ? parseMonthKey(month) : startOfMonthUtc(todayUtc());
  const days = monthGridDays(monthStart);
  const from = days[0]!;
  // exclusive upper bound = day after last grid cell
  const to = new Date(days[41]!.getTime() + 24 * 60 * 60 * 1000);
  // From the day before the UTC date: the viewer's local today can be a day
  // behind it, and CalendarView trims to the viewer's today in the browser.
  const today = todayUtc();
  const [entries, upcoming] = await Promise.all([
    listCalendarEntries(from, to, { units: 'all' }),
    listCalendarEntries(addDaysUtc(today, -1), addDaysUtc(today, 366), {
      limit: UPCOMING_LIMIT,
      contentType: type,
      units: 'all',
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        subtitle="Upcoming releases across your library."
        actions={
          <>
            <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              {monthKey(addMonthsUtc(monthStart, 0))}
            </span>
            <SubscribeButton />
          </>
        }
      />
      <CalendarView
        entries={entries}
        monthIso={monthKey(monthStart)}
        type={type}
        upcoming={upcoming}
        monthFromUrl={Boolean(month)}
      />
    </div>
  );
}
