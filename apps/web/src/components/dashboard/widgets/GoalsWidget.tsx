import { Check, Flame, Target } from 'lucide-react';
import { ProgressRing, fmtMins } from '@/components/dashboard';
import { WidgetEmpty } from './WidgetEmpty';
import { WidgetCard, WidgetHead } from './parts';
import { OpenGoalsButton, EditGoalsButton } from '../../../app/(app)/dashboard/GoalsProvider';
import type { GoalsView } from '../../../app/(app)/dashboard/data';

type Tone = 'ok' | 'warn' | 'muted';
type Status = { tone: Tone; text: string };

const TONE_VAR: Record<Tone, string> = {
  ok: '--color-ok',
  warn: '--color-warn',
  muted: '--color-muted-foreground',
};

function minsLabel(min: number): string {
  const f = fmtMins(min);
  return f.u ? `${f.v}${f.u}` : f.v;
}

/**
 * Yearly-books pace: compares books done against the linear expectation for
 * today's day of the year.
 */
export function yearPaceStatus(done: number, target: number, now: Date = new Date()): Status {
  const year = now.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const days = (Date.UTC(year + 1, 0, 1) - start) / 86_400_000;
  const dayOfYear = Math.floor((now.getTime() - start) / 86_400_000) + 1;
  const toGo = Math.max(0, target - done);
  if (done >= target) return { tone: 'ok', text: 'Goal met' };
  const expected = Math.round((dayOfYear / days) * target);
  const diff = done - expected;
  if (diff >= 0) return { tone: 'ok', text: `On pace · ${toGo} to go` };
  return { tone: 'warn', text: `${-diff} behind pace · ${toGo} to go` };
}

function GoalRow({
  ring,
  title,
  fact,
  status,
}: {
  ring: React.ReactNode;
  title: string;
  fact: string;
  status: Status;
}): React.JSX.Element {
  const color = `var(${TONE_VAR[status.tone]})`;
  return (
    <div className="flex items-center gap-4 py-3.5">
      {ring}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[15px] font-semibold text-foreground">{title}</span>
          <span className="shrink-0 font-mono text-[12.5px] tabular-nums text-muted-foreground">
            {fact}
          </span>
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-[13.5px]" style={{ color }}>
          {status.tone !== 'muted' && (
            <span className="size-1.5 rounded-full" style={{ background: color }} aria-hidden />
          )}
          {status.text}
        </div>
      </div>
    </div>
  );
}

/**
 * Reading goals: one row per set goal (yearly books, weekly time, streak), each
 * a compact progress ring plus a status line (on pace / behind / met / time
 * left). No goals set → the "Set a goal" empty state.
 */
export function GoalsWidget({ goals }: { goals: GoalsView }): React.JSX.Element {
  const { goals: g, yearBooksDone, weekMinutesDone, streakDays } = goals;
  const hasGoal = g.yearlyBooks != null || g.weeklyMinutes != null || g.streakDays != null;

  if (!hasGoal) {
    return (
      <WidgetCard>
        <WidgetHead icon={Target} title="Reading goals" />
        <WidgetEmpty
          variant="primary"
          icon={<Target />}
          title="No goals set"
          body="Pick a yearly book count, a weekly reading time or a streak to chase."
          action={<OpenGoalsButton />}
          minHeight={260}
        />
      </WidgetCard>
    );
  }

  const rows: { key: string; node: React.ReactNode }[] = [];
  const year = new Date().getUTCFullYear();

  if (g.yearlyBooks != null) {
    const target = g.yearlyBooks;
    const met = yearBooksDone >= target;
    rows.push({
      key: 'year',
      node: (
        <GoalRow
          ring={
            <ProgressRing
              value={yearBooksDone}
              max={target}
              size={64}
              thickness={6}
              accentVar={met ? '--color-ok' : '--color-primary'}
            >
              <span className="font-display text-[18px] font-semibold leading-none tabular-nums">
                {yearBooksDone}
              </span>
            </ProgressRing>
          }
          title={`${year} books`}
          fact={`${yearBooksDone} / ${target}`}
          status={yearPaceStatus(yearBooksDone, target)}
        />
      ),
    });
  }

  if (g.weeklyMinutes != null) {
    const target = g.weeklyMinutes;
    const met = weekMinutesDone >= target;
    const pct = target > 0 ? Math.round((weekMinutesDone / target) * 100) : 0;
    rows.push({
      key: 'week',
      node: (
        <GoalRow
          ring={
            <ProgressRing
              value={weekMinutesDone}
              max={target}
              size={64}
              thickness={6}
              accentVar={met ? '--color-ok' : '--color-primary'}
            >
              {met ? (
                <Check className="size-5" style={{ color: 'var(--color-ok)' }} aria-hidden />
              ) : (
                <span className="font-mono text-[13.5px] font-semibold tabular-nums">{pct}%</span>
              )}
            </ProgressRing>
          }
          title="Weekly reading time"
          fact={`${minsLabel(weekMinutesDone)} / ${minsLabel(target)}`}
          status={
            met
              ? { tone: 'ok', text: 'Goal met this week' }
              : {
                  tone: 'muted',
                  text: `${minsLabel(target - weekMinutesDone)} left · resets Monday`,
                }
          }
        />
      ),
    });
  }

  if (g.streakDays != null) {
    const target = g.streakDays;
    rows.push({
      key: 'streak',
      node: (
        <GoalRow
          ring={
            <ProgressRing
              value={streakDays}
              max={target}
              size={64}
              thickness={6}
              accentVar="--color-warn"
            >
              <span className="font-display text-[18px] font-semibold leading-none tabular-nums">
                {streakDays}
              </span>
            </ProgressRing>
          }
          title="Reading streak"
          fact={`${streakDays} / ${target} days`}
          status={
            streakDays >= target
              ? { tone: 'ok', text: 'Goal met' }
              : {
                  tone: 'muted',
                  text: streakDays > 0 ? 'Read today to keep it' : 'Read today to start one',
                }
          }
        />
      ),
    });
  }

  return (
    <WidgetCard>
      <WidgetHead icon={Target} title="Reading goals" action={<EditGoalsButton />} />
      <div className="flex flex-1 flex-col justify-around">
        {rows.map((r, i) => (
          <div key={r.key} className={i ? 'border-t border-border' : ''}>
            {r.node}
          </div>
        ))}
        {g.streakDays == null && (
          <div className="mt-2 flex items-center gap-2 rounded-lg bg-elevated px-3 py-2 font-mono text-[12.5px] text-muted-foreground">
            <Flame className="size-3.5" style={{ color: 'var(--color-warn)' }} aria-hidden />
            Current streak {streakDays} {streakDays === 1 ? 'day' : 'days'}
          </div>
        )}
      </div>
    </WidgetCard>
  );
}
