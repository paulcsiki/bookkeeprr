# Discover

## What it is

Discover (`/discover`) is where users find titles that are not yet in the library. It shows browse rows (trending, popular, recently added) per content type and a search box that queries every enabled metadata provider at once. Each result opens a detail dialog with a synopsis, counts and source links, and can be added to the library in one click (quick add) or through a per-type configure sheet. The same search backs the global Add dialog.

## User flow (web)

- **Page:** `/discover` (`apps/web/src/app/(app)/discover/page.tsx` renders `DiscoverClient`). The content-type tabs (All, Manga, Light novels, Comics, eBooks, Audiobooks) drive both browse and search. `?q=` pre-fills the search.
- **Provider picker:** `components/discover/ProviderPicker.tsx`. "All providers" is the default; the choice is remembered per browser. The picker only offers providers that serve the active content type. Suwayomi appears last, for admins only, with a second source picker (`components/discover/SuwayomiSourcePicker.tsx`).
- **Browse:** without a query the page shows rows from `GET /api/discover/browse?contentType=`. "Show all" on a row pages through `GET /api/discover/category`.
- **Search:** typing runs `GET /api/discover/search?q=&contentType=&provider=&sourceId=&page=`. A typed tab sends `contentType`; the All tab sends none.
- **Provider failures:** a failed or timed-out provider never blanks the page. `ProviderErrorNotice` names the providers that failed ("Couldn't reach X. Showing results from the other sources.") with a Retry action; the other providers' results stay.
- **In library:** results that already exist in the library carry an "In library" state and link to the series page instead of offering Add.
- **Detail dialog:** `DiscoverDetailDialog` fetches `GET /api/discover/detail` for the result's primary source (description, status, staff, genres, volume/chapter/issue counts). Suwayomi results load the source's own manga detail instead. The dialog offers **Add** (quick add) and **Add & configure** (opens the per-type sheet, see [adding-series.md](./adding-series.md)).
- **Global Add dialog:** `components/add/AddDialog.tsx`, opened from the app shell. It always searches all content types (min 3 characters, 300 ms debounce), filters by type client-side via chips, and has an "Add into" library-group selector. Its outage line ("Some sources unavailable: ...") names every provider in `providerErrors` (including MyAnimeList, NovelUpdates and Apple Books) and names a failed Suwayomi source from its `errors` key.

## How it works

### Search (`apps/web/src/server/discover/search.ts:searchDiscover`)

- Provider toggles come from the Search Providers setting (`server/db/settings/search-providers.ts:searchProvidersSetting`), loaded once per request. A disabled provider's client is never called. A request that names a disabled provider returns **400** `provider disabled`; a provider that does not serve the requested content type returns **400**.
- **Typed search** (`searchSingleType`) runs only that type's providers and returns the full merged result set:
  - **Manga** (`searchManga`): AniList is the display primary, merged with MyAnimeList when a MAL client id is configured (`server/discover/manga-search.ts:searchMangaMerged`, cross-linked by `server/discover/cross-link.ts`). An empty AniList result for a short fragment triggers a MangaDex title-completion retry (`searchMangaWithFallback`). The top 8 AniList-backed hits get a best-effort MangaDex cross-link. With only MangaDex enabled, MangaDex is searched directly (`searchMangaDexOnly`, sourceId `mdex:<uuid>`). MAL-only hits use sourceId `mal:<id>`.
  - **Light novels:** AniList (`format=LIGHT_NOVEL`) and NovelUpdates are settled independently and merged by normalized title (`mergeNovelResults`): on a collision the AniList result wins and gains `sources.novelupdates`. NovelUpdates-only hits use sourceId `nu:<slug>`. Coverless results get a best-effort OpenLibrary cover lookup (`enrichNovelCovers`, capped at 10).
  - **Comics:** ComicVine only; returns nothing without an API key, and a typed comic search reports `ComicVine API key is not configured`.
  - **eBooks** (`searchEbooks`): OpenLibrary plus Google Books (only when a Google Books key is set; keyless quota is not used). OpenLibrary wins title collisions; Google Books-only hits use sourceId `gb:<volumeId>`. The OpenLibrary toggle gates both sources.
  - **Audiobooks** (`searchAudio`): Audnex (Audible metadata, ASIN-keyed) plus iTunes. Audnex wins title collisions; iTunes-only hits use sourceId `itunes:<id>` and carry no ASIN. The Audnex toggle gates both sources.
