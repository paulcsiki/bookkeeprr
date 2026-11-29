# Storage and housekeeping

## What it is

Storage settings decide where each content type's library lives, which torrent-client category each type uses, what happens to torrents after import, and whether cover images are cached on disk. Housekeeping is the nightly maintenance job: job history, database backups, old releases, sessions, audit/log retention, torrent cleanup and monitoring reconciliation.

## User flow (web)

- **Settings > Storage** (`/settings/storage`, admin): per content type a library folder and a qBittorrent category (empty = fallback shown as placeholder); an "After import" card with the torrent cleanup policy (Never, After import, Seed ratio, Seed time; ratio or minutes; delete files toggle); an image cache card (on/off, folder).
- **Settings > Housekeeping** (`/settings/housekeeping`, admin): job retention, backup retention, release retention and audit/log retention, each saved separately.

## How it works

### Paths

- `apps/web/src/server/content-type/paths.ts`:
  - `getMediaRoot()`: `BOOKKEEPRR_MEDIA_ROOT` env, else the `library.mediaRoot` setting, else `/media`.
  - `getLibraryDir(type)`: the per-type `libraryRoot` override, else `<mediaRoot>/<subdir>` with subdirs manga/comic -> `comics`, light novel/ebook -> `books`, audiobook -> `audiobooks`.
  - `getQbtCategory(type)`: the per-type override, else `bookkeeprr-<type>` (used as the rTorrent label too).
  - `getAllLibraryRoots()`: deduped effective library folders.
- `GET|PUT /api/settings/storage` (admin, both verbs): `{ contentTypePaths, torrentCleanup, imageCache }`; PUT validates the shapes (a non-empty `libraryRoot` must be an absolute path, else 422) and is audited. `imageCache` is optional on PUT for older clients.

### Torrent cleanup

- `after_import`: right after an import that placed at least one file, the torrent is removed from the active torrent client (optionally with its files) and the download marked detached (`apps/web/src/server/jobs/kinds/import.ts:maybeCleanupAfterImport`). Failures only log.
- `after_ratio` / `after_seed_time`: the nightly housekeeping pass lists imported downloads of the active torrent client, groups them by category, and removes torrents whose ratio (or seeding time, falling back to time since import) meets the threshold.
- Library files are hardlinks or copies, so removing torrent files never touches the library.

### Housekeeping job

`apps/web/src/server/jobs/kinds/housekeeping.ts`, scheduled daily at 03:00. Each step is isolated; errors are collected in the result.

1. Purge terminal jobs older than `terminalDays` (default 30) and errored jobs older than `errorDays` (default 90).
2. Create today's SQLite backup `<config>/backups/bookkeeprr-YYYY-MM-DD.db` if missing.
3. Keep the newest `daily` backups (default 14) plus `monthlyDay1` first-of-month backups (default 12); delete the rest.
4. Prune releases older than `olderThanDays` (default 90) beyond `keepPerSeries` (default 30) that were never downloaded.
5. Prune expired sessions and expired OAuth rows.
6. Prune audit events (default 30 days) and rotated log files (default 7 days).
7. Ratio / seed-time torrent cleanup.
8. Reconcile monitoring: `future` becomes `none` for finished or single-book series.

Settings PATCH routes (admin): `/api/settings/housekeeping/{jobs,backups,releases,visibility}`; `GET /api/settings/housekeeping` returns all of them.

### Image cache

See [Images](images.md). Default off; folder defaults to `<config>/cache/images`.

## Data

- Settings: `library.mediaRoot`, `library.contentTypePaths`, `library.torrentCleanup`, `library.imageCache`, `housekeeping.job_retention_days`, `housekeeping.backup_retention`, `housekeeping.release_retention`, `housekeeping.visibility_retention`.
- Tables touched by housekeeping: `jobs`, `releases`, `sessions`, OAuth tables, `audit_events`, `downloads`, `series`.

## Content-type differences

Manga and comic share `comics`, light novel and ebook share `books` by default; each type can be pointed elsewhere independently.

## Edge cases and invariants

- Changing a library folder does not move existing files; new imports go to the new folder.
- Torrent cleanup applies only to torrent clients (not Suwayomi) and only to the active client's downloads.

## Related

- [Download import](download-import.md), [Images](images.md)
- Operator guide: [docs/use.md - Backups + restore](../../use.md#backups--restore)
- API reference: [docs/api.md](../../api.md) (Storage, Housekeeping settings sections)
