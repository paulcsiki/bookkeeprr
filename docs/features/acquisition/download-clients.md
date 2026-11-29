# Download clients, watching and the import handoff

## What it is

A download client fetches the bytes for a grabbed release. bookkeeprr supports one active torrent client at a time (qBittorrent or rTorrent) plus Suwayomi for manga and comic chapters. Background jobs watch every in-flight download, fail stalled or vanished ones, adopt torrents a user added to the client by hand, and enqueue the import when a download completes.

## User flow (web)

- **Settings - Download clients** (`/settings/download-clients`; `/settings/qbittorrent` redirects to its torrent client card):
  - **Torrent client** card: a client picker (None / qBittorrent / rTorrent), the chosen client's connection (qBittorrent host, port, HTTPS, username, password; rTorrent XML-RPC URL, username, password), the download folder (as the client sees it; empty uses the client's default) and Test connection. Admins get an automatic check of the saved connection. A blank password keeps the stored one while the endpoint is unchanged.
  - Switching clients follows the server's refusals: while the old client still has downloads in flight the save is blocked with the count; when it still holds imported torrents, a confirmation lists how many will be removed from the old client, with an "Also delete their downloaded data" option, and saving again sends `confirmClearOld` (and `deleteOldData`).
  - **Path mappings** card: the list of client path -> bookkeeprr path mappings (add, remove) and **Test path**, which shows where a client-reported path lands and whether it exists (using the unsaved mappings).
  - The Suwayomi card (admins).
  - Members see the torrent client card read-only, without tests.
- The settings live in the `torrent.client` setting behind `GET`/`PUT /api/settings/torrent-client` (admin), `POST /api/torrent-client/test` and `POST /api/torrent-client/test-path`. Copy across the app says "torrent client" rather than naming one client; client names come from `lib/torrent-client-label.ts:TORRENT_CLIENT_LABEL`.
- With no torrent client configured, grabs answer 503 with a hint to `/settings/download-clients`, and the watcher and adopter skip quietly.

## How it works

### Client abstraction

- `server/torrent-clients/index.ts:getTorrentClient` returns the active, configured client (`kind` set and its block filled) or null. Both clients implement `TorrentClient`: `test`, `add` (into a category/label, into the download dir when set), `listByCategory`, `listByHashes`, `files`, `pause`, `resume`, `pauseAll`, `remove`, `mapPath`.
- **qBittorrent** (`server/torrent-clients/qbittorrent.ts:mapQbtState`): progress 1 is always `completed` (covers web-seed torrents reporting `error`), `error`/`missingFiles` are `failed`, upload-side states are `completed`, `pausedDL`/`stoppedDL` are `paused`, every other state is `downloading`.
- **rTorrent** (`server/integrations/rtorrent/client.ts:mapRtorrentStatus`): metadata placeholders are `downloading` (or `failed` on a failure message), complete or fully downloaded is `completed`, a failure message is `failed`, stopped or not active is `paused`, else `downloading`.
- **Path mapping** (`server/torrent-clients/path-mapping.ts`): rewrites the client's paths to the container's view; the importer uses it to find files.
- **Settings view**: `server/db/settings/qbt.ts:qbtConnectionSetting` is a view over the qBittorrent block of `torrent.client`. Saving it never changes an existing active kind; on a fresh install a configured qBittorrent block makes qBittorrent active.
- **Switching** (`server/torrent-clients/switch.ts:saveTorrentClientSettings`): changing the active kind is refused (409 `active`) while the old client has downloads in `queued`/`downloading`/`completed`/`importing`, and needs `confirmClearOld` (409 `leftovers`) when the old client still holds imported torrents. On confirm those torrents are removed from the old client (with data only when `deleteOldData`) and every imported row of the old client is marked detached. Blank or masked passwords keep the stored one only while that client's endpoint is unchanged.
- `server/download-clients/index.ts:getDownloadClient` wraps each client kind (`qbittorrent`, `rtorrent`, `suwayomi`) in the watcher interface: `isConfigured`, `poll`, `remove`, `fetchPayload`. Only the instance matching the active torrent kind reports configured, so rows of a previous client are left alone.

### Watching - `qbt_watch` every 2 minutes (`server/jobs/kinds/qbt-watch.ts`)

For every download in `queued`/`downloading`/`completed`/`importing`, grouped by client (one client failing never blocks the others), `applyClientStatus`:

