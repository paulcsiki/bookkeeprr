# Metadata providers and hydration

## What it is

bookkeeprr does not ship a metadata database. Titles, covers, descriptions, unit counts, per-volume covers and release dates come from external providers, chosen per content type. Discover uses them to find titles; after an add, background "hydrate" jobs fill and refresh the series. Admins configure keys and toggles on one settings page.

## User flow (web)

- **Settings -> Metadata sources** (`/settings/metadata`, admin only; `app/(app)/settings/metadata/MetadataSourcesForm.tsx`). One page with:
  - Search Providers toggles (AniList, MyAnimeList, MangaDex, ComicVine, OpenLibrary, Audnex, NovelUpdates).
  - Keyed sources (`KeyedSourceCard`): ComicVine API key, Google Books API key, MyAnimeList client id, NYT API key, each with a Test action where available. Stored secrets never reach the browser; the page only learns whether each is set.
  - The NovelUpdates FlareSolverr URL and the Discover "Trending now" source (AniList or MyAnimeList).
- The older `/settings/discover`, `/settings/mal`, `/settings/comicvine`, `/settings/googlebooks`, `/settings/nyt` and `/settings/search-providers` pages redirect to the matching anchor on `/settings/metadata`.
- **Series page -> Refresh metadata** (admins and the member who added the series) re-queues hydration for one series. The page's activity indicator (`app/(app)/library/[id]/HydrationIndicator.tsx`) polls `GET /api/series/[id]/hydration-status` and shows "Fetching volumes" / "Syncing chapters" while jobs run, then refreshes the page.

## How it works

### Providers

| Provider                                          | Used for                                                                         | Key / prerequisite                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| AniList (`server/integrations/anilist`)           | Manga and light-novel search, browse, series metadata, volume count              | none (client-side rate limit)                         |
| MyAnimeList (`server/integrations/mal`)           | Manga search cross-link, MAL-only adds, optional trending row                    | MAL client id                                         |
| MangaDex (`server/integrations/mangadex`)         | Manga search fallback and cross-link, chapter lists, per-volume covers and dates | none                                                  |
| ComicVine (`server/integrations/comicvine`)       | Comic search, browse, issue lists; per-volume cover fallback for manga           | ComicVine API key                                     |
| OpenLibrary (`server/integrations/openlibrary`)   | eBook search, trending, edition data, cover fallbacks                            | none                                                  |
| Google Books (`server/integrations/googlebooks`)  | eBook search supplement, light-novel volumes and covers, ebook backfill          | API key (search never calls it keyless)               |
| Audnex (`server/integrations/audnex`)             | Audiobook search and ASIN resolution                                             | none                                                  |
| iTunes (`server/integrations/itunes`)             | Audiobook search, top list, audiobook backfill                                   | none                                                  |
| NovelUpdates (`server/integrations/novelupdates`) | Light-novel search, NU-only novels, chapter feed                                 | FlareSolverr URL recommended (direct fetch otherwise) |
| NYT (`server/integrations/nyt`)                   | Audiobook bestseller row                                                         | NYT API key                                           |
| LibriVox (`server/integrations/librivox`)         | Free audiobook row                                                               | none                                                  |

`GET /api/discover/sources` reports each provider's `configured` and `enabled` state and the content types it serves. Settings routes (`/api/settings/{comicvine,googlebooks,mal,nyt,discover,search-providers}`, `/api/settings/{mal,nyt}/test`, `/api/comicvine/test-connection`) are admin only (`requireAdmin`; 401 not signed in, 403 member) and record audit events on change. `PUT /api/settings/search-providers` requires the full strict boolean map; stored values missing a newer provider key default it to enabled.

### Hydrate jobs (`apps/web/src/server/jobs/kinds/`)

All take `{ seriesId }`, are drained every minute by the scheduler (`server/jobs/scheduler.ts`) and are usually kicked immediately after an add. Units written by these jobs feed the `future` monitoring floor; each unit writer listed in `server/series/future-floor.ts:FLOOR_WRITER_KINDS` calls `settleFutureFloor` when it finishes.