- **All-types search** (`searchAllProviders`) fans every enabled provider out in parallel, merges novels the same way as the typed path, de-duplicates by content type + normalized title keeping the richest row (`server/discover/merge.ts:dedupeResults`), and keeps the first 10 rows of each content type, in type order (manga, light novels, comics, ebooks, audiobooks), so every type that had hits is represented. Choosing a single-type chip in the Add dialog re-queries that type (uncapped), so a chip lists everything the providers returned for it, and its count grows to match.
- **Publication status:** results from AniList, MyAnimeList and MangaDex carry an optional `status` (`releasing`, `finished`, `hiatus`, `cancelled`; `server/discover/search.ts:normalizeStatus`), which picks quick add's default monitoring (see [adding-series.md](./adding-series.md)).
- **In-library flag** (`server/discover/in-lib.ts:findInLib`): matches by content type + case-insensitive title against any of a library series' English, romaji or native titles; `inLibSeriesId` is the lowest matching series id. It does not compare provider ids.
- **Errors:** `server/discover/provider-errors.ts:ProviderErrorCollector` records `{ provider, contentType, message }` per failure. Messages are redacted of credentials (`redactErrorMap`, `providerErrorMessage`). The legacy `errors` map is still returned but omits some providers (MyAnimeList, iTunes, a NovelUpdates failure on a typed search); clients should read `providerErrors`.

### Browse (`apps/web/src/server/discover/browse.ts:getBrowseRowsWithErrors`)

- Every row fetch is wrapped in `withTimeout` (default budget, longer for OpenLibrary); a failed or slow row comes back empty and its provider is reported in `providerErrors`.
- Rows per type:
  - Manga: "Trending now" (AniList trending, or MyAnimeList popularity when the Discover trending source is MAL and MAL is configured), "Popular" (AniList), "New this week" (AniList recent).
  - Light novels: AniList trending and recent.
  - Comics: ComicVine recent volumes, only when a ComicVine key is set (otherwise no rows).
  - eBooks: OpenLibrary daily trending.
  - Audiobooks: "Popular audiobooks" (iTunes top list, cached), then "Audiobook bestsellers" (NYT, when an NYT key is set, quota-cached) or "Free audiobooks" (LibriVox) otherwise.
- A provider filter keeps only rows tagged with that provider (`ROW_PROVIDER`); audiobook rows never match a provider filter. Browse and "See all" honour the Search Providers toggles (`searchProvidersSetting`): a switched-off provider is never called, so its rows are left out (AniList off: no Popular / New this week manga rows and no light-novel rows, and Trending uses MyAnimeList when it is configured and enabled; Open Library off: no ebook row; ComicVine off: no comic row).

### Detail (`apps/web/src/app/api/discover/detail/route.ts`)

Accepts `source` from `server/discover/providers.ts:DISCOVER_DETAIL_SOURCES` (anilist, mal, mangadex, comicvine, openlibrary, googlebooks, audnex, itunes, nyt, librivox). Google Books results (`gb:<volumeId>`) read the volume's synopsis; iTunes results (`itunes:<id>`) use the iTunes lookup for synopsis, author and genre. NovelUpdates results have no detail lookup: the dialog skips the request and shows "Details unavailable for this source." instead of empty sections. Every field is optional and best effort; a provider failure yields `{}`, and the dialog treats any non-200 as "no extra detail". For ongoing manga with a null chapter count it can fall back to MangaDex (`mdexId`, or a lazy title lookup that also returns `mangadexId`).

