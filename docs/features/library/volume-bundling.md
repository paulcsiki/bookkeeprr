# Volume bundling

## What it is

Series tracked by volume can receive chapter downloads from Suwayomi. Once every chapter mapped to a volume is downloaded, bookkeeprr packs them into one volume CBZ and removes the loose chapter files, carrying reading progress over. When a volume file already exists, chapter files that it makes redundant are removed instead.

## User flow (web)

Fully automatic. The user sees loose chapter files on a volume-granularity series turn into a single volume file, a `library.volume_bundled` audit event, and reading progress continuing on the volume.

## How it works

- Enqueue: `apps/web/src/server/jobs/kinds/volume-bundle.ts:safeEnqueueVolumeBundle` after a successful import into a volume-granularity series, only when Suwayomi is configured, deduped against a pending run. The scheduler drains `volume_bundle` jobs every minute (3 attempts, 10x default timeout).
- Core: `apps/web/src/server/bundling/volume-bundle.ts:bundleCompleteVolumes` (one run per series at a time in-process). Per volume with mapped chapters:
  - Only chapter files imported from Suwayomi qualify (source release on the Suwayomi indexer, or downloaded by the Suwayomi client). User-placed, scanned and torrent chapter files are never touched.
  - Volume file exists: if it is on disk and non-empty, delete the qualifying chapter files (for a bookkeeprr-bundled volume, only chapters it actually contains), dropping their progress rows.
  - No volume file, any non-Suwayomi chapter file in the volume, a mapped chapter without a file, or a non-CBZ/ZIP chapter file: skip.
  - Otherwise bundle: extract each chapter (lowest file id per chapter) into a staging dir under the downloads root (`bundle-staging`), rejecting unsafe entry paths and symlinks, rename pages so they sort chapter-then-page, pack with `7z a -tzip -mx=0`, then `apps/web/src/server/importer/place.ts:placeVolumeFile` places it with the `volume` template (never treating an identical file as already present).
  - In the same write-locked transaction as the new `library_files` row: re-check that no other volume file appeared, all chapter rows still exist and the chapter mapping is unchanged; store `bundled_chapter_ids_json`; carry progress per user (every mapped chapter read -> volume finished; otherwise land on the first unread chapter's page, inside it if started); delete the chapter rows. Only after commit are the chapter files unlinked. Staging is always removed.
- After a run that packed at least one volume, the media servers are asked to rescan (see [Library sync](library-sync.md)).

## Data

- Reads `chapters.volume_id`, `library_files`, `releases`, `indexers`, `downloads`, `chapter_read`. Writes `library_files` (insert volume, delete chapters), `reading_progress`, `audit_events`.

## Content-type differences

Applies to volume-granularity series fed by Suwayomi, which in practice means manga and comics (Suwayomi links are limited to those types).

## Edge cases and invariants

- No chapter file leaves disk before the volume file and its row are committed.
- Any failure before the commit leaves chapter files and rows untouched; the next volume still runs.
- `chapter_read` rows are kept.

## Related

- [Suwayomi](suwayomi.md), [Download import](download-import.md), [Reader](reader.md)
