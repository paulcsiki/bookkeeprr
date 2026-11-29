import { Globe } from 'lucide-react';
import { compactNum, fmtMins, PERIOD_NOTE } from '@/components/dashboard';
import { ZeroCaption } from './WidgetEmpty';
import { StatStrip, WidgetCard, WidgetHead } from './parts';
import type { ServerTotals } from '@/server/db/dashboard-agg';
import type { StatsPeriod } from '@/server/db/reading-stats-agg';

type Props = { server: ServerTotals; period: StatsPeriod };

/**
 * Server totals: the same aligned four-tile strip as Your reading (time, books,
 * units, active readers) summed over every member. A fully inactive period
 * greys the values and adds a caption; the member count always reflects the
 * real roster.
 */
export function ServerWidget({ server, period }: Props): React.JSX.Element {
  const empty = server.minutes <= 0 && server.booksFinished <= 0 && server.units <= 0;
  const note = PERIOD_NOTE[period];
  const m = fmtMins(server.minutes);

  return (
    <WidgetCard>
      <WidgetHead
        icon={Globe}
        title="Server totals"
        sub={note}
        action={
          <span className="font-mono text-[12px] text-muted-foreground">all members combined</span>
        }
      />
      <StatStrip
        muted={empty}
        tiles={[
          { label: 'Time read', value: m.v, unit: m.u || undefined },
          {
            label: 'Books finished',
            value: server.booksFinished,
            unit: server.booksFinished === 1 ? 'book' : 'books',
          },
          { label: 'Units read', value: compactNum(server.units), unit: 'ch / vol' },
          {
            label: 'Active readers',
            value: server.activeReaders,
            unit: `of ${server.totalMembers}`,
          },
        ]}
      />
      {empty && <ZeroCaption>No reading recorded across the server {note}.</ZeroCaption>}
    </WidgetCard>
  );
}
