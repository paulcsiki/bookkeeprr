# Activity, failures and per-unit acquisition state

## What it is

Activity is the download feed: every grab's download row with live progress from the client, grouped failures with one-click re-search, and per-download controls (pause, resume, cancel, clear). The series page shows the same data per volume or chapter (owned, importing, downloading, queued, searching, missing, upcoming, unmonitored).

## User flow (web)

- **`/activity`** (every signed-in user): header subtitle `<n> active · <n> queued` and an aggregate speed strip while anything is in flight; tabs **All / Active / Done / Failed** with counts; `?series=<id>` narrows the feed to one series (a chip clears it). The list refreshes every 10 seconds.
  - Controls are shown to admins only (the role comes from `GET /api/auth/me`; nothing shows until it is known). Members see the same feed, banner and groups without any buttons.
  - Active rows (`queued`, `downloading`): Pause / Resume (torrents only) and Cancel. The speed strip has **Pause all** and **Clear history**.
  - Failed rows: Re-search (retry) and Clear; the Failed tab groups rows by failure kind with a per-kind "retry all"; the toolbar has **Retry all failed** and **Clear failed (n)**. A failure banner summarises failures above the list.
  - Done rows (`completed`, `imported`, `superseded`): Clear for `superseded` only; a `completed` row is still waiting for its import and offers no Clear.
  - Empty states: "All caught up" with "Nothing is downloading and nothing has failed." (no rows), "No downloads for this series", "No active downloads" (with Add a series / Discover actions).
- **Series page**: per-unit tiles from `GET /api/series/[id]/acquisition`, refreshed after a grab.
- The navigation badge reads `GET /api/downloads/counts`.

## How it works

### Feed - `app/api/downloads/route.ts`

- Up to 200 most recent download rows (by `added_at`), filtered by `seriesId` before the cap, joined to release, indexer and series (cover routed through the `/api/img` proxy).
- Live stats come from the active torrent client only (`server/downloads/live-torrents.ts:fetchLiveTorrents`) for active rows that belong to it; `clients.torrent.state` reports `ok`, `idle`, `unreachable` or `not-configured` so clients can flag stale progress. Rows of a previous client and Suwayomi rows show the progress the watcher stored.
- Each row carries `status`, `error`, `errorKind` (failed rows only, from `@bookkeeprr/logic:failureKind`), `progress`, `downloadSpeed`, `eta`, `seeds`, `sizeBytes`, `paused`, the release (with indexer name/kind; Manual rows are badged) and the series. `qbtHash` is a deprecated alias of `clientRef` kept for the mobile app.

### Failure kinds - `packages/logic/src/failure-kind.ts:failureKind`

| Kind              | Error text                                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `stalled`         | `stalled-<n>m` (watcher stall)                                                                                                               |
| `health_rejected` | `health check rejected release: ...` (importer health check)                                                                                 |
| `missing`         | `... missing from ...` (the client lost it)                                                                                                  |
| `client_failed`   | `suwayomi ...`, `malformed suwayomi ref`, `<client>-failed`, a torrent client's failed state (`qbt-state:<state>`, `rtorrent-state:<state>`) |
| `other`           | anything else                                                                                                                                |

### Controls (all admin-only on the server)

- `POST /api/downloads/[hash]/pause|resume` - pause or resume one torrent in the active client.
- `POST /api/downloads/pause-all` - pause every torrent in the per-content-type categories.
- `DELETE /api/downloads/[hash]` - remove from the owning client (with files unless `?deleteFiles=false`, which leaves the torrent in the client) and delete the row. Both steps are best-effort; a detached row only has its row cleared. A torrent left in the client is put on the adopt ignore list so it is not tracked again.
- `DELETE /api/downloads/history` - delete every `imported` and `failed` row; `completed` rows (still waiting for their import) and active rows stay. The client is not touched; the cleared torrents go on the adopt ignore list.
- `POST /api/downloads/[hash]/retry` and `POST /api/downloads/retry-failed` (`server/downloads/retry.ts:retryFailedDownload`): the row is claimed atomically `failed -> superseded`. A health-rejected release is permanently rejected and removed from its client with its files; anything else (including a stall, whose release the watcher rejects only on its second stall) is removed without files, and its grab backoff is cleared unless the release is already rejected, in which case the response reports `rejected: true`. Then one `series_release_search` is queued per series unless the series is unmonitored or a search is already pending. A re-grab of the identical torrent or chapter reuses the superseded row. Bulk retry queues one search per distinct series and never leaves a superseded row without its search.

Audit events: `download.retry`, `download.retry_bulk`, `download.delete`, `download.history_clear`.

### Per-unit state - `server/acquisition/series-acquisition.ts:getSeriesAcquisition`

Units are the series' volumes (volume series; owned = a volume file, chapter files do not count) or chapters (chapter series; owned by the Chapters tab rule including bundles and the owned-through floor). For each unowned unit, the best live download covering it (`queued`, `downloading`, `completed`, `importing`; importing beats downloading beats queued, then newest) gives its state, release title, progress, speed and ETA. Otherwise: `upcoming` when the unit's release date is in the future, `unmonitored` under `none` or at/below the `future` floor, `searching` while a `series_release_search` is pending or running, else `missing`. A chapter download marks its parent volume in a volume series; a volume or volume-range download marks the chapters of those volumes in a chapter series. A live series-wide grab (a batch with no range) sets `unitTargeting: 'series'` and counts in `seriesDownloads`. The route requires a signed-in user and is never cached.

## Data

- Reads `downloads`, `releases`, `indexers`, `series`, `suwayomi_links`, `volumes`, `chapters`, `library_files`, `jobs` (pending/running per series).
- Retry writes `downloads.status`, `releases.rejected_at` / backoff columns and enqueues jobs.

## Content-type differences

- Suwayomi rows (manga/comic) have no pause/resume; Cancel removes the chapter from Suwayomi's queue; their stall window is 15 minutes and a stalled chapter is never rejected on retry.
- Per-unit tiles are volumes for volume series (most manga, light novels, ebooks, audiobooks) and chapters/issues for chapter series (comics, chapter-tracked manga).

## Edge cases and invariants

- Retry acts once per row even under concurrent clicks (atomic claim); a non-failed row answers 409.
- A row detached by a client switch is never sent to a client again.
- Live stats failures never break the feed; the stored state is shown instead.
- The feed shows at most 200 rows; use `?seriesId=` to see an older series' history.

## Related

- [download-clients.md](download-clients.md), [search-and-grab.md](search-and-grab.md), [auto-grab.md](auto-grab.md)
- `docs/api.md` - "Releases & downloads", `GET /api/series/[id]/acquisition`
