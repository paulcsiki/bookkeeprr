# Series detail and monitoring

## What it is

The series page (`/library/[id]`) is the home of one library title: hero (cover, titles, status, monitoring chip), read call-to-action, units (volumes, issues, books or parts), chapters, files, releases and settings. Monitoring decides what bookkeeprr grabs on its own for the series. This page covers the detail view, series metadata and monitoring; releases and manual grab are described in the acquisition KB, files and renaming in the library KB.

## User flow (web)

- **Page:** `apps/web/src/app/(app)/library/[id]/page.tsx` (server-rendered) loads the series, volumes, chapters, library files, quality profiles, active downloads, per-user read state, the collection it belongs to (ebooks and audiobooks) and whether Suwayomi is configured, then renders `SeriesDetail.tsx`.
- **Tabs:** Overview (description, facts from `view-model.ts:detailFacts` (a comic's Issues fact reads the ComicVine issue total, `totalChapters`), collection rail card), the units tab (shown for volume-granularity series that are not single items; labelled per type by `view-model.ts:unitsFor`), Chapters (shown when chapter rows exist or granularity is chapter), Files, Releases, Settings.
- **Unit state:** each unit reads imported (has a file), downloading (an active download covers it, with percent), unaired (release date in the future) or wanted.
- **Settings tab** (`tabs/SettingsTab.tsx`): monitoring (All / Missing only / Future only / None; ebooks and audiobooks offer only All / None, and `PATCH` stores `missing` as `all` and `future` as `none` for them), folder, track by (Volumes or Chapters; for comics, whose ComicVine issues are stored as chapter rows, the options read "Volumes (trades)" and "Issues"), quality profile, library group, extra search terms, and for ebooks/audiobooks the collection membership control. When `future` monitoring was switched to `none` automatically (`server/db/series.ts:updateSeriesMetadata` or the housekeeping reconcile, because the series finished, was cancelled or is a single book; a releasing manga, comic or light novel that reports one volume so far keeps `future`), the series row's `monitoringAutoDisabledAt` is set, a system audit event `series.monitoring_auto_disabled` is recorded, and the monitoring control explains the switch until monitoring is changed by hand. A series added with the automatic choice that was watching for new releases and then turns out finished or cancelled moves from Future only to All instead: the same field is set, a `series.monitoring_auto_resolved` audit event is recorded, a full search is queued and the note says so. A releasing serial that reports one volume stays on Future only. Other members see the tab read-only with "Only admins and the person who added this series can change its settings."
- **More menu actions:** Search releases (everyone); Refresh metadata ("Metadata refresh queued") and Delete (optionally with files and torrents) for admins and the member who added the series (`server/auth/require-series-manager.ts:canManageSeries`); Manual grab, Organize files and matcher replay for admins only. Suwayomi link card for manga/comics when Suwayomi is configured.
- **Live updates:** `HydrationIndicator` polls `GET /api/series/[id]/hydration-status` while jobs for the series are pending or running and refreshes the page when they finish; `useSeriesAcquisition` polls `GET /api/series/[id]/acquisition`; `FutureMonitoringBanner` explains the floor when monitoring is `future`.

## How it works

### Routes

- `GET /api/series/[id]` (any signed-in user): the series row plus `title`, `monitored`, `volumes`, `downloaded`, `groupPath`, `volumesList` (per-volume status, proxied cover, `libraryFileId`, per-user read state), `hydrating`, a file summary, `currentDir` and `suwayomiConfigured`. Shaped for the mobile app; the web page reads the database directly.
- `PATCH /api/series/[id]` (admin or the series' adder, `addedByUserId`; 401/403): strict body (`SeriesPatchBody`). `groupId` is validated before any field is written (422 on an unknown group) and applied as a move (audit `series.move_group`, activity `moved`). Side effects:
  - monitoring turned on from `none` -> `suwayomi_link_propose` when eligible;
  - any monitoring change to a monitored mode -> `enqueueSeriesSearch` (a `series_release_search`, deduped while one is pending);
  - audit `series.update` with the changed field names.
  - a title or group change answers with `misplacedFiles` (tracked files a rename would now move); the web then offers a "Rename files" toast that opens the series' rename preview (`/library/[id]?action=rename`, see [naming-and-rename.md](../library/naming-and-rename.md)). Nothing moves without confirmation.
- `DELETE /api/series/[id]?deleteFiles=` (admin or the series' adder): with `deleteFiles=true` the series folder (inside library roots only) and its torrents are removed first; a disk failure returns 500 and keeps the series. Then the row and dependents are deleted. Audit `series.delete`.
- `GET /api/series/[id]/chapters` and `GET /api/series/[id]/volumes` (POST admin, adds volume rows), `GET /api/series/[id]/toc`, `POST /api/series/[id]/chapters/[chapterId]/read` (per-user read mark), `GET /api/series/[id]/hydration-status`, `POST /api/series/[id]/refresh-metadata` (see [metadata-providers.md](./metadata-providers.md)).

### Monitoring modes

Stored in `series.monitoring` (default `all`). Auto-grab and missing-search interpret them; this area owns how they are set.

| Mode      | Meaning                                              |
| --------- | ---------------------------------------------------- |
| `all`     | Grab anything missing and every new release.         |
| `missing` | Fill gaps; ignore new releases.                      |
| `future`  | Only units numbered above `series.future_floor`.     |
| `none`    | Never grab automatically; manual search still works. |

**Future floor** (`server/series/future-floor.ts`): the highest known unit number (volume rows / `totalVolumes`, or chapter rows, else `totalChapters`, for chapter series) or the newest owned unit, whichever is higher. It is frozen once: at insert when units exist, otherwise by the last unit-writing hydrate job (`settleFutureFloor`), or lazily by auto-grab or a page view (`ensureFutureFloor`), but never while a unit writer for the series is still pending or running. Switching to `future` recomputes it; switching away clears it.

**Automatic downgrade:** `server/series/auto-monitoring.ts:shouldAutoDisableFutureMonitoring` drops `future` to `none` when the series is finished or cancelled, or has at most one volume. It runs on every metadata update (`updateSeriesMetadata`) and nightly in housekeeping (`reconcileFutureMonitoring`). `all`, `missing` and `none` are never changed automatically. Series added with `auto` monitoring (see [adding-series.md](./adding-series.md)) are exempt: they are re-resolved to `all` instead, and any change of monitoring by hand removes their `auto` marker.

## Data

- `series` (metadata, `monitoring`, `future_floor`, `granularity`, `owned_through_chapter`, `root_path`, `quality_profile_id`, `group_id`, `extra_search_terms_json`).
- `volumes`, `chapters`, `library_files`, `downloads`/`releases` (read for unit state), `reading_progress`/`chapter_read` (per user), `jobs` (hydration state), `audit_events`, `activity_events`.

## Content-type differences

- Units: manga and light novels show Volumes ("Vol. n"), comics Issues ("#n"), ebooks Books, audiobooks Parts (`view-model.ts:unitsFor`, `unitLabel`). Comic issues are stored as chapter rows, so on a comic the chapter tab is labelled "Issues" and the volume tab (collected trades, when any) "Trades".
- Comics are created chapter-granularity: their issues are chapter rows filled by `comicvine_hydrate`.
- Ebooks and audiobooks are single items (one volume): no units tab, a collection rail card when they belong to a book series, and the collection membership control in Settings.
- Facts per type: comics show issues, publisher, start year and ComicVine id; ebooks pages, author, ISBN; audiobooks narrator and runtime; manga and novels volumes, chapters and provider ids.

## Edge cases and invariants

- Changing, refreshing or deleting a series is for admins and the member who added it (`series.added_by_user_id`, set on create for user callers; older series have none and stay admin only); a 403 for other members must not sign the mobile app out.
- Disk and torrent deletion run before the database delete so a failure never orphans files.
- The future floor must never freeze below units still being written by a hydrate job.
- The Settings folder field changes `root_path` only; it never moves files.
- `PATCH` responses and `GET` enrichments are consumed by the mobile app; keep changes additive.

## Related

- [metadata-providers.md](./metadata-providers.md), [adding-series.md](./adding-series.md), [book-series.md](./book-series.md).
- [docs/api.md - Series](../../api.md#series).
