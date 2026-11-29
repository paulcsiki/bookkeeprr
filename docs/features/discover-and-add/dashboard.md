# Dashboard

## What it is

The dashboard (`/dashboard`) is the per-user home page: continue reading, personal reading stats, goals, a household leaderboard and activity feed, upcoming releases, server totals and recently added titles. Each user chooses which widgets show and in what order.

## User flow (web)

- **Page:** `apps/web/src/app/(app)/dashboard/page.tsx` (server-rendered). Greeting with the user's first name and today's date, a range control (`RangeControl`: week, month, year, all; `?range=`, default week), the Suwayomi pending-links banner for admins when Suwayomi is configured, then the widget grid.
- **Widgets** (`components/dashboard/page-layout.ts:WIDGET_META`, rendered from `components/dashboard/widgets/`): Continue reading, Your reading stats, Reading goals, Household leaderboard (time, books, streak), By format, Household activity, Upcoming releases, Server totals, Recently added.
- **Customize:** `CustomizeDrawer` toggles and reorders widgets (`PUT /api/dashboard/prefs`). With every widget hidden the page shows an empty state with a Customize button.
- **Goals:** `GoalDialog` sets yearly book and weekly minute goals (`/api/reader/goals`, reader area).

## How it works

- **Data** (`app/(app)/dashboard/data.ts:loadDashboardData`): assembles everything in one parallel batch for the user, period and UTC "today": continue items (in-progress titles, 8), period stats with the previous period for deltas, daily distribution, a 12-week trend, format mix by content type, goals with year-to-date books and this week's minutes, the activity feed (7), calendar entries for the next 60 days (first 6 shown), recently added series (10), member count, leaderboards and server totals.
- **Auth:** the page reads the session cookie and redirects to `/login?next=/dashboard` when there is no valid, enabled user.
- **API:** `GET /api/dashboard?range=` returns the same payload as JSON for the mobile Home screen, with feed actors resolved to `actorId`, public member name and avatar URL, and dates as ISO strings. `GET`/`PUT /api/dashboard/prefs` read and write the caller's widget order and enabled map; `validatePrefs` rejects unknown or duplicate widget ids (400). All three require a signed-in user (401 otherwise).
- **Prefs merge** (`components/dashboard/widget-registry.ts:mergePrefs`): stored prefs are merged over the defaults; unknown ids are dropped and widgets added in a later release are appended, enabled.

## Data

- Reads `reading_progress`, reading stats tables, goals, `activity_events`, `series`, `volumes` (calendar), `users`.
- Writes `dashboard_prefs` (per user).

## Content-type differences

- Continue-reading labels and reader links depend on type (`continuePositionLabel`; audiobooks open the volume player, others the file reader).
- Upcoming releases show "Vol. n" except audiobooks, which show the title.
- The format donut breaks time down per content type.

## Edge cases and invariants

- Every widget's data is per user except leaderboard, feed and server totals, which are household-wide by design.
- Prefs validation must reject unknown ids but stored prefs must keep loading after widgets are added or removed.
- The API payload is consumed by the mobile app; keep changes additive.

## Related

- [calendar.md](./calendar.md), [global-search.md](./global-search.md).
