'use client';

import { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import type { ContentType } from '@/server/content-type';
import type { CalendarEntry } from '@/server/db/calendar';
import { ComingUp } from './ComingUp';
import { MonthGrid } from './MonthGrid';
import { calendarQuery, monthKey, todayUtc, ymd } from './lib';
import { useViewerToday } from './useViewerToday';

type Props = {
  /** Releases in the visible 6-week grid. */
  entries: CalendarEntry[];
  monthIso: string;
  type?: ContentType;
  /**
   * Upcoming releases (type-filtered), read by the server from the day before
   * its UTC today so they cover the viewer's today in any timezone; trimmed
   * to the viewer's today here.
   */
  upcoming: CalendarEntry[];
  /** False when the server picked the month itself (no ?month= in the URL). */
  monthFromUrl: boolean;
};

/**
 * The month grid plus Coming up, anchored on the viewer's local date. The
 * server only knows UTC, so when it picked the month and the viewer's month
 * differs (the hours around a month boundary), this opens the viewer's month.
 */
export function CalendarView({
  entries,
  monthIso,
  type,
  upcoming,
  monthFromUrl,
}: Props): React.JSX.Element {
  const router = useRouter();
  const viewerToday = useViewerToday();
  const viewerMonth = viewerToday ? monthKey(viewerToday) : null;

  useEffect(() => {
    if (monthFromUrl || viewerMonth === null || viewerMonth === monthIso) return;
    const q = new URLSearchParams(calendarQuery({ month: viewerMonth, type }));
    router.replace(`/calendar?${q.toString()}`);
  }, [monthFromUrl, viewerMonth, monthIso, type, router]);

  const todayStr = ymd(viewerToday ?? todayUtc());
  const fromToday = useMemo(() => upcoming.filter((e) => e.date >= todayStr), [upcoming, todayStr]);

  return (
    <>
      <MonthGrid
        entries={entries}
        monthIso={monthIso}
        type={type}
        nextRelease={fromToday[0] ?? null}
      />
      <ComingUp entries={fromToday.slice(0, 4)} />
    </>
  );
}
