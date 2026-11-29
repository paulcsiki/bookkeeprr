# Naming, rename and re-route

## What it is

Per-content-type naming templates decide where library files live and what they are called. Rename applies the current templates to one series or the whole library; re-route moves a single misrouted file to another series/volume/chapter.

## User flow (web)

- **Settings > Naming** (`/settings/naming`, admin): one tab per content type with five templates: series folder, volume subfolder (empty = no subfolder), volume file, chapter file, batch file. A token palette and live preview show the rendered path under the library folder, rendered for a sample release of that tab's content type (`namingSampleFor` in `packages/logic/src/naming/samples.ts`, shared with the mobile app: a `.cbz` manga or comic, an `.epub` light novel or ebook, an `.m4b` audiobook). Saving validates every template.
- **Series page > Rename** (admin): `RenameDialog` loads the plan (folder current -> proposed, then each file current -> proposed) and **Rename** applies it; a success toast says how many files were renamed ("Renamed 3 files") and a warning toast reports files that could not be moved.
- **Library > Rename all** (admin, also deep-linkable with `?action=rename-all`): dry-run preview of every series with changes, then Apply enqueues a background job (progress in Activity).
- **Re-route** (admin): on the series page each owned file has a Re-route action (`RerouteSheet`): search the whole library for the destination series, pick the unit (only the kinds that series can hold: volume or chapter for manga and light novels, trade or issue for comics, book for ebooks, part for audiobooks), enter the number, confirm. A unit with several files lists them with checkboxes and moves them one by one; a failure does not stop the rest, the toast reads "Moved 2 of 3" and the page refreshes either way, and files that already moved are skipped when you run it again. Audiobook parts with several tracks are named "Title - NN.mp3" so they play in order: the source track number is kept when it is unique, otherwise (multi-disc sources, or a part that already holds files) tracks are numbered in playback order (disc folder, then track) after the files already there. An unnumbered file already in the part ("Title.mp3") stays as is and plays first. Move the tracks in source order. Other files that render to the same name are kept apart with a numbered suffix ("Title (1).pdf"). A refused move reads as a sentence ("A file is already at that spot.", "The file is already there.", "Books and audiobooks have no chapters.").

## How it works

### Templates

- Engine: `packages/logic/src/naming/engine.ts` (`render`, `validateTemplate`), re-exported by `apps/web/src/server/naming/engine.ts`. Defaults and keys: `packages/logic/src/naming/defaults.ts`; tokens and formatters: `packages/logic/src/naming/tokens.ts`.
- Tokens: `series_title` (English, else romaji, else native), `series_title_english`, `series_title_romaji`, `series_title_native`, `series_year`, `anilist_id`, `volume`, `chapter`, `chapter_range`, `group`, `language`, `ext`, `publisher`, `author`, `group_path`.
- Formatters: `{token:000}` zero-pads numeric values, `lower`, `upper`, `dotted` (spaces to dots), `sane`. Every token value is sanitized (path-illegal characters `<>:"/\|?*` and control characters become spaces, trailing dots/spaces dropped) except `group_path`, whose segments are sanitized individually and joined with `/` (`{group_path:sane}` is rejected).
- After substitution, empty `[]` and `()` pairs disappear, whitespace collapses, and stray slashes from an empty `{group_path}` are removed.
- Validation per key (`apps/web/src/app/api/settings/naming/route.ts`): folder keys (`series_folder`, `volume_subfolder`) may not use `volume`, `chapter`, `chapter_range`, `ext`, `group`; `volume` may not use `chapter`, `chapter_range`, `group_path`; `chapter` may not use `volume`, `chapter_range`, `group_path`; `batch` may not use `volume`, `chapter`, `group_path`. Unknown tokens are rejected with a position.
- `GET /api/settings/naming?contentType=` returns the templates (default `manga`); `PUT` (admin) validates and saves, audited as `settings.update` with the changed fields.

Default templates:

| type        | series folder                                             | volume file                                     |
| ----------- | --------------------------------------------------------- | ----------------------------------------------- |
| manga       | `{group_path}/{series_title}`                             | `{series_title} - v{volume:00} [{group}].{ext}` |
| comic       | `{group_path}/{publisher}/{series_title} ({series_year})` | `{series_title} v{volume:00} [{group}].{ext}`   |
| light novel | `{group_path}/{author}/{series_title} Light Novel`        | `{series_title} - v{volume:00} [{group}].{ext}` |
| ebook       | `{group_path}/{author}/{series_title}`                    | `{series_title} - v{volume:00} [{group}].{ext}` |
| audiobook   | `{group_path}/{author}/{series_title}`                    | `{series_title}.{ext}`                          |

Chapter and batch templates follow the same pattern (`c{chapter:000}` / `c{chapter_range}` for manga-like types, `#` for comics, `chapter {chapter}` / `chapters {chapter_range}` for audiobooks). The volume subfolder is empty by default.

