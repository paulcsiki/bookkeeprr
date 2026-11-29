# Adding a series

## What it is

Adding turns a Discover result into a library series: a `series` row with provider ids, titles, cover and monitoring, followed by background jobs that fill in metadata, create volume/chapter/issue rows, and start looking for releases. Every content type has its own create contract because the providers and the unit model differ (manga volumes, comic issues, novel volumes, single ebooks, single audiobooks).

## User flow (web)

Adding starts from a Discover result (Discover page, detail dialog, or the global Add dialog). The old `/add`, `/add/ebook` and `/add/audiobook` routes redirect to `/library`.

- **Quick add** (the Add button): `components/add/useAddInfra.ts:quickAdd`. No form. It picks the default quality profile (`isDefault`, else the first), sends no root path (the server derives it), resolves an ASIN for NYT/LibriVox/iTunes audiobook tiles, builds the body with `components/add/quick-add.ts:buildSeriesBody` and POSTs `/api/series`. Quick add sends `monitoring: "auto"` and the server decides (see below); `components/add/quick-add.ts:quickAddMonitoring` only estimates the result for the toast copy (finished or cancelled -> `all`, releasing or unknown -> `future`). With no quality profile it shows "No quality profile - configure one to add" and opens the configure sheet. On 201 it toasts "Added ..." with a per-type description (`components/add/add-toast-copy.ts:addedDescription`) and a "View series" action. On 409 it marks the result as in library and toasts "... is already in your library" with a "View series" action pointing at the existing series (the `id` in the 409 body, else the result's `inLibSeriesId`).
- **Add & configure:** `components/add/ConfigureSheet.tsx` picks the per-type sheet, seeded from the result by `components/add/result-adapter.ts:toSheetHit`:
  - Manga: `components/add/AddSheet.tsx` - monitoring (All / Missing only / Future only / None, default All), granularity (Volume / Chapter; Chapter when adding from Suwayomi), quality profile.
  - Comic: `app/(app)/add/ComicAddSheet.tsx` - monitoring (All / Missing only / Future only / None), quality profile.
  - Light novel: `app/(app)/add/LightNovelAddSheet.tsx` - author, optional NovelUpdates slug, monitoring (All / Missing only / Future only / None), quality profile.
  - eBook: `app/(app)/add/ebook/EbookSingleSheet.tsx` - title, author, ISBN (read only), monitoring (All / None), quality profile. Always the single-book flow; the API's `flow: series` has no web form.
  - Audiobook: `app/(app)/add/audiobook/AudiobookAddSheet.tsx` - title, author, narrator, ASIN and runtime (read only), monitoring (All / None), quality profile.
    No sheet asks for a root path: each shows a read-only "Files go to" preview (`components/add/LibraryDestination.tsx`) from `GET /api/library/destination`, the content type's library directory (per-type library root override, else `<mediaRoot>/<type folder>`), under which imports create one folder per series.
    Every sheet preselects the same quality profile quick add uses (`components/add/default-profile.ts:pickDefaultProfile`: the profile marked default, else the first).
- When a configure sheet's add answers 409, it toasts "... is already in your library" with a "View series" action when the server named the existing series (`components/add/series-exists.ts`).
- After an add, the result shows "In library" for the rest of the dialog session (`markAdded`), and the library list query is invalidated.

## How it works

### `POST /api/series` (`apps/web/src/app/api/series/route.ts:POST`)

Open to every signed-in user (only `suwayomiLink` is admin gated). A user caller is stored as the series' `addedByUserId`, which lets that member change, refresh and delete it afterwards. The body is validated by `server/openapi/schemas/series.ts:SeriesCreateBody`, a union of per-type arms (`MangaBody`, `ComicBody`, `LightNovelBody`, `EbookBody` with `flow: single | series`, `AudiobookBody`). Shared steps:

1. `groupId`, when given, must exist (**422** otherwise).
2. `suwayomiLink` (manga and comic only) requires an admin (**403** for members, nothing created) and a valid link (**400**).
3. The branch inserts the series, enqueues jobs, records a `series.create` audit event and an `added` activity event, and revalidates `/library`.
4. A SQLite unique violation becomes **409** `series already exists`, with the existing series `id` when it can be found by the body's provider ids (unique columns: `anilist_id`, `mal_id`, `comicvine_id`, `openlibrary_id`, `asin`); a foreign-key failure (bad `qualityProfileId`) becomes **422**. Identities without a unique index are checked before insert (`findPreInsertDuplicate`) and also answer **409** with the existing `id`: a manga's `mangadexId`, a light novel's `novelUpdatesSlug`, an ebook's Google Books volume (`gb:` ids), and title + author for an audiobook sent without an ASIN.

Per branch:

| Branch        | Row written                                                                                                                                                                                                        | Jobs enqueued (handoff)                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `manga`       | `insertSeries`; `rootPath` (sent only by older clients) defaults to `<library dir>/<title>`; granularity from the body (default volume)                                                                            | AniList id, or neither AniList nor MAL id -> `metadata_hydrate` (kicked immediately; without an AniList id it hands off to `mangadex_volume_hydrate` + `mangadex_chapter_sync`); MAL-only -> `mal_hydrate` (kicked immediately); then `series_release_search` unless monitoring is `none`; then the Suwayomi link (admin) or `suwayomi_link_propose` when Suwayomi is configured and the series is monitored. |
| `comic`       | `insertSeries` with `comicvineId`, `publisher`, `startYear`; granularity forced to `chapter` (issues are chapter rows)                                                                                             | `comicvine_hydrate` (kicked), `series_release_search` unless `none`, Suwayomi link or proposal                                                                                                                                                                                                                                                                                                                |
| `light_novel` | Requires `anilistId` or `novelUpdatesSlug`. A NovelUpdates-only add scrapes the NU series page first (title, cover, description, author); a scrape failure keeps the typed values. Granularity forced to `volume`. | `metadata_hydrate`, `googlebooks_hydrate`, plus `novel_updates_hydrate` when a slug is present (all kicked), `series_release_search` unless `none`. 201 body is `{ id }` only.                                                                                                                                                                                                                                |
| `ebook`       | `server/importer/adopt.ts:createSeriesFromMatch`: status `finished`, `totalVolumes` 1 (single) or the given count (series flow), monitoring coerced to `all`/`none`, root `<mediaRoot>/books/<author>/<title>`     | `series_release_search` unless `none`, `ebook_hydrate`, `book_series_detect` (kicked)                                                                                                                                                                                                                                                                                                                         |
| `audiobook`   | `createSeriesFromMatch`: optional `asin`, `narrator`, `runtimeMinutes`; status `finished`, `totalVolumes` 1; monitoring coerced to `all`/`none`; root `<mediaRoot>/audiobooks/<author>/<title>`                    | `audiobook_hydrate`, `book_series_detect` (kicked); the route then enqueues `series_release_search` unless `none` (the importer, which shares this helper for files already on disk, does not)                                                                                                                                                                                                                |

`kickHydrate` (`server/importer/series-helpers.ts`) runs the just-enqueued job kinds immediately outside any agent context so the series page fills within a second; the per-minute worker tick is the fallback. Job claims are atomic and handlers idempotent, so a kicked run and a worker run never double-process.

### Handoff to acquisition

The acquisition contract of an add is the `series_release_search` job (`server/jobs/kinds/series-release-search.ts`): it searches every automated indexer for the one series, upserts matching releases, and runs auto-grab for that series when anything was upserted. It no-ops when the series is unmonitored, no automated indexer exists, the quality profile is missing, or a search for the same series is still running in the process. Which units auto-grab considers depends on monitoring (see [series-detail-and-monitoring.md](./series-detail-and-monitoring.md)); for `future` the floor is settled by the hydrate jobs. Later RSS polling and periodic missing-search are owned by the acquisition area.

### Where files go

`series.root_path` is a default/fallback location. Imports place files under the effective library directory for the content type (`server/content-type/paths.ts:getLibraryDir`, used by `server/importer/place.ts`) and then reconcile `root_path` to where the files actually are. The series page shows the folder derived from tracked files (`server/importer/series-dir.ts:deriveCurrentSeriesDir`).

## Data

- Writes: `series`, `audit_events` (`series.create`), `activity_events` (`added`), `jobs`. Suwayomi link rows when linking on create.
- Reads: `quality_profiles`, `library_groups`, settings (media root, Suwayomi).

## Content-type differences

- Manga: three identity paths (AniList, MAL-only, MangaDex-only); user-chosen granularity and monitoring.
- Comic: ComicVine id is mandatory; issues are stored as chapters.
- Light novel: AniList-anchored or NovelUpdates-only; volumes only; NovelUpdates enables chapter sync.
- eBook: OpenLibrary work key in `olid` (a Google Books result is stored as `gb:<volumeId>` in the same column and hydrated from Google Books); single-book flow from the web UI; the series flow (`totalVolumes`) is API only.
- Audiobook: ASIN optional; without one the title is added title-keyed and still searchable on indexers.
- eBook and audiobook monitoring is binary: any mode other than `none` is stored as `all`.
- **`auto` monitoring.** `POST /api/series` (and the MCP `add_series` tool) accepts `monitoring: "auto"` on every content type. At create the server resolves it with `server/series/auto-monitoring.ts:resolveAutoMonitoring` from the body's `status` and `totalVolumes`: finished or cancelled, or a known total of 1 or less -> `all`; anything else -> `future`. Stored and returned monitoring is always concrete. A series that resolved to `future` carries the `monitoring_auto` marker (`monitoringAuto` on the row); when a later metadata write (hydrate or refresh) sets `status` or `totalVolumes` and shows the series finished, cancelled or single-volume, it is re-resolved to `all` and a release search is queued, instead of the finished-series rule switching `future` off. The marker clears once it resolves to `all`, and on any change of monitoring by hand; the housekeeping sweep resolves marked series the same way.

## Edge cases and invariants

- Never send `anilistId: 0`; MAL-only and NU-only adds omit `anilistId` so routing picks the right hydrate.
- Validate the group and Suwayomi link before inserting anything.
- Creation must succeed even when `revalidatePath` has no request scope (tests, direct calls).
- NovelUpdates aliases are not stored as extra search terms: the indexer query appends every extra term, so foreign aliases would over-constrain release search.
- `createSeriesFromMatch` is shared with the import flow; changes to it affect imported series too.

## Related

- [discover.md](./discover.md), [metadata-providers.md](./metadata-providers.md), [series-detail-and-monitoring.md](./series-detail-and-monitoring.md), [book-series.md](./book-series.md).
- [docs/api.md - POST /api/series](../../api.md#post-apiseries), [docs/use.md - Adding a series](../../use.md#adding-a-series).
