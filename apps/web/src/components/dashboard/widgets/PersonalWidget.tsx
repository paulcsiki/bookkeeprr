import Link from 'next/link';
import { Activity, BookOpen, Check, Clock, Flame } from 'lucide-react';
import type { ContentType } from '@bookkeeprr/types';
import { CONTENT_TYPE_LABEL, CONTENT_TYPE_VAR } from '@bookkeeprr/ui';
import { BarWeek, TrendLine, fmtMins, compactNum, PERIOD_NOTE } from '@/components/dashboard';
import { cn } from '@/lib/utils';
import type { DashboardData } from '../../../app/(app)/dashboard/data';
import type { StatsPeriod } from '@/server/db/reading-stats-agg';
import { BTN, StatStrip, WidgetCard, WidgetHead } from './parts';

const TREND_LABELS = ['12w', '', '', '', '8w', '', '', '', '4w', '', '', 'now'];
const UNITS_PER_MINUTE = 1 / 6.2;

const PREV_NOTE: Record<StatsPeriod, string> = {
  week: 'vs last week',
  month: 'vs last month',
  year: 'vs last year',
  all: '',
};

/** "4m" / "2h 30m" - a single-string minute label for chart hover tooltips. */
function minsLabel(min: number): string {
  const f = fmtMins(min);
  return f.u ? `${f.v}${f.u}` : f.v;
}

/** Percentage delta from prior → current, undefined when the prior period is empty. */
export function deltaPct(current: number, previous: number): number | undefined {
  if (previous <= 0) return current > 0 ? 100 : undefined;
  return Math.round(((current - previous) / previous) * 100);
}

type Props = {
  personal: DashboardData['personal'];
  period: StatsPeriod;
  /** The title to offer when the period is empty ("Resume X"). */
  resume?: { title: string; href: string } | null;
};

/**
 * Your reading: an aligned four-tile strip (time, units, finished, streak) with
 * solid period-over-period delta pills, plus a weekly bar chart (week range) or
 * a 12-week trend line (longer ranges). An empty period renders the real chart
 * at zero with a note (and a Resume button) laid over it.
 */
export function PersonalWidget({ personal, period, resume }: Props): React.JSX.Element {
  const { current, previous, distribution, trend, favType } = personal;
  const mins = fmtMins(current.minutes);
  const units = Math.round(current.units || current.minutes * UNITS_PER_MINUTE);
  const hasData = current.minutes > 0 || current.units > 0 || current.booksFinished > 0;
  const withDelta = hasData && period !== 'all';
  const note = PREV_NOTE[period];
  const d = (cur: number, prev: number): number | undefined =>
    withDelta ? deltaPct(cur, prev) : undefined;

  return (
    <WidgetCard>
      <WidgetHead
        icon={Activity}
        title="Your reading"
        sub={PERIOD_NOTE[period]}
        action={
          favType ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-2 py-1 font-mono text-[12px] text-muted-foreground">
              <span
                className="size-1.5 rounded-full"
                style={{ background: `var(${CONTENT_TYPE_VAR[favType as ContentType]})` }}
                aria-hidden
              />
              mostly {CONTENT_TYPE_LABEL[favType as ContentType].toLowerCase()}
            </span>
          ) : undefined
        }
      />
      <StatStrip
        muted={!hasData}
        tiles={[
          {
            icon: Clock,
            label: 'Time read',
            value: mins.v,
            unit: mins.u || undefined,
            delta: d(current.minutes, previous.minutes),
            deltaNote: note,
          },
          {
            icon: BookOpen,
            label: 'Units',
            value: compactNum(units),
            unit: 'ch / vol',
            delta: d(current.units, previous.units),
            deltaNote: note,
          },
          {
            icon: Check,
            label: 'Finished',
            value: current.booksFinished,
            unit: current.booksFinished === 1 ? 'book' : 'books',
            delta: d(current.booksFinished, previous.booksFinished),
            deltaNote: note,
          },
          {
            icon: Flame,
            label: 'Streak',
            value: current.streakDays,
            unit: current.streakDays === 1 ? 'day' : 'days',
            accentVar: current.streakDays > 0 ? '--color-warn' : undefined,
          },
        ]}
      />
      {/* The chart absorbs the card's slack so a tall row cell has no dead space. */}
      <div className="relative mt-5 flex min-h-[150px] flex-1 flex-col">
        {period === 'week' ? (
          <BarWeek values={distribution} valueLabels={distribution.map(minsLabel)} fill />
        ) : (
          <TrendLine
            points={trend}
            labels={TREND_LABELS}
            valueLabels={trend.map(minsLabel)}
            height={150}
          />
        )}
        {!hasData && (
          <div className="absolute inset-0 grid place-items-center pb-6">
            <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-card px-5 py-4 text-center shadow-xl shadow-black/20">
              <div className="text-[14.5px] font-medium text-foreground">
                No reading logged {PERIOD_NOTE[period]}
              </div>
              <div className="max-w-[260px] text-[13px] text-muted-foreground">
                Sessions from the web reader and the mobile app land here.
              </div>
              {resume && (
                <Link
                  href={resume.href}
                  className={cn(BTN.base, BTN.sm, BTN.primary, 'max-w-[260px]')}
                >
                  <BookOpen className="size-[15px]" aria-hidden />
                  <span className="truncate">Resume {resume.title}</span>
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </WidgetCard>
  );
}