### Rename (one series)

- `GET /api/series/{id}/rename` returns the plan; `POST` applies it (admin; audited `series.rename`). Code: `apps/web/src/server/importer/rename.ts` (`computeRenamePlan`, `applyRenamePlan`).
- Plan: proposed folder = library folder + rendered `series_folder`; current folder = the common parent of the series' files (one level up when a volume subfolder is configured, `apps/web/src/server/importer/series-dir.ts:deriveCurrentSeriesDir`), or `series.root_path` without files. Each file linked to a volume or chapter gets a proposed path rendered with the same naming context the importer uses (series fields plus `{group}`/`{language}` from the file's source release, when it has one); files with neither are left alone. A freshly imported file therefore needs no rename.
- Apply:
  1. If the folder changes, the current folder exists, the proposed one does not, and the current folder belongs to this series alone (no tracked file of another series inside it, and it is not the media root, a library folder or a parent of one), the folder is renamed in one step (untracked extras move with it) and tracked paths are rewritten. Otherwise each file moves individually, so a folder shared with other series keeps their files in place.
  2. Per file: missing source -> error; existing destination that is the same inode -> only the row is updated; a different existing destination -> error "destination exists"; else move it (rename, or copy then delete across filesystems) and update the row, then remove emptied folders up to the new series folder.
  3. Remove the emptied old folder chain and set `series.root_path` to the proposed folder.
  4. When a file or the folder moved, ask the media servers to rescan (see [Library sync](library-sync.md)).
- File ids do not change, so reading progress and bookmarks survive a rename.

### Rename prompt after a change

- Changes that alter where files belong report how many tracked files a rename would now move, as `misplacedFiles` (`apps/web/src/server/importer/misplaced.ts:countMisplacedFiles`, the sum of each series' rename plan): `PATCH /api/series/{id}` when a title or the group changed, `PATCH /api/library/groups/{id}` over the group's whole subtree, and `PUT /api/settings/naming` over every series of the content type.
- The web shows a "Rename files" toast (`apps/web/src/components/library/rename-prompt.ts`) when the count is above zero: a series change opens that series' rename preview (`/library/{id}?action=rename`), a group or template change opens the Rename all preview (`/library?action=rename-all`). Nothing moves without confirming the preview.

### Rename all

- `GET /api/library/rename-all` (admin): dry-run over every series, returning only series with changes and a total change count (a series whose plan fails is omitted).
- `POST /api/library/rename-all` (admin, audited `library.rename-all`): enqueues `library_rename_all` (`apps/web/src/server/jobs/kinds/library-rename-all.ts`, 30 minute timeout), which applies each series in turn; a failing series is recorded and the run continues; at the end the media servers rescan once per content type that changed. Result: series processed/changed, files renamed, errors. While one is pending or running, a second `POST` returns 409 with `existingJobId`.

### Re-route

- `POST /api/library-files/{id}/reroute {seriesId, volumeNumber | chapterNumber}` (admin, audited `library_file.reroute`): `apps/web/src/server/importer/reroute.ts:rerouteLibraryFile`. Renders the target series' folder, volume subfolder (when set) and volume/chapter template under its library folder with the same naming context as import and rename (`{group}` from the file's source release), refuses a different file at the destination (409 `destination-exists`; a sibling already tracked in the same target volume or chapter, such as another audiobook track, is suffixed instead, as the importer does), a tracked file missing from disk (404 `source-missing`), a move onto itself (409 `same-destination`) and a chapter target in an ebook or audiobook series (400 `unit-not-allowed`), moves the file (copy then delete when the target library folder is on another filesystem), creates the target volume or chapter row when missing (only after the move, so a failed move leaves nothing behind) and rewrites the row's series, volume/chapter and path, then asks the media servers of both series' content types to rescan. 404 for unknown file or series.

## Data

- Settings `naming.<contentType>.<key>`; `library_files.path/series_id/volume_id/chapter_id`; `series.root_path`; `volumes`, `chapters` (re-route may create).

## Content-type differences

- Defaults differ per type (table above). Comics use publisher and year in the folder; light novels, ebooks and audiobooks nest under the author; audiobook files are named after the title only (all tracks of a book share one volume, so tracks rely on suffixing when the volume template has no distinguishing token).

## Edge cases and invariants

- The importer, volume bundling, rename and re-route all render the same templates; a rename right after an import is expected to be a no-op.
- Placement and rename never overwrite a different existing file.
- Renames move files within the filesystem (`rename`); moving across mounts is not supported.

## Related

- [Download import](download-import.md), [Library view and groups](library-view-and-groups.md), [Importing existing files](importing-existing-files.md)
- Operator guide: [docs/use.md - Naming templates](../../use.md#naming-templates), [Re-routing a misrouted file](../../use.md#re-routing-a-misrouted-file)
- API reference: [docs/api.md - Library files](../../api.md#library-files)
