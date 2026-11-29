# Searching and grabbing

## What it is

Releases reach the `releases` table from four searches and leave it through one grabber. Three searches run in the background (the per-indexer poll, the per-series search on add, and the periodic missing search) and each one hands the series to auto-grab when it stored matches. The fourth is interactive search from a series page. A grab sends one release to the download client and creates the download row that the watcher and importer follow from there.

## User flow (web)

- **Series page, Releases** (`/library/series/[id]`): the release dialog (`components/series/SearchReleasesDialog.tsx`) opens on the stored releases (`GET /api/series/[id]/releases`, top 200 by score) with ownership (`in-library`, `downloading`, `none`) a "Rejected" flag on releases that were permanently rejected (they offer Force grab), and a Suwayomi "stale" flag. Opening it never queries indexers; "Search indexers now" runs `POST /api/search/interactive` (optionally with a query override) and merges live results in; "Hide non-matching" filters to matches. Each row has Grab (stored release) or Grab / Force grab (live result, including non-matching ones).
- **Manual grab** (admin): paste a magnet or upload a `.torrent` (max 2 MiB) for the series (`POST /api/series/[id]/manual-grab`).
- Empty states: "No stored releases yet" (nothing stored, no live search run), "No indexer is set up for <content type>" with a link to Settings - Indexers (no enabled indexer covers the series' content type, so nothing was searched), "No releases found" (live search returned nothing), "No indexer answered" (every indexer failed).
- When some indexers failed, an error strip above the list names each failing indexer with its first error.
- A grab conflict (stored or live result) shows "Already downloading or downloaded"; a Suwayomi release from a stale link shows its own message; Suwayomi not set up, or no torrent client set up, offers an "Open settings" action.

## How it works

### Background searches

| Job                                                                    | Trigger                                                                                   | Series                                                                                                           | Indexers                | Query                                                                                                                                                        |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `indexer_poll` (`server/jobs/kinds/indexer-poll.ts`)                   | `indexer_poll_fanout` every minute, when the indexer's poll interval elapsed              | monitoring `all`, `future`, `missing`                                                                            | the one indexer         | `pollQuery`: one known title + extra terms per cycle, rotating through the English, romaji and native titles (in-process round robin per indexer and series) |
| `series_release_search` (`server/jobs/kinds/series-release-search.ts`) | on add, on retry of a failed download, after a health-scan rejection, after ebook hydrate | one series (skipped when `none`)                                                                                 | every automated indexer | `buildQueries` per indexer: every distinct title (at most three), results merged by guid                                                                     |
| `missing_search` (`server/jobs/kinds/missing-search.ts`)               | every 6 hours                                                                             | monitoring `all`, `missing`, with at least one unowned unit (volume series use the same wanted set as auto-grab) | every automated indexer | `buildQueries` per indexer, like `series_release_search`                                                                                                     |

All three parse with `parseReleaseTitle` + `refineForSeries`, match with `matchRelease`, upsert matches with `server/db/releases.ts:upsertReleaseByGuid`, and call `server/auto-grab/run.ts:runAutoGrabForSeries` for a series that got at least one upsert. Per-series and per-indexer errors are collected and logged; one failure never stops the run. The poll stamps the indexer's `lastRssAt` when it starts, so a long poll never looks due again to the next fanout; the per-series search stamps it after an indexer answered at least one of its queries. Only one poll per indexer, one missing search and one release search per series run at a time in the process: a run that starts while another is still going (for example a retry after the job timeout) returns `skipped: "already-running"` without querying anything.

`buildQuery` substitutes `{title}` (English, else romaji, else native) and `{extra}` (the series' extra search terms) into the indexer's query template. A series with no quality profile or an empty query is skipped with an error entry.

### Interactive search - `app/api/search/interactive/route.ts`

- Searches every **enabled** indexer except `manual` and `suwayomi`, including the interactive-only private-tracker kind, restricted to indexers that serve the series' content type with a category.
- Runs one query per distinct known title (`buildQueries`: English, romaji, native) and merges results by GUID; a query override replaces them with one query.
- Every result is parsed, matched and returned with its `matchResult` and `ownership`. Matching results are upserted (and get a `releaseId`). Every result, matching or not, is remembered for the caller and series for 6 hours (`server/search/offered-results.ts`, in process memory, max 20,000 entries) so it can be grabbed exactly as shown.
- Response order: matches by score, then non-matches by seeders. Per-query failures are listed in `errors`; the response is 502 only when every indexer that was searched (those covering the series' content type) failed all of its queries and nothing came back. One indexer failing while another answers, even with no results, is a 200.

### Grab entry points

| Route                                              | Who                                                       | What                                                                                                                                                                                                                                                 |
| -------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/releases/[id]/grab`                     | any signed-in user                                        | grab a stored release as stored                                                                                                                                                                                                                      |
| `POST /api/search/interactive/grab`                | members: offered or stored results only; admins: anything | file the release under the series (from the remembered offer, never from the body, for members), then grab. A release already filed under another series can only be moved by an admin, and a release with an in-flight download is never rewritten. |
| `POST /api/series/[id]/manual-grab`                | admin                                                     | magnet or `.torrent`; creates a release under the Manual indexer (guid `manual:<infohash>`, target `batch` with no range, so auto-grab ignores it)                                                                                                   |
| `POST /api/settings/matcher/replays/[runId]/adopt` | admin                                                     | grab releases a replay flipped to "would grab"                                                                                                                                                                                                       |
| auto-grab                                          | system                                                    | see [auto-grab.md](auto-grab.md)                                                                                                                                                                                                                     |

Every successful user grab writes a `release.grab` audit event.

### The grabber - `server/grabber/index.ts:grabRelease`

1. Load the release, its series and indexer. Missing release -> `not-found`; no series -> `orphaned`.
2. Suwayomi releases go to `server/grabber/suwayomi.ts:grabSuwayomiRelease` (checks the confirmed link, enqueues the chapter in Suwayomi unless it is already downloaded or queued there, ref `suwayomi:<mangaId>:<chapterId>`).
3. A release with a download in `queued`, `downloading`, `completed`, `importing` or `imported` -> `already-grabbed`.
4. No active torrent client -> `not-configured`.
5. The link must be a magnet or http(s) URL (unless a preset `.torrent` is supplied) -> else `malformed-link`.
6. Interactive-only private-tracker releases: the grabber downloads the `.torrent` itself through the configured proxy and hands the bytes over.
7. `resolveForQbt`: a magnet is used as is; an http link is fetched - a redirect to a magnet becomes that magnet, a real `.torrent` is handed to the client as bytes (private trackers often serve single-use links the client could not refetch). If the fetch fails the raw URL is handed to the client and the reason is kept.
8. With a known info-hash: a row retired by a retry (`superseded`) for the same hash is reused; otherwise `checkHashDuplicate` refuses a hash any download row already tracks (`already-grabbed` when active, `duplicate-grab` when failed/superseded; a duplicate of a rejected release inherits the rejection). Both errors carry `downloadId`, the blocking row.
   - **Grab anyway** (`force: true` on `POST /api/releases/[id]/grab` and `POST /api/search/interactive/grab`; the web dialog sends it after the Force grab confirm, and the MCP `grab_release` tool takes `force`): when the only blocker is the release's own failed or superseded row, that row is reused (the torrent is re-added to the client, or, when the client still holds it, resumed in place; a Suwayomi chapter is queued again; the row is set back to `queued`) and the release's rejection is cleared, so the grab answers 201 with that `downloadId`. A row owned by a different release still answers `duplicate-grab`; the web dialog then offers "View download" (Activity, filtered to the series).
9. Add to the client in the content type's category/label (`server/content-type/paths.ts:getQbtCategory`, default `bookkeeprr-<contentType>`). Failure -> `qbt-add-failed`.
10. Confirm the hash appears in the category (10 polls, 500 ms apart). With no precomputed hash, the newest torrent that was not in the category before the add is taken, and a duplicate found this way is removed from the client again. Not visible -> `download-link-failed` (when the link could not be resolved) or `qbt-not-visible`.
11. Insert the `downloads` row (`queued`), send the `grab-success` notification and record a `grabbed` activity event. If another row claimed the same torrent first (a concurrent grab, or the adopt job listing the category right after the add), the insert's unique index fails and the grab answers like any duplicate (`already-grabbed` / `duplicate-grab`) instead of erroring.

Error codes map to HTTP in `app/api/_grab-helpers.ts:mapGrabErrorToHttp`: 404 `not-found`/`orphaned`; 409 `already-grabbed`/`duplicate-grab`/`suwayomi-not-linked` (body carries `code`, and `downloadId` for the first two); 503 `not-configured` (body carries a settings `hint`); 400 `malformed-link`; 502 client failures. Error text is passed through `redactSecrets`.

### Manual grab - `server/grabber/manual.ts:manualGrab`

Parses the magnet (`urn:btih`) or the torrent bytes, refuses a hash with an active or imported download (`duplicate`, 409), deletes a failed/superseded leftover row for the same hash so the grab can insert a fresh one, upserts the Manual release (title from the magnet `dn`, the torrent name, the file name, or `Manual upload <hash8>`) and calls `grabRelease` with the bytes as a preset.

## Data

- Writes `releases` (upsert by indexer + GUID) and `downloads` (`release_id`, `client`, `client_ref`, `status`, timestamps, progress, `error`); `(client, client_ref)` is unique.
- Reads `quality_profiles`, `matcher.*` settings, `indexers`, `library_files` / `volumes` / `chapters` for ownership.
- Audit: `release.grab`; activity events: `grabbed`.

## Content-type differences

- The category per content type decides where the client saves the torrent and which category the watcher lists.
- Ownership is computed per granularity: volume numbers for volume series, chapter numbers (including the owned-through floor) for chapter series.
- Suwayomi releases exist only for manga and comic series with a confirmed link.

## Edge cases and invariants

- Background jobs never search `manual`, `suwayomi` (outside its own poll) or the interactive-only kind.
- A torrent refused as a duplicate is never added to the client twice: the hash check runs before the add when the hash is known, and after the add (with removal) when it is not.
- A member can never grab a free-form link, re-file a release another series owns, or change the series/target of an offered result.
- A grab never rewrites a release whose download is in flight, and no poll or search moves such a release to another series or target either.
- Offered results live in process memory: after a restart members can only grab stored releases until they search again.

## Related

- [auto-grab.md](auto-grab.md), [download-clients.md](download-clients.md), [release-parsing-and-matching.md](release-parsing-and-matching.md), [activity.md](activity.md)
- `docs/api.md` - "Search", "Releases & downloads", `POST /api/series/[id]/manual-grab`
