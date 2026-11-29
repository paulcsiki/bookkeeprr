import { fmtMins, PERIOD_NOTE } from '@/components/dashboard';
import type { StatsPeriod } from '@/server/db/reading-stats-agg';
import type { DashboardData } from './data';

function minsLabel(min: number): string {
  const f = fmtMins(min);
  return f.u ? `${f.v}${f.u}` : f.v;
}

/**
 * The one-line "what matters today" summary under the greeting: the next
 * release landing today/tomorrow, time read this period (or the title waiting
 * to be resumed), and the current streak. A brand-new install gets a welcome.
 */
export function DashboardSummary({
  data,
  period,
}: {
  data: Pick<DashboardData, 'releases' | 'continueItems' | 'recent' | 'personal'>;
  period: StatsPeriod;
}): React.JSX.Element {
  const cur = data.personal.current;
  const note = PERIOD_NOTE[period];
  const isNew =
    data.recent.length === 0 &&
    data.continueItems.length === 0 &&
    data.releases.length === 0 &&
    cur.minutes <= 0;

  if (isNew) {
    return (
      <p className="mt-3 text-[15px] text-muted-foreground">
        Welcome to bookkeeprr. Add a few series and this page fills itself in.
      </p>
    );
  }

  const bits: React.ReactNode[] = [];
  const soon = data.releases.find((r) => r.soon);
  if (soon) {
    bits.push(
      <span key="r">
        <span className="text-foreground">
          {soon.title} {soon.detail}
        </span>{' '}
        lands {soon.whenLabel.toLowerCase()}
      </span>,
    );
  }
  if (cur.minutes > 0) {
    bits.push(
      <span key="m">
        <span className="font-mono text-foreground">{minsLabel(cur.minutes)}</span> read {note}
      </span>,
    );
  } else if (data.continueItems[0]) {
    const c = data.continueItems[0];
    bits.push(
      <span key="c">
        Nothing read {note} yet. <span className="text-foreground">{c.title}</span> is waiting
        {c.positionLabel ? ` at ${c.positionLabel}` : ''}
      </span>,
    );
  }
  if (cur.streakDays > 0) {
    bits.push(
      <span key="s">
        <span className="font-mono text-foreground">{cur.streakDays}-day</span> streak
      </span>,
    );
  }
  if (bits.length === 0) return <></>;

  return (
    <p data-testid="dashboard-summary" className="mt-3 text-[15px] text-muted-foreground">
      {bits.map((b, i) => (
        <span key={i}>
          {i > 0 && (
            <span className="mx-2 text-border" aria-hidden>
              /
            </span>
          )}
          {b}
        </span>
      ))}
    </p>
  );
}