### Suwayomi results

`provider=suwayomi` routes through `server/discover/suwayomi-request.ts:prepareSuwayomiRequest` (admin only, Suwayomi configured, content type manga or comic) and `server/discover/suwayomi.ts:searchSuwayomi` (one source, or the preferred sources grouped by source, 20 s per source). Results carry a `suwayomi` block and `hasNextPage`. Adding one asks for a metadata match first (`components/suwayomi/`), then opens the normal configure sheet with a `suwayomiLink`.

### Audiobook ASIN resolution

NYT, LibriVox and iTunes tiles have no ASIN. Before an add, `components/add/audiobook-resolve.ts` calls `GET /api/discover/resolve-audiobook?title=&author=`, which searches Audnex for `title author` and returns the first hit that is the same book: its title must match (case, punctuation, an "(Unabridged)"/"(Abridged)" tag and a generic descriptor subtitle such as ": A Novel" on one side are ignored; two real subtitles such as "Dune: Messiah" and "Dune: Children of Dune" must match in full) and, when both sides name an author, the authors must match. When found, `applyResolvedAudiobook` swaps in the ASIN, title, author and cover; when not (or on an error), the audiobook is added title-keyed with the tile's own metadata.

## Data

- Reads `series` (title columns, `content_type`) for the in-library flag. No writes.
- Settings: `search.providers` (per-provider booleans, all default on), the Discover trending source, ComicVine / Google Books / NYT keys, MAL client id, FlareSolverr URL (NovelUpdates), Suwayomi connection and preferred sources.
- Caches: AniList search cache (`server/integrations/anilist/cache.ts`), NYT and iTunes top-list in-memory caches in `browse.ts`.

## Content-type differences

| Type        | Search providers                                | Browse rows                             | Result id                                          |
| ----------- | ----------------------------------------------- | --------------------------------------- | -------------------------------------------------- |
| Manga       | AniList (+MAL, +MangaDex cross-link / fallback) | AniList / MAL trending, popular, recent | AniList id, `mal:<id>`, `mdex:<uuid>`              |
| Light novel | AniList + NovelUpdates                          | AniList trending, recent                | AniList id or `nu:<slug>`                          |
| Comic       | ComicVine (key required)                        | ComicVine recent (key required)         | ComicVine volume id                                |
| eBook       | OpenLibrary + Google Books (key)                | OpenLibrary trending                    | OL work key or `gb:<volumeId>`                     |
| Audiobook   | Audnex + iTunes                                 | iTunes top, NYT or LibriVox             | ASIN, `itunes:<id>`, `nyt:<isbn>`, `librivox:<id>` |

## Edge cases and invariants

- One provider failing must never drop the other providers' results, in search or browse.
- A provider toggled off in Search Providers must never be called by search.
- Never coerce a prefixed sourceId (`mal:`, `nu:`, `mdex:`, `gb:`, `itunes:`) into a numeric AniList/ComicVine id; the add flow reads ids from `sources`.
- Unconfigured keyed providers (ComicVine, Google Books, MAL, NYT) are skipped rather than called keyless, and NovelUpdates is skipped in search without FlareSolverr (Cloudflare blocks a direct fetch). Search reports the switched-on but unconfigured ones in `notConfigured` (`server/discover/not-configured.ts`), never as an outage; the Discover page and the Add dialog show one "... is not set up" line per provider with a "Set it up" link to its settings page (`app/(app)/discover/NotConfiguredHint.tsx`).
- Discover routes are available to every signed-in user; Suwayomi results and sources are admin only.

## Related

- [adding-series.md](./adding-series.md) - what Add does.
- [metadata-providers.md](./metadata-providers.md) - provider settings and keys.
- [docs/use.md - Discover](../../use.md#discover), [docs/api.md - Library](../../api.md#library) (Discover response notes).
