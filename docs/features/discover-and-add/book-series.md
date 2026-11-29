# Book series (collections)

## What it is

A book series (shown in the UI as a collection) groups separate ebook or audiobook titles into a named saga such as "His Dark Materials". Each book stays its own library series (one title, one volume); the collection adds an ordered catalogue with owned and missing books, a shared cover and description. Collections exist only for ebooks and audiobooks. They are distinct from library groups, which are folders for any content type.

## User flow (web)

- **Collection page:** `/library/series/[id]` (`apps/web/src/app/(app)/library/series/[id]/page.tsx` -> `BookSeriesDetail.tsx`). Shows the cover (the collection's own, else the first member's), author (first member with one), "n of N books", description and the merged book list: owned books with per-user read state, resume percent and a reader link; missing catalogue entries as placeholder cards. Admins get five actions: Edit (name, description, cover URL; `PATCH /api/book-series/[id]`), Refresh (re-runs detection for every member), Match to provider (a two-step dialog: pick a candidate seeded from the members, with search, then preview what is overwritten and apply with `POST /api/book-series/[id]/match`), Manage titles (a link to the library filtered to the collection's content type) and Delete (a confirm dialog; the books stay in the library, `DELETE /api/book-series/[id]`; titles that were grouped automatically are also opted out of automatic detection, so the collection is not rebuilt, while manually placed titles simply become standalone).
- **From a title:** the series page of an ebook or audiobook shows a "Part of a collection" rail card (`view-model.ts:collectionSummary`), and its Settings tab has a Collection control (`tabs/SeriesMembershipControl.tsx`, admins) to pick a same-type collection with an optional position, create a new collection and assign the title to it, or remove the title. Picking another collection moves the title; the toast names the collection it left. Errors show the server's message. `GET /api/series/[id]` carries the title's `bookSeries` (`{ id, name, position, linkSource }` or `null`) for ebooks and audiobooks so clients need no extra lookup.
- **Convert to collection** (admins): the library's Select button puts the grid in selection mode (Space or Enter toggles a focused card, and selections hidden by a changed filter or search are dropped) with checkboxes on standalone ebook and audiobook titles only (collections, other content types and titles of a different type than the first pick are dimmed). The selection bar offers Convert to collection, which opens the same two-step dialog: ranked candidates from `POST /api/book-series/match-candidates` (top one preselected, search by name, or Create without matching with a name), then a preview and `POST /api/book-series/convert`. Delete, match and convert are also available through the API (`DELETE /api/book-series/[id]`, `POST /api/book-series/[id]/match`, `POST /api/book-series/match-candidates` then `POST /api/book-series/convert`) and the `manage_book_series` and `find_book_series_candidates` MCP tools (see [mcp-and-oauth.md](../platform/mcp-and-oauth.md)).
- **Global search** lists collections and links to `/library/series/[id]`.

## How it works

- **Automatic detection** (`server/jobs/kinds/book-series-detect.ts`): enqueued after adding (and importing) an ebook or audiobook, by Refresh metadata on such a title, and per member by `POST /api/book-series/[id]/refresh`. It calls `server/integrations/book-series/detect.ts:detectBookSeries`; when a confident series is found it finds an existing collection by `externalId`, else by normalized name within the same content type, or creates one (`source` = provider), then `addMember(..., linkSource: 'auto')` and replaces the catalogue entries. A title lives in at most one collection: when the title is already a manual member of a different collection, detection leaves it there and creates or changes nothing; an automatic membership in a different collection is moved (removed there, added to the detected one). Removing a title from its collection (the Settings control or `DELETE /api/book-series/[id]/members/[seriesId]`) or deleting the whole collection (for its automatic members) also sets a per-title opt-out, so later detection leaves the title out; assigning it to a collection by hand (or converting it) clears the opt-out. Detection places the title in one locked transaction (`placeMemberAuto`) that re-checks the opt-out and any manual placement, so a manual assign running at the same moment cannot leave it in two collections. Other content types are skipped. Detection failures are logged and the job completes.
- **Membership rules** (`server/db/book-series.ts`): the content type of title and collection must match. A manual assign (`POST /api/book-series/[id]/members`, `assignMemberMoving`) moves the title: in one transaction it removes the title from any other collection, then links it as `manual` with the given position, and reports the collections it left in `moved`. A re-assign to the same collection only updates the position. Detection uses `addMember`, an idempotent upsert that never downgrades a `manual` link to `auto` and never lets an `auto` call overwrite a manually set position.
- **Convert** (`convertToBookSeries`, called by `app/api/book-series/convert/route.ts`): atomically create-or-merge (by the candidate's `externalId`), link every title as `manual`, position titles against the candidate's entries, and move titles out of any other collection (reported in `moved`; an emptied collection is left in place). Idempotent.
- **Match** (`POST /api/book-series/[id]/match`): stamps a collection with a provider identity (name, source, externalId, cover, description, totalBooks), replaces its catalogue and back-fills member positions without touching manual positions. When another collection of the same content type already carries that provider identity it answers 409 with `existingBookSeriesId` and changes nothing; the web dialog offers an "Open that collection" action.
- **Merged book list** (`server/db/book-series-view.ts:mergeBooks`): catalogue entries matched to members by `externalRef` (ISBN/ASIN) or title + position become owned; unmatched members are appended as owned orphans; sorted by position, nulls last.
- **Routes** (`app/api/book-series/**`): `GET` list and detail are open to signed-in users; every write (create, patch, delete, members add/remove, refresh, match-candidates, convert, match) is admin only with the `{ message }` 401/403 envelope and an audit event.

## Data

- `book_series` (name, content type, source, `external_id`, cover, description, `total_books`).
- `book_series_members` (`book_series_id`, `series_id`, `position`, `link_source` manual/auto; unique per pair, cascade on series delete).
- `book_series_entries` (catalogue: position, title, `external_ref`, cover).

## Content-type differences

- eBooks: detection and candidates from Google Books and Open Library.
- Audiobooks: detection and candidates from iTunes (and Audible metadata where present).
- Manga, comics and light novels have no collections (their volumes already live in one series).

## Edge cases and invariants

- Never mix content types inside one collection.
- Manual links and positions win over automatic detection.
- Deleting a collection removes its links and catalogue, never the member titles.
- A title lives in one collection: manual assign, convert and detection move titles rather than duplicating them.

## Related

- [adding-series.md](./adding-series.md), [series-detail-and-monitoring.md](./series-detail-and-monitoring.md), [metadata-providers.md](./metadata-providers.md).
- [docs/api.md - Book series](../../api.md#book-series).
