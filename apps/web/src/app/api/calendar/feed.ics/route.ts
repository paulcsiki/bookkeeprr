import { NextResponse } from 'next/server';
import { buildCalendarIcs } from '@/server/calendar/ics';
import { listCalendarEntries } from '@/server/db/calendar';
import { resolveCalendarFeedToken } from '@/server/db/calendar-feed';
import { getUser } from '@/server/db/users';
import { CalendarFeedIcsQuery } from '@/server/openapi/schemas/calendar';

export const dynamic = 'force-dynamic';

const DAY_MS = 86_400_000;
/** Feed window: recent releases stay visible, a year ahead is announced. */
const PAST_DAYS = 90;
const FUTURE_DAYS = 365;

/**
 * iCalendar feed of the release calendar. Exempt from the proxy's auth gate:
 * calendar apps can't send credentials, so the per-user feed token in the
 * query authenticates the request. Unknown tokens and disabled users get 404.
 */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const parsed = CalendarFeedIcsQuery.safeParse({
    token: url.searchParams.get('token') ?? undefined,
  });
  if (!parsed.success) return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const userId = await resolveCalendarFeedToken(parsed.data.token);
  const user = userId === null ? null : await getUser(userId);
  if (user === null || user.disabled) {
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  }

  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const entries = await listCalendarEntries(
    new Date(today - PAST_DAYS * DAY_MS),
    new Date(today + FUTURE_DAYS * DAY_MS),
    { units: 'all' },
  );
  return new Response(buildCalendarIcs(entries, now), {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="bookkeeprr.ics"',
      'cache-control': 'private, max-age=300',
    },
  });
}
