'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Cover } from '@/components/Cover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ContentType } from '@/server/content-type';
import type { CalendarEntry } from '@/server/db/calendar';
import { EmptyMonthBanner } from './EmptyMonthBanner';
import { useViewerToday } from './useViewerToday';
import { FilterChips } from './FilterChips';
import {
  type DayBucket,
  DOW,
  TYPE_LABEL,
  TYPE_ORDER,
  TYPE_VAR,
  type TypeFilter,
  calendarQuery,
  addMonthsUtc,
  bucketByDay,
  formatMonthHeading,
  monthGridDays,
  monthKey,
  parseMonthKey,
  startOfMonthUtc,
  todayUtc,
  unitLabelBesideTitle,
  isMutedEntry,
  unmonitoredClass,
  unmonitoredTitle,
  ymd,
} from './lib';

type Props = {
  entries: CalendarEntry[];
  monthIso: string;
  type?: ContentType;
  nextRelease: CalendarEntry | null;
};

export function MonthGrid({
  entries: allEntries,
  monthIso,
  type,
  nextRelease,
}: Props): React.JSX.Element {
  const monthStart = parseMonthKey(monthIso);
  // The viewer's local date. Until it is known (server render, first paint)
  // no cell is marked today, and the Today link and day counts fall back to
  // the UTC date so the first client render matches the server's.
  const viewerToday = useViewerToday();
  const today = viewerToday ?? todayUtc();
  const todayStr = viewerToday ? ymd(viewerToday) : null;
  const days = useMemo(() => monthGridDays(monthStart), [monthStart]);
  const entries = useMemo(
    () => (type ? allEntries.filter((e) => e.contentType === type) : allEntries),
    [allEntries, type],
  );
  const buckets = useMemo(() => bucketByDay(entries), [entries]);
  const typeCounts = useMemo(() => {
    const m: Partial<Record<ContentType, number>> = {};
    for (const e of allEntries) {
      if (!e.date.startsWith(monthIso)) continue;
      m[e.contentType] = (m[e.contentType] ?? 0) + 1;
    }
    return m;
  }, [allEntries, monthIso]);
  const [hover, setHover] = useState<string | null>(null);

  const prevMonth = monthKey(addMonthsUtc(monthStart, -1));
  const nextMonth = monthKey(addMonthsUtc(monthStart, 1));
  const todayMonth = monthKey(startOfMonthUtc(today));
  const totalThisMonth = entries.filter((e) => e.date.startsWith(monthIso)).length;
  const allThisMonth = allEntries.filter((e) => e.date.startsWith(monthIso)).length;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border bg-elevated px-6 py-4">
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          {formatMonthHeading(monthStart)}
        </h2>
        <div className="flex items-center gap-2">
          <Button asChild variant="secondary" size="sm" aria-label="Previous month">
            <Link
              href={{ pathname: '/calendar', query: calendarQuery({ month: prevMonth, type }) }}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link
              href={{ pathname: '/calendar', query: calendarQuery({ month: todayMonth, type }) }}
            >
              Today
            </Link>
          </Button>
          <Button asChild variant="secondary" size="sm" aria-label="Next month">
            <Link
              href={{ pathname: '/calendar', query: calendarQuery({ month: nextMonth, type }) }}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <span className="ml-3 font-mono text-[11px] tracking-[0.06em] text-muted-foreground">
            {totalThisMonth} release{totalThisMonth === 1 ? '' : 's'} this month
          </span>
        </div>
      </div>

      <div className="border-b border-border px-6 py-3">
        <FilterChips
          counts={typeCounts}
          total={allThisMonth}
          selected={type ?? 'all'}
          hrefFor={(f: TypeFilter) => {
            const q = new URLSearchParams({ month: monthIso });
            if (f !== 'all') q.set('type', f);
            return `/calendar?${q.toString()}`;
          }}
        />
      </div>

      {totalThisMonth === 0 && (
        <div className="border-b border-border p-4">
          <EmptyMonthBanner
            monthStart={monthStart}
            nextRelease={nextRelease}
            type={type}
            today={today}
          />
        </div>
      )}

      {/* DOW bar */}
      <div className="grid grid-cols-7 border-b border-border bg-elevated py-2.5 text-center font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
        {DOW.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>

      {/* Grid */}
      <div className="grid grid-cols-7" style={{ gridAutoRows: 'minmax(112px, auto)' }}>
        {days.map((d, idx) => {
          const dayStr = ymd(d);
          const inMonth = d.getUTCMonth() === monthStart.getUTCMonth();
          const bucket = buckets.get(dayStr);
          const isToday = dayStr === todayStr;
          const isHover = hover === dayStr;
          const hasReleases = !!bucket && bucket.entries.length > 0;
          const isRightCol = (idx + 1) % 7 === 0;
          // Mute only the cell's own content, never the cell itself: opacity on
          // the cell would fade the hover popover and trap it in the cell's
          // stacking context, letting later cells paint over it.
          const muted = !inMonth && 'opacity-40';

          const cell = (
            <>
              {isToday && (
                <span
                  className={cn('pointer-events-none absolute inset-0', muted)}
                  style={{
                    backgroundColor: 'color-mix(in oklab, var(--color-primary) 16%, transparent)',
                  }}
                />
              )}
              <span
                className={cn(
                  'relative font-mono text-[11.5px] tracking-[0.02em]',
                  muted,
                  isToday ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {d.getUTCDate()}
                {isToday && ' · today'}
              </span>

              {hasReleases && (
                <div className={cn('relative flex flex-wrap gap-1 sm:hidden', muted)}>
                  {bucket!.entries.slice(0, 6).map((e) => (
                    <span
                      key={e.key}
                      data-testid="release-dot"
                      className={cn('h-1.5 w-1.5 rounded-full', unmonitoredClass(e))}
                      style={{ backgroundColor: `var(${TYPE_VAR[e.contentType]})` }}
                    />
                  ))}
                </div>
              )}

              {hasReleases && (
                <div
                  className={cn(
                    'relative hidden min-h-0 flex-1 flex-col gap-1 overflow-hidden sm:flex',
                    muted,
                  )}
                >
                  {bucket!.entries.slice(0, 2).map((e) => (
                    <div
                      key={e.key}
                      title={unmonitoredTitle(e)}
                      data-unmonitored={isMutedEntry(e) ? '' : undefined}
                      className={cn(
                        'flex items-center gap-1.5 overflow-hidden rounded border border-border bg-elevated-2 px-1.5 py-[3px] text-[11px] text-foreground/85',
                        unmonitoredClass(e),
                      )}
                    >
                      <span
                        className="h-1 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: `var(${TYPE_VAR[e.contentType]})` }}
                      />
                      <span className="truncate">{chipText(e)}</span>
                    </div>
                  ))}
                  {bucket!.entries.length > 2 && (
                    <span className="mt-0.5 font-mono text-[10px] tracking-[0.06em] text-primary">
                      + {bucket!.entries.length - 2} more →
                    </span>
                  )}
                </div>
              )}

              {/* Hover popover */}
              {isHover && hasReleases && (
                <DayHoverPopover
                  bucket={bucket!}
                  type={type}
                  anchorRight={isRightCol || (idx + 1) % 7 >= 5}
                />
              )}
            </>
          );

          const className = cn(
            'group relative flex min-h-0 flex-col gap-1.5 p-2.5',
            !isRightCol && 'border-r border-border',
            'border-b border-border',
            hasReleases && 'cursor-pointer hover:bg-hover',
          );

          if (hasReleases) {
            return (
              <Link
                key={dayStr}
                href={dayHref(dayStr, type)}
                className={className}
                onMouseEnter={() => setHover(dayStr)}
                onMouseLeave={() => setHover((h) => (h === dayStr ? null : h))}
                aria-label={`${bucket!.entries.length} release${bucket!.entries.length === 1 ? '' : 's'} on ${dayStr}`}
              >
                {cell}
              </Link>
            );
          }

          return (
            <div key={dayStr} className={className}>
              {cell}
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border bg-elevated px-6 py-3 font-mono text-[10.5px] uppercase tracking-[0.10em] text-muted-foreground">
        <span>Content types</span>
        {TYPE_ORDER.map((t) => (
          <span key={t} className="inline-flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: `var(${TYPE_VAR[t]})` }}
            />
            {TYPE_LABEL[t]}
          </span>
        ))}
      </div>
    </div>
  );
}

function chipText(e: CalendarEntry): string {
  const unit = unitLabelBesideTitle(e);
  return unit ? `${e.seriesTitle} · ${unit}` : e.seriesTitle;
}

function dayHref(day: string, type?: ContentType): `/calendar/${string}` {
  return type ? `/calendar/${day}?type=${type}` : `/calendar/${day}`;
}

function DayHoverPopover({
  bucket,
  type,
  anchorRight,
}: {
  bucket: DayBucket;
  type?: ContentType;
  anchorRight: boolean;
}): React.JSX.Element {
  const preview = bucket.entries.slice(0, 5);
  const extra = bucket.entries.length - preview.length;
  return (
    // Outer wrapper carries a transparent top padding that bridges the gap
    // between the cell and the popover so onMouseLeave on the parent Link
    // doesn't fire when the cursor traverses it.
    <div
      data-testid="day-hover-popover"
      className={cn('absolute top-full z-30 w-72 pt-2', anchorRight ? 'right-0' : 'left-0')}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="rounded-lg border border-border bg-popover p-3 shadow-2xl shadow-black/40">
        <div className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.10em] text-muted-foreground">
          {bucket.entries.length} release{bucket.entries.length === 1 ? '' : 's'}
        </div>
        <div className="space-y-2">
          {preview.map((e) => (
            <div
              key={e.key}
              title={unmonitoredTitle(e)}
              className={cn('flex gap-2.5', unmonitoredClass(e))}
            >
              <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded border border-border bg-muted">
                <Cover
                  className="absolute inset-0"
                  src={e.coverUrl}
                  contentType={e.contentType}
                  title={e.seriesTitle}
                  alt=""
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-[12.5px] font-medium leading-snug">
                  {e.seriesTitle}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                  <span
                    className="h-1 w-1 rounded-full"
                    style={{ backgroundColor: `var(${TYPE_VAR[e.contentType]})` }}
                  />
                  {unitLabelBesideTitle(e) && <span>{unitLabelBesideTitle(e)}</span>}
                  {e.author && (
                    <span className="truncate">
                      {unitLabelBesideTitle(e) ? `· ${e.author}` : e.author}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
        <Link
          href={dayHref(bucket.date, type)}
          className="mt-3 block border-t border-border pt-2.5 text-center font-mono text-[11px] uppercase tracking-[0.08em] text-primary hover:underline"
        >
          View all {extra > 0 ? `${bucket.entries.length} ` : ''}releases →
        </Link>
      </div>
    </div>
  );
}
