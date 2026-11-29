# Release calendar

## What it is

The calendar shows upcoming and recent release dates of units in the library, by month and by day, with each entry's on-disk or download state. A per-user iCalendar feed lets calendar apps subscribe to the same data.

## User flow (web)

- **Month view:** `/calendar?month=YYYY-MM&type=<contentType>` (`apps/web/src/app/(app)/calendar/page.tsx`). A 6-week grid (`MonthGrid`), type filter chips with counts (`FilterChips`), a "Coming up" strip and, for an empty month, `EmptyMonthBanner` ("Next release: ... - Jump to <month>", or "Nothing is scheduled yet." plus a line on where the filtered content type gets its dates, with a link to Discover; `lib.ts:emptyCalendarHint`). Without `?month=` the server picks the UTC month and `CalendarView` switches to the viewer's local month if it differs (`useViewerToday`).
- **Day view:** `/calendar/[date]` (`calendar/[date]/page.tsx`): the entries of one day with previous/next release-day navigation (searching +-60 days).
- **Subscribe:** `SubscribeDialog` shows the feed link (`webcal://` and `https://`) and lets the user replace it.
- The dashboard's "Upcoming releases" widget reads the same entries (next 60 days, first 6).

## How it works

- **Entries** (`apps/web/src/server/db/calendar.ts:listCalendarEntries`): one `kind: 'volume'` entry per `volumes` row with a `release_date` inside `[from, to)`, joined to its series (title fallback english -> romaji -> native -> `Series #id`, series cover, author, publisher, monitoring). `volumeStates` adds `onDisk` (a library file is linked to the volume) and the highest-ranked active download covering the volume (a volume or batch release whose range includes the number; a batch with no range covers the whole series; chapter releases are ignored), with progress from the client or bytes over size. Dates are UTC `YYYY-MM-DD`. With `units: 'all'` (used by the web calendar pages and the iCal feed) it also returns `kind: 'chapter'` entries: dated `chapters` rows of series tracked by chapter (comics, chapter-granularity series) or with no dated volume at all (for example NovelUpdates-only novels), so a volume-tracked manga does not list every chapter on top of its volumes. Chapter entries carry `chapterId` / `chapterNumber`, `volumeNumber: null`, `onDisk` from a library file linked to the chapter, and an active chapter (or rangeless batch) download. Every entry has a unique `key` (`v<id>` / `c<id>`). Entries of every monitoring mode are included; unmonitored series are drawn muted ("Not monitored" on hover). Each entry also carries `futureFloor` (the series' Future only start when monitoring is Future only) and `preFloor` (true when the unit is at or below that start, or none is set, so nothing grabs it automatically; false above it or under another monitoring mode; null when the unit is not of the series' tracked granularity). The web calendar draws pre-floor entries muted ("Before the Future only start" on hover) and the day view says "Not a target (before the Future only start)".
- **Which units have dates:** manga / light novel volume dates come from `mangadex_volume_hydrate` (earliest chapter publish date per volume, with fallbacks); chapter dates from MangaDex (`mangadex_chapter_sync`) and the NovelUpdates feed (`novel_updates_chapter_sync`); comic issues get their ComicVine on-sale (store) date, else the cover date (`comicvine_hydrate`); a single ebook's volume 1 gets a full publication date from Google Books (`gb:` ids) or the Open Library edition by ISBN (`ebook_hydrate`); an audiobook's volume 1 gets the Apple Books release date (`audiobook_hydrate`, which creates the volume row when missing). Year-only dates are not used.
- **API:** `GET /api/calendar?from=&to=&units=` (any signed-in user; `to` exclusive and after `from`, both `YYYY-MM-DD`; 400 otherwise). `units` defaults to `volumes` (volume entries only, the shape older clients expect); `units=all` adds chapter entries.
- **Feed link:** `GET /api/calendar/feed` returns `{ token, url, webcalUrl }`, creating the per-user token on first use; `POST` rotates it so the old link stops working. Both refuse personal API keys and AI agents (the token is a long-lived credential) and need a real user session or mobile token. The origin comes from the configured public URL (`server/oauth/public-url.ts:resolvePublicOrigin`).
- **Feed:** `GET /api/calendar/feed.ics?token=` is exempt from the auth proxy because calendar apps cannot send credentials; the token authenticates. Unknown tokens and disabled users get 404. The feed covers 90 days back to 365 days ahead, volume and chapter entries, built by `server/calendar/ics.ts:buildCalendarIcs` (UIDs `volume-<id>` / `chapter-<id>`), `cache-control: private, max-age=300`.

## Data

- Reads `volumes`, `chapters`, `series`, `library_files`, `downloads`, `releases`.
- Per-user feed token table (`server/db/calendar-feed.ts`: get-or-create, rotate, resolve).

## Content-type differences

- Entry labels use the per-type unit label (Vol. n, #n, Book n, Part n; audiobooks show the title); chapter entries read "#n" for comic issues and "Ch. n" otherwise (`server/calendar/labels.ts:calendarUnitLabel`). Type chips appear only for content types that have entries.
- Comics appear by issue (chapter rows); manga and light novels by dated volume, or by chapter when tracked by chapter or when no volume is dated; ebooks and audiobooks by their single volume's publication date.

## Edge cases and invariants

- The feed must stay credential-free for calendar apps but must never be readable without the token; rotating the token must invalidate the old URL.
- Server dates are UTC; the browser re-anchors "today" to the viewer's local date.

## Related

- [dashboard.md](./dashboard.md), [metadata-providers.md](./metadata-providers.md).
- [docs/api.md - Calendar](../../api.md#calendar).
