# Reading stats and profile

## What it is

While a reader is open it reports active reading time. That feeds per-user daily stats, streaks, pace, reading goals and the read-only profile page with lifetime stats, format mix, trend, heatmap, activity and finished shelf.

## User flow (web)

- In the reader, a stats panel (`ReadingStatsPanel`) shows the last 7 days, streak and pace.
- `/profile` redirects to `/profile/{yourId}`. Profiles are private: any other id redirects to your own. The breadcrumb names you (your display name, or your email when you have none) instead of the numeric id. The page shows a header, currently reading, activity timeline, format mix, weekly trend (12 weeks), a contribution heatmap (371 days) and a finished shelf.

## How it works

- Heartbeat: the reader hook `apps/web/src/components/reader/hooks/useReadingHeartbeat.ts` accumulates active time (paged readers pause while the tab is hidden) and posts to `POST /api/reader/stats/heartbeat {seconds, units?, readableKey?}` on an interval and on unmount (keepalive). The server caps each call at 120 seconds, resolves the content type from the readable key (never trusting the client; unknown keys count as `other`) and adds to the current UTC day (`apps/web/src/server/db/reading-stats.ts:addReadingTime`). Units are pages/chapters for paged content and listened minutes for audio.
- `GET /api/reader/stats`: last 7 days, totals, streak (consecutive days with reading ending today or yesterday, counted back through the whole history with no cap; the profile and dashboard use the same `getCurrentStreak`), pages per hour, volumes finished this week.
- `GET /api/reader/stats/pace`: averages over active days in the last 14 days; null when fewer than 3 active days.
- `GET|PUT /api/reader/goals`: `yearlyBooks`, `weeklyMinutes`, `streakDays` (non-negative integers; null clears; omitted keys unchanged). GET also returns `yearBooksDone` for the current UTC year.
- Profile data: `apps/web/src/app/(app)/profile/[userId]/data.ts:loadProfileData` (returns null unless the viewer is the profile owner). `GET /api/profile/{userId}` serves the same payload as JSON for the mobile app (404 for anyone else's id; the `members` list is always empty).

## Data

- Daily stats rows per user, UTC day and content type (seconds, units) and per-user goals, both behind `apps/web/src/server/db/reading-stats.ts`; plus `reading_progress` and `activity_events`.

## Content-type differences

Units mean pages/chapters for comics and text and minutes for audio; the format mix splits minutes by content type.

## Edge cases and invariants

- All stats routes are scoped to the calling human user; the system API key gets 401.
- Days are UTC days.

## Related

- [Reader](reader.md)