- `metadata_hydrate`: AniList `getManga` for series with an AniList id. Overwrites titles, status, cover, description, totals via `server/db/series.ts:updateSeriesMetadata` (which also drops `future` monitoring to `none` when the series turns out finished, cancelled or single-volume, stamping `monitoringAutoDisabledAt`; see [series-detail-and-monitoring.md](./series-detail-and-monitoring.md)), creates volume rows 1..totalVolumes, then, for manga only, chains `mangadex_chapter_sync` and `mangadex_volume_hydrate` (MangaDex only catalogs comics, so light novels never get MangaDex chapters or art). A light novel without an AniList id but with a NovelUpdates slug is re-hydrated from the NU series page instead (no volume rows). A manga without an AniList id (a MangaDex-only or title-only add) chains the two MangaDex jobs, which resolve the series by its MangaDex id or a validated title match, create volume rows, sync chapters and settle the future floor. Any other series without an AniList id is skipped. Up to 5 attempts.
- `mal_hydrate`: the MAL equivalent for MAL-only manga; writes only changed fields, creates volume rows, chains the same MangaDex jobs.
- `mangadex_chapter_sync`: resolves a MangaDex id by validated title match when missing (never overwrites an existing one), inserts new chapters by sort number, links chapters to local volumes, and may enqueue a volume bundle.
- `mangadex_volume_hydrate`: per-volume covers and release dates from MangaDex, with Google Books, ComicVine (manga and comic only) and OpenLibrary fallbacks for gaps; re-enqueues itself with `pass` when a run hits its lookup caps. This is the only job that writes `volumes.release_date`.
- `comicvine_hydrate`: lists ComicVine issues and upserts one chapter row per issue; sets `totalChapters`. Throws (and retries) when the key is missing.
- `googlebooks_hydrate`: light novels only; finds volumes on Google Books by title, fills volume rows, covers and metadata.
- `ebook_hydrate`: fill-when-null for ebooks. `gb:`-prefixed ids go to Google Books; real OpenLibrary ids read editions for ISBN/pages, then Google Books and OpenLibrary-by-ISBN backfill; ensures volume stub rows.
- `audiobook_hydrate`: fill-when-null description, start year and cover from iTunes, matching by title (edition tags like "(Unabridged)" stripped), and the Apple Books release date on volume 1 (creating the volume row when missing). It is a future-floor writer and settles the floor on every exit, including a provider failure. Never throws on a provider failure.
- `novel_updates_hydrate`: fills `novelUpdatesId`, author and total volumes from the NU series page. A fetch failure (Cloudflare block, rate limit, FlareSolverr down) fails the job so it is retried (3 attempts).
- `novel_updates_chapter_sync` (+ `novel_updates_chapter_sync_fanout` every 6 hours): pulls the NU chapter feed for every light novel with a `novelUpdatesId`. The fanout also re-enqueues `novel_updates_hydrate` for light novels that have a NovelUpdates slug but no `novelUpdatesId` yet, so a novel whose hydrate kept failing joins chapter sync once NovelUpdates is reachable.
- `book_series_detect`: see [book-series.md](./book-series.md).
- `suwayomi_link_propose`: proposes a Suwayomi link for monitored manga/comics when Suwayomi is configured; stops the run on the first Suwayomi connection error.

### Refresh metadata (`apps/web/src/app/api/series/[id]/refresh-metadata/route.ts`)

Admins and the member who added the series (`requireSeriesManager`; 401 / 403 otherwise), **202** `{ status: 'queued' }`, audit `series.refresh_metadata`. Enqueues the jobs that can refresh the series, by content type and anchoring provider:

- Manga with an AniList id, or MangaDex-only / title-only manga: `metadata_hydrate` (which chains the MangaDex jobs), plus `mangadex_volume_hydrate` directly when a MangaDex id is set.
- MAL-only manga (MAL id, no AniList id): `mal_hydrate`.
- Light novel: `metadata_hydrate` and `googlebooks_hydrate`; with a NovelUpdates slug also `novel_updates_hydrate`, and `novel_updates_chapter_sync` once the NovelUpdates id is known.
- Comic: `comicvine_hydrate` (new issues appear as chapter rows).
- eBook: `ebook_hydrate` + `book_series_detect`. Audiobook: `audiobook_hydrate` + `book_series_detect`.

## Data

- `series`: provider ids (`anilist_id`, `mal_id`, `mangadex_id`, `comicvine_id`, `openlibrary_id`, `google_books_volume_id`, `asin`, `novel_updates_slug`, `novel_updates_id`), titles, `status`, `cover_url`, `description`, `total_volumes`, `total_chapters`, `future_floor`.
- `volumes` (number, title, `release_date`, `metadata_json.coverUrl` / `releaseYear`), `chapters`.
- `jobs` (kind, payload, status): `activeJobKindsForSeries` drives the hydration indicator.
- Settings keys for each provider credential and toggle.

## Content-type differences

- Manga: AniList or MAL for series fields, MangaDex for chapters and per-volume art and dates.
- Light novel: AniList or NovelUpdates for series fields, Google Books for volumes, NovelUpdates for chapters.
- Comic: ComicVine issues as chapter rows; no volume rows.
- eBook: OpenLibrary / Google Books, single volume stub.
- Audiobook: Audnex at add time, iTunes backfill; single volume stub.

## Edge cases and invariants

- Fill-when-null jobs (ebook, audiobook, NU) never overwrite values set by the user or by Discover; AniList and MAL hydrates do overwrite series fields.
- Never pass a `gb:` id to OpenLibrary.
- A provider outage in one leg of a multi-source job must not block the other legs.
- Never resolve and overwrite an existing `mangadex_id`; a bad title match must not re-link a series.
- Keyed providers without a key are skipped, not called keyless.

## Related

- [discover.md](./discover.md), [adding-series.md](./adding-series.md), [series-detail-and-monitoring.md](./series-detail-and-monitoring.md).
- [docs/use.md - Adding a series](../../use.md#adding-a-series) (provider keys).
