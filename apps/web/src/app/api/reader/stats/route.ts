import { type NextRequest, NextResponse } from 'next/server';
import { requireUserId } from '@/server/auth/require-user';
import { countFinishedSince } from '@/server/db/reading-progress';
import { getCurrentStreak, getDailyStats } from '@/server/db/reading-stats';
import { lastNDays, shiftDay, utcDayString } from '@/server/db/reading-stats-util';

export const dynamic = 'force-dynamic';

const WEEK_DAYS = 7;

export type ReaderStatsDay = { day: string; secondsRead: number; unitsRead: number };
export type ReaderStatsResponse = {
  days: ReaderStatsDay[];
  totalSeconds: number;
  totalUnits: number;
  streak: number;
  pacePerHour: number | null;
  finishedThisWeek: number;
};

export async function GET(req: NextRequest): Promise<NextResponse> {
  const userId = await requireUserId(req);
  if (userId === null) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const today = utcDayString(new Date());
  const rows = await getDailyStats(userId, shiftDay(today, -(WEEK_DAYS - 1)));

  const byDay = new Map(rows.map((r) => [r.day, r]));
  const days: ReaderStatsDay[] = lastNDays(today, WEEK_DAYS).map((day) => {
    const r = byDay.get(day);
    return { day, secondsRead: r?.secondsRead ?? 0, unitsRead: r?.unitsRead ?? 0 };
  });

  const totalSeconds = days.reduce((sum, d) => sum + d.secondsRead, 0);
  const totalUnits = days.reduce((sum, d) => sum + d.unitsRead, 0);
  const streak = await getCurrentStreak(userId, today);
  const pacePerHour = totalSeconds > 0 ? (totalUnits / totalSeconds) * 3600 : null;

  // Same 7-day window as the chart: from 00:00 UTC of its first day.
  const weekStart = new Date(`${days[0]!.day}T00:00:00.000Z`);
  const finishedThisWeek = await countFinishedSince(userId, weekStart);

  const payload: ReaderStatsResponse = {
    days,
    totalSeconds,
    totalUnits,
    streak,
    pacePerHour,
    finishedThisWeek,
  };
  return NextResponse.json(payload, { status: 200 });
}
