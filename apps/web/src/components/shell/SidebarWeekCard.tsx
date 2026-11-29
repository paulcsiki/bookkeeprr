import { Check, Clock3, Flame } from 'lucide-react';
import { fmtMins } from '@/components/dashboard/format';
import type { ReadingStats } from '@/components/reader/hooks/useReadingStats';
import type { ReadingGoals } from './useSidebarGoals';

/** Compact "This week" reading summary for the sidebar footer. */
export function SidebarWeekCard({
  stats,
  goals,
  booksThisYear,
}: {
  stats: ReadingStats | undefined;
  goals: ReadingGoals | undefined;
  booksThisYear: number | undefined;
}): React.JSX.Element | null {
  if (!stats) return null;
  const finished = stats.finishedThisWeek ?? 0;
  if (stats.totalSeconds <= 0 && stats.streak <= 0 && finished <= 0) return null;

  const time = fmtMins(stats.totalSeconds / 60);
  const target = goals?.yearlyBooks ?? null;
  const done = booksThisYear ?? 0;

  return (
    <div className="mx-2 mb-2 hidden rounded-lg border border-border bg-background p-3 lg:block">
      <div className="mb-2 font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">
        This week
      </div>
      <div className="flex items-start justify-between gap-2">
        <div title="Time read this week" className="flex items-center gap-1.5">
          <Clock3 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <span className="font-display text-[15px] font-semibold">
            {time.v}
            {time.u}
          </span>
        </div>
        <div title="Day streak" className="flex items-center gap-1">
          <Flame className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <span className="font-display text-[15px] font-semibold">{stats.streak}</span>
        </div>
        <div title="Finished this week" className="flex items-center gap-1">
          <Check className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <span className="font-display text-[15px] font-semibold">{finished}</span>
        </div>
      </div>
      {target != null && target > 0 && (
        <div className="mt-3">
          <div className="mb-1 font-mono text-[10.5px] text-muted-foreground">
            {done} / {target} books
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={target}
            aria-valuenow={done}
            aria-label="Yearly books goal"
            className="h-[5px] overflow-hidden rounded-full bg-elevated"
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${Math.min(100, Math.round((done / target) * 100))}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
