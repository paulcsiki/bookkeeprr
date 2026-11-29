# Auto-grab

## What it is

Auto-grab decides, per series, which stored releases to send to the download client so that every monitored, unowned volume or chapter gets downloaded once. It runs after a background search stored releases for a series, prefers one batch that covers everything missing, otherwise picks the best release per missing unit, falls back to the next candidate when a grab fails, and backs off releases that keep failing. A dry-run switch records decisions without grabbing.

## User flow (web)

- **Series monitoring** (series page): `all`, `future`, `missing` or `none`. Auto-grab never runs for `none`. `all` and `missing` behave the same inside auto-grab; `missing_search` covers both.
- **Settings - Release matching - Automatic grabbing** (`/settings/matching`, admin): the **Dry run** toggle. With it on, every decision is written to the audit log as `auto_grab.dry_run_decision` and nothing is sent to the client.
- Results show up as downloads in Activity and as per-unit states on the series page (see [activity.md](activity.md)).

## How it works

Entry point: `server/auto-grab/run.ts:runAutoGrabForSeries`, called by `indexer_poll`, `series_release_search`, `missing_search` and the Suwayomi poll for a series that got at least one release upsert. Cycles for one series are serialized in the process: a call made while a cycle runs waits for it, then works from the stored state, so two callers never grab twice for the same target.

1. **Re-read the series.** The caller's row may be stale; a series now at `none` is skipped. `server/series/future-floor.ts:ensureFutureFloor` freezes the `future` floor if it is still unset.
2. **Load candidates.** Up to 500 non-Suwayomi releases by score, plus every Suwayomi release of the series. Drop releases inside their grab backoff, permanently rejected releases and releases of the interactive-only indexer kind. When Suwayomi is configured and no torrent client is, torrent releases are skipped entirely.
3. **Owned set.** Volume series: volume numbers with a library file attached to the volume. Chapter series: `server/db/chapter-ownership.ts:ownedChapterNumbers` (chapter files, volume files that contain the chapter, and the owned-through floor).
4. **Unowned targets** (`server/auto-grab/decide.ts:decideGrabs`): volume series `1..max` minus owned, where `max` is the largest of the provider total, the highest volume row and the highest volume a stored single-volume release covers (`wantedVolumeMax`; batch ranges do not extend it, and a single book never widens past one); chapter series every known chapter `numberSort` minus owned. Under `future`, targets at or below the floor are removed, so newer volumes above it stay wanted even when the provider total has not moved. No targets -> no decisions.
5. **Filters** shared by the decision and the fallback list:
   - `eligibleReleasesFor` (single-book guard): for an ebook, light novel or audiobook series with `totalVolumes <= 1`, drop batches with `targetHigh > 1` or with no range (trilogies, box sets).
   - `futureEligibleReleases`: under `future`, keep only releases whose whole range is above the floor (`targetLow > floor`).
6. **Decide.**
   - _Batch sweep_: batches (`targetKind = batch`) whose range covers every unowned target and that are not active or imported. With a known volume total, batches whose top is within the total win over ones that overshoot it; then by score. The winner yields one `batch-covers-all` decision.
   - _Per-target sweep_: otherwise, for each unowned target in ascending order, the highest-scored release covering it that was not already chosen, active or imported -> `best-per-target`.
7. **Grab** each decision (skipped in dry run):
   - If any target already has a download row in `queued`, `downloading`, `completed`, `importing` or `imported` for this series (volume series: only volume/batch releases count), the decision is skipped. An `imported` row counts only for a single-unit release: an imported batch or range never blocks, so a volume its pack lacked stays fillable, while an imported single release keeps blocking its own unit. Imported Suwayomi chapters never block.
   - Candidates (`candidatesFor`): the primary pick first, then every other release covering the same targets by score, minus active, imported, backed-off, rejected and already-attempted ones.
   - Try each with `grabRelease`. Success clears the release's failure state and writes `auto_grab.grabbed` (with `viaFallback` when it was not the first pick). `not-configured` ends the whole cycle quietly. `already-grabbed` counts as handled. Retryable codes (`download-link-failed`, `qbt-not-visible`, `qbt-add-failed`, `suwayomi-add-failed`, `malformed-link`, `not-found`, `orphaned`, `duplicate-grab`) move on to the next candidate; any other code stops the decision.
   - When every candidate failed: each tried release gets `recordGrabFailure` (backoff 5 min, 20 min, 1 h, 4 h, then 12 h per consecutive failure), and one `grab` failure notification is sent only on the primary release's first failure (never for `orphaned`/`not-found`).
8. **Suwayomi pass** (manga/comic with a confirmed link): after the torrent decisions, chapters that no eligible torrent release or in-flight download covers are fetched from the linked manga, at most `maxEnqueuePerSeriesPerCycle` per series and never past `maxConcurrentDownloads` active Suwayomi downloads (`server/auto-grab/suwayomi.ts:suwayomiChapterTargets`, `pickSuwayomiReleases`). Imported releases cover nothing here, so a chapter missing from an imported batch stays fillable. Same backoff and first-failure notification rules; an enqueue does not clear the backoff, an import does.

## Data

- Reads `series` (`monitoring`, `granularity`, `total_volumes`, `future_floor`, `owned_through_chapter`), `releases`, `downloads`, `library_files`, `volumes`, `chapters`, `suwayomi_links`, settings `auto-grab.config` (`{ dryRun }`) and the Suwayomi settings.
- Writes `releases.grab_failed_at` / `grab_attempts`, downloads via the grabber, audit events `auto_grab.grabbed` / `auto_grab.dry_run_decision`.

## Content-type differences

- **Manga** (volume or chapter series): volume series need a known `totalVolumes` to have targets; chapter series target the chapters synced from metadata. Suwayomi can fill chapters torrents don't cover.
- **Comic**: chapter (issue) series; targets are the known issues. Suwayomi applies as for manga.
- **Light novel, ebook, audiobook**: volume series. A single book (`totalVolumes <= 1`) is protected from multi-book packs; an unnumbered release for it is a whole-series batch `1..1` and is grabbable.
- The `future` floor counts volumes for volume series and chapters for chapter series.

## Edge cases and invariants

- One release is never grabbed twice in a cycle (`attempted` set), and a release with an active or imported download is never a candidate.
- A target with an in-flight download is never grabbed a second time by auto-grab.
- Range-less releases (unparsed titles with an unknown total, manual grabs) are never chosen by auto-grab; they can only be grabbed by hand.
- `future` never grabs a unit at or below the floor, and never grabs a batch that straddles it.
- A failed (for example stalled) torrent still blocks its identical torrent hash; auto-grab moves on to a different release for that target.
- Dry run also records Suwayomi decisions and never enqueues anything.

## Related

- [release-parsing-and-matching.md](release-parsing-and-matching.md), [search-and-grab.md](search-and-grab.md), [download-clients.md](download-clients.md)
- `docs/use.md` - "Watching a series for new releases"
