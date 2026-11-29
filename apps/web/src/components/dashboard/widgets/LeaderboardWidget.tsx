'use client';

import { useState } from 'react';
import { Crown, Trophy } from 'lucide-react';
import { Avatar, colorFromSeed } from '@bookkeeprr/ui';
import { Segmented, fmtMins, PERIOD_NOTE } from '@/components/dashboard';
import { cn } from '@/lib/utils';
import { WidgetEmpty } from './WidgetEmpty';
import { WidgetCard, WidgetHead } from './parts';
import type { LeaderboardEntry, LeaderboardMetric } from '@/server/db/dashboard-agg';
import type { StatsPeriod } from '@/server/db/reading-stats-agg';

const METRIC_OPTIONS: { value: LeaderboardMetric; label: string }[] = [
  { value: 'time', label: 'Time' },
  { value: 'books', label: 'Books' },
  { value: 'streak', label: 'Streak' },
];

const RANK_VAR = ['--color-rank-gold', '--color-rank-silver', '--color-rank-bronze'];

function metricDisplay(metric: LeaderboardMetric, value: number): { v: string; u: string } {
  if (metric === 'time') return fmtMins(value);
  if (metric === 'books') return { v: String(value), u: value === 1 ? 'book' : 'books' };
  return { v: String(value), u: value === 1 ? 'day' : 'days' };
}

function metricNote(metric: LeaderboardMetric, period: StatsPeriod): string {
  const ranked = metric === 'time' ? 'time read' : metric === 'books' ? 'books finished' : 'streak';
  const note = metric === 'streak' ? 'current streak' : PERIOD_NOTE[period];
  return `Ranked by ${ranked} · ${note}`;
}

type Props = {
  /** Pre-fetched leaderboards for all three metrics - toggled client-side. */
  data: Record<LeaderboardMetric, LeaderboardEntry[]>;
  period: StatsPeriod;
  currentUserId: number;
  /** True when the household has more than one member. */
  multiMember: boolean;
};

/**
 * Household leaderboard. The metric toggle switches client-side over the three
 * pre-fetched rankings (no refetch). Each row: rank (gold/silver/bronze tint),
 * avatar (crown on #1), name + solid YOU tag + role, a relative bar and the
 * value. Rows link to each member's profile. A solo install shows an "Invite
 * members" prompt; a zero period dims the roster with "-" values.
 */
export function LeaderboardWidget({
  data,
  period,
  currentUserId,
  multiMember,
}: Props): React.JSX.Element {
  const [metric, setMetric] = useState<LeaderboardMetric>('time');
  const entries = data[metric];
  const any = entries.some((e) => e.value > 0);
  const top = Math.max(1, ...entries.map((e) => e.value));

  return (
    <WidgetCard>
      <WidgetHead
        icon={Trophy}
        iconColorVar="--color-rank-gold"
        title="Household leaderboard"
        action={
          multiMember ? (
            <Segmented
              options={METRIC_OPTIONS}
              value={metric}
              onChange={setMetric}
              size="sm"
              aria-label="Leaderboard metric"
            />
          ) : undefined
        }
      />
      {!multiMember ? (
        <WidgetEmpty
          icon={<Trophy />}
          title="Just you so far"
          body="Invite household members to compare reading time, books and streaks."
          secondary={{ label: 'Invite members', href: '/settings/users' }}
          minHeight={220}
        />
      ) : (
        <>
          <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
            {metricNote(metric, period)}
          </div>
          <ol className="flex flex-col gap-1">
            {entries.map((e, i) => {
              const d = metricDisplay(metric, e.value);
              const you = e.userId === currentUserId;
              const tint = any && i < 3 ? `var(${RANK_VAR[i]})` : undefined;
              return (
                <li key={e.userId}>
                  {/* Profiles are private: only your own row links to one. */}
                  <RowShell
                    href={you ? `/profile/${e.userId}` : undefined}
                    className={cn(
                      'grid grid-cols-[22px_34px_minmax(0,1fr)_minmax(64px,auto)] items-center gap-3 rounded-xl px-3 py-2.5 transition-colors sm:grid-cols-[22px_34px_minmax(0,1fr)_minmax(0,1.2fr)_minmax(64px,auto)]',
                      you ? 'bg-elevated-2 ring-1 ring-primary ring-inset' : undefined,
                      !any && 'opacity-60',
                    )}
                  >
                    <span
                      className="text-center font-mono text-[14px] font-semibold tabular-nums"
                      style={{ color: tint ?? 'var(--color-muted-foreground)' }}
                    >
                      {i + 1}
                    </span>
                    <span className="relative">
                      <Avatar
                        email={e.displayName}
                        name={e.displayName}
                        size={34}
                        avatarUrl={e.avatarUrl}
                        variant={colorFromSeed(e.displayName)}
                      />
                      {any && i === 0 && (
                        <Crown
                          className="absolute -top-2.5 left-1/2 size-3.5 -translate-x-1/2"
                          style={{ color: 'var(--color-rank-gold)' }}
                          aria-hidden
                        />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-medium text-foreground">
                          {e.displayName}
                        </span>
                        {you && (
                          <span className="rounded-full bg-primary px-1.5 py-[2px] font-mono text-[9.5px] font-semibold tracking-[0.1em] text-primary-foreground">
                            YOU
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                        {e.role === 'admin' ? 'Admin' : 'Member'}
                      </span>
                    </span>
                    <span
                      className="hidden h-1.5 overflow-hidden rounded-full bg-muted sm:block"
                      aria-hidden
                    >
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${(e.value / top) * 100}%`,
                          background: tint ?? 'var(--color-primary)',
                        }}
                      />
                    </span>
                    <span className="text-right whitespace-nowrap">
                      {any ? (
                        <>
                          <span
                            className="font-display text-[17px] font-semibold tracking-[-0.02em] tabular-nums"
                            style={tint ? { color: tint } : undefined}
                          >
                            {d.v}
                          </span>
                          {d.u && (
                            <span className="ml-0.5 font-mono text-[11px] text-muted-foreground">
                              {d.u}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="font-mono text-[16px] text-muted-foreground">-</span>
                      )}
                    </span>
                  </RowShell>
                </li>
              );
            })}
          </ol>
          {!any && (
            <div className="mt-3 text-center font-mono text-[12px] text-muted-foreground">
              No reading {PERIOD_NOTE[period]} yet. Be the first on the board.
            </div>
          )}
        </>
      )}
    </WidgetCard>
  );
}

/** A leaderboard row: a link for your own entry, a plain row for everyone else. */
function RowShell({
  href,
  className,
  children,
}: {
  href: string | undefined;
  className: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return href !== undefined ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <div className={className}>{children}</div>
  );
}
