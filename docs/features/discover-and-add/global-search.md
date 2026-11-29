# Global search palette

## What it is

A command palette, opened from the app shell, that jumps to anything already in the library (series, collections, library groups), resumes reading, opens pages and settings, and runs a few actions. Searching for something new hands off to Discover.

## User flow (web)

- **Component:** `apps/web/src/components/search/CommandPalette.tsx`, view model in `palette-model.ts`.
- Before typing: recent queries (browser storage), "Jump to" shortcuts (Library, Calendar, Discover, Activity), continue-reading entries.
- While typing (debounced): sections for library series (open the series, or Continue / Resume when the user has progress), collections (`/library/series/[id]`), groups (`/library?group=[id]`), pages, settings pages, actions, and a "Search Discover for ..." row (`/discover?q=`). Filter chips narrow the sections; arrow keys and Enter choose.
- **Actions:** Add a series (opens Discover), Scan library folders (admin), Rename all (admin).
- Admin-only settings pages and actions are hidden for members (role from `GET /api/auth/me`).

## How it works

- `GET /api/library/search?q=&limit=` (`server/db/library-search.ts:searchLibrary`) searches series by titles, alternate titles and author, collections by name and member authors, and groups by name, with bounded queries. Any credential works; per-user resume data is omitted for the system API key.
- Continue entries come from `GET /api/reader/progress` (same key as the reader's continue-reading hook).
- Results only render when they belong to the current query, so stale results never flash.

## Data

- Reads `series`, `book_series`, `library_groups`, `reading_progress`. Recent queries live in browser storage only.

## Content-type differences

- Resume rows say "Resume" for audiobooks and "Continue" for other types; reader links use the readable key (file reader or audiobook volume player).

## Edge cases and invariants

- The palette only finds what is in the library; external lookups go through Discover.
- Hiding admin entries is cosmetic; the target pages and routes enforce the role themselves.

## Related

- [discover.md](./discover.md), [docs/api.md - GET /api/library/search](../../api.md#get-apilibrarysearch).