- **Missing** from the client: ignored for 10 minutes after the add, then `failed` with `torrent missing from <client>` (or `chapter missing from suwayomi queue`).
- **Stall**: a row `downloading` that the client also reports downloading, with no byte progress and zero speed for the **Stalled download timeout** (Settings - Release matching, `stallTimeoutMinutes` in `GET|PATCH /api/settings/auto-grab`, default 30 minutes, minimum 5; Suwayomi uses a fixed 15 minutes), is `failed` with `stalled-<n>m` and removed from the client. Each torrent stall is counted on the release (`releases.stall_count`). The first stall keeps the partial data, so a re-add of the same release can resume it; the second stall rejects the release (it is never grabbed again) and removes the data too. A paused item, or one the client holds without transferring (qBittorrent `queuedDL`, `checkingDL`, `checkingResumeData`, `allocating`, `moving`), keeps restarting its stall clock and is never stalled; the window starts once the client actually tries to download.
- **Status change**: the row takes the client status; entering `failed` records the client's state (`qbt-state:<state>` / `rtorrent-state:<state>`), which the Failed tab groups as a client error (`client_failed`).
- **Completed**: the transition enqueues one `import` job (skipped when one is pending or running) and kicks the import runner immediately. A `completed` row whose import found the files not ready yet (`not-ready:`) is re-enqueued each tick.

### Adopting - `qbt_adopt` every 2 minutes (`server/jobs/kinds/qbt-adopt.ts`)

For each content type with series, list the active client's category and, for every torrent no download row tracks, title-match its name against that content type's series (`titleMatches`). Exactly one match: create a release under the Manual indexer (guid = info-hash, parsed + refined target) and a download row (`completed` -> import enqueued, `failed`, else `downloading`). Zero or several matches: left alone. Monitoring mode is not consulted. Torrents on the adopt ignore list (`server/downloads/adopt-ignore.ts`: rows the user cleared while the torrent stayed in the client, via history clear, remove without files, or deleting an indexer) count as tracked and are never adopted; an entry is dropped once the client no longer holds that torrent (checked only when every category listed successfully).

### Handoff to the importer

- Contract: a `downloads` row in `completed` plus an `import` job `{ downloadId }`. The import job (`server/jobs/kinds/import.ts`) sets the row to `importing`, resolves the series through `downloads.release_id -> releases.series_id` at import time, asks the client for the payload (`fetchPayload`: `ready` with the mapped root + files, `not-ready` when the mapped path is not visible yet, `gone` when the client no longer has it), and moves the row to `imported` or `failed`. Not-ready imports keep retrying for up to 30 minutes after completion.
- After a successful import: optional `after_import` torrent removal (the default cleanup policy is `never`, so torrents keep seeding in their category), cancellation of sibling downloads whose release now covers only owned units, and a `volume_bundle` run for volume series. Details live with the importer.

### Suwayomi

Suwayomi downloads are tracked like torrents with ref `suwayomi:<mangaId>:<chapterId>`, client `suwayomi`, a 15 minute stall window and progress stored by the watcher. See the Suwayomi section of `docs/use.md`.

## Data

- Setting `torrent.client`: `{ kind: 'qbittorrent' | 'rtorrent' | null, qbittorrent: { host, port, username, password, useHttps }, rtorrent: { url, username, password }, downloadDir, pathMappings }` (a legacy `qbt.connection` row is migrated on read).
- Per-content-type category: the content-type paths setting `qbtCategory`, default `bookkeeprr-<contentType>`.
- `downloads`: `status` in `queued`, `downloading`, `completed`, `importing`, `imported`, `failed`, `superseded`; `client`, `client_ref` (unique per client), `progress`, `bytes_downloaded`, `last_progress_at`, `added_at`, `completed_at`, `imported_at`, `error`, `detached_at`.

## Content-type differences

- Each content type has its own category/label, so the watcher, adopter and importer find a torrent by the category of its series' content type.
- Adoption only considers series of the category's content type.
- Suwayomi applies to manga and comic only.

## Edge cases and invariants

- Only the active torrent client is ever polled, added to or asked for live stats; rows of a previous client keep their stored progress.
- An unreachable client leaves its rows untouched for that tick (the error is reported in the job result).
- A download is imported at most once at a time: the watcher dedups enqueues and the import job holds an in-process guard per download.
- Credentials and URL userinfo never reach error text shown to members (`redactSecrets`, host userinfo stripped on read).

## Related

- [search-and-grab.md](search-and-grab.md), [activity.md](activity.md), [auto-grab.md](auto-grab.md)
- `docs/use.md` - "Configuring qBittorrent", Suwayomi; `docs/api.md` - "Releases & downloads", settings endpoints
