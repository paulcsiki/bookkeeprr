# Download import

## What it is

When a download finishes in a download client (qBittorrent, rTorrent or Suwayomi), bookkeeprr imports it: it works out which volume or chapter each file is, checks the content is readable, places the file in the library under the naming templates (hardlink, or copy across filesystems) and records it as a library file. This page is the handoff from acquisition into the library.

## User flow (web)

There is no import screen for downloads; it runs in the background. The user sees the download move through `completed` -> `importing` -> `imported` (or `failed` with an error) on `/activity`, an "imported" event in the activity feed, one summary notification per import (when enabled), and the new files on the series page.

## How it works

1. **Trigger.** The download watcher (`apps/web/src/server/jobs/kinds/qbt-watch.ts`) enqueues `import {downloadId}` when a download transitions to `completed`, unless an import job for it is already pending or running.
2. **Job** (`apps/web/src/server/jobs/kinds/import.ts:importDescriptor`, up to 3 attempts, 5x the default timeout). An in-process set prevents two attempts importing the same download at once. A download that is already `imported` is left alone (a re-run is a no-op); otherwise the job sets it to `importing` and calls the importer.
3. **Importer** (`apps/web/src/server/importer/index.ts:importDownload`):
   - Returns immediately when the download is already `imported`.
   - Loads release and series and the series' naming templates (`apps/web/src/server/db/settings/naming.ts:getAllNamingTemplates`).
   - Fetches the payload from the client: `getDownloadClient(client).fetchPayload(download)` returns `{ rootDir, files }`, `gone` or `not-ready`. `gone` is a no-op that restores the download to `imported` when files from this release are already in the library (an earlier run imported and cleanup removed the torrent), otherwise an error. `not-ready` (the client reports files the container cannot see yet, such as a move still running) is retried: the row goes back to `completed` with `error: "not-ready: ..."` and the watcher re-enqueues the import each tick for up to 30 minutes after completion.
   - **Routing** (`apps/web/src/server/importer/routing.ts:routeFilesWithExtract`). Outer `.zip`/`.rar`/`.7z` packs are extracted first with `7z` (`apps/web/src/server/importer/extract.ts`, binary from `BOOKKEEPRR_7Z_BIN`, default `7z`) into a temp folder that is removed when the import finishes; extracted files are health-checked and placed from that folder. An archive that holds no comic archives, ebooks or audio (only images) is not a pack: it is kept whole and imported as a comic archive. An archive that fails to extract is skipped. Then:
     - audiobook: every audio file (`m4b m4a mp3 aac flac ogg`) goes to volume 1;
     - ebook: every ebook file (`epub pdf mobi azw azw3`) goes to its parsed volume, falling back to the release's target or volume 1;
     - everything else: a single-target release routes each archive to that target; a batch routes each file by its own parsed volume/chapter within the release range; an open batch (no range, e.g. "Complete") accepts any parsed number. A chapter release always lands as chapter files, even in a volume-granularity series (bundling may pack them later).
     - Files that do not route are reported as skipped (`unmatched`).
   - **Health gate** (`apps/web/src/server/importer/health-check.ts:checkFiles`): every routed file is opened with the reader probers before anything is moved. Only a provably `bad` file (corrupt, wrong format for the content type, unknown format, missing) rejects; `inconclusive` (for example `7z` unavailable, MOBI/AZW3 which have no server parser, IO errors) never blocks. On a bad file the release is marked rejected (auto-grab skips it and looks for another), a `release.rejected` audit event is written and the whole import aborts with nothing placed. See [Library health](library-health.md).
   - **Target rows.** A volume target looks up the `volumes` row; in a volume-granularity series a missing row is created under the write lock. A chapter target must already exist, otherwise the file is skipped (`no-target-row`).
   - **Naming.** The series folder is `getLibraryDir(contentType)` + rendered `series_folder` (+ `volume_subfolder` when set, rendered for each file's target). The naming context (`apps/web/src/server/importer/place.ts:buildNamingContext`, shared with rename, re-route and volume bundling) fills the series titles, `{author}`, `{publisher}`, `{series_year}` (start year) and the group path from the series, and `{group}`/`{language}` from the release. The file name uses the `volume` template for volume targets (also for volumes routed out of a batch), the `batch` template for files of a chapter batch, otherwise `chapter`; `{chapter_range}` comes from the batch range.
   - **Placement** (`apps/web/src/server/importer/place.ts:placeFileAt`, `apps/web/src/server/importer/fs-ops.ts`): exclusive hardlink, or exclusive copy on `EXDEV`. A byte-identical file at the target is skipped (`idempotent-hash-match`) when it is already tracked, and gets its `library_files` row when it is not (an earlier run stopped between placing and tracking it); a different file gets a ` (1)`, ` (2)` ... suffix (up to 50). Files over 50 MB get a SHA-1 stored.
   - A `library_files` row is inserted per placed file with `source_release_id`.
   - When every routed file is already placed and tracked (a re-run), the download is marked `imported`. Otherwise zero files placed marks the download `failed` with a reason ("no importable files for <type>" or "import produced no files"). Otherwise `imported` with `imported_at`, plus an `imported` activity event.
   - The payload's cleanup hook always runs.
4. **After a successful import** (at least one file), best-effort and never failing the import: one summary notification, a library sync refresh ([Library sync](library-sync.md)), torrent removal when the cleanup policy is `after_import` ([Storage and housekeeping](storage-and-housekeeping.md)), cancellation of sibling downloads of the same series that now only cover owned targets (`apps/web/src/server/importer/cancel-redundant.ts`), and a `volume_bundle` run for volume-granularity series when Suwayomi is configured ([Volume bundling](volume-bundling.md)).
5. **Failure.** The error (with secrets redacted) is stored on the download, the download is `failed`, and a failure notification is sent.

## Data

- Reads: `downloads`, `releases`, `series`, `volumes`, `chapters`, naming settings `naming.<type>.<key>`, `library.contentTypePaths`, `library.mediaRoot`.
- Writes: `library_files` (`series_id`, `volume_id` or `chapter_id`, `path`, `size_bytes`, `hash_sha1`, `source_release_id`), `volumes` (auto-create), `downloads.status/error/imported_at`, `releases` (rejection), `activity_events`, `audit_events`.

## Content-type differences

| type                      | routed files                                                           | target                                                  |
| ------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------- |
| manga, comic, light novel | archives and ebook/audio extensions by release target or parsed number | volume or chapter per series granularity / release kind |
| ebook                     | `epub pdf mobi azw azw3` only                                          | parsed volume, else release target, else 1              |
| audiobook                 | audio files only                                                       | always volume 1 (all tracks of one book)                |

The health gate's accepted reader kinds: manga/comic = comics archives; light novel/ebook = text or comics archives; audiobook = audio.

## Edge cases and invariants

- Nothing is placed when any routed file is provably bad; inconclusive checks never block.
- `library_files.path` is unique; placement never overwrites an existing file.
- Files are linked or copied, never moved: the download client keeps seeding the original.
- The reader serves library files under the media root or any per-type library folder, so a library folder on its own mount works.

## Related

- [Library health](library-health.md), [Naming and rename](naming-and-rename.md), [Volume bundling](volume-bundling.md), [Library sync](library-sync.md), [Storage and housekeeping](storage-and-housekeeping.md)
- Operator guide: [docs/use.md - Configuring qBittorrent](../../use.md#configuring-qbittorrent)
