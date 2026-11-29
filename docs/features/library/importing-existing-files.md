# Importing existing files

## What it is

**Library import** (`/library/import`, admin only) brings files that are already on disk into the library without downloading them. It finds files bookkeeprr does not track yet, in the configured library folders or in any folder you point it at, suggests a series for each title (an existing library series or a metadata match for its content type), and adopts them when you confirm. Files are tracked in place: nothing is moved or renamed (a later rename can conform them to the naming templates). It handles every content type: manga, comics, light novels, ebooks and audiobooks.

Settings > Library > **Import from disk** (`/settings/library/scan`) points to this page; there is one import flow.

## User flow (web)

- Members are redirected to `/library`.
- The page opens with a scan of the library folders (`POST /api/library/import/scan`, "Scanning library folders..."). A folder box above the grid scans any absolute folder instead (`{ "path": "/downloads/old" }`; 400 when it is relative or not a readable folder). With nothing found the page says so for the library folders or the chosen folder.
- **New series go to**: a library group (or the library root) for every series this import creates. Existing series keep their group.
- **Mirror folders as groups** (off by default): subfolders between the scanned folder and each series folder become nested groups under that group, created when missing (`<folder>/Shonen/Akira` lands in a `Shonen` group). Off puts every new series straight into the chosen group.
- Each row shows the detected title, its path, content type, a monitor toggle, a quality profile and the match: either "add to <series>" (an existing library series matched by title) or the best metadata candidate with alternatives. A per-row search (3+ characters) queries `/api/discover/search` scoped to the row's content type and keeps the sources the import accepts (OpenLibrary, Google Books, iTunes, AniList, ComicVine). Bulk controls set monitor, content type and quality profile for the checked rows.
- **Import** sends the checked rows to `POST /api/library/import`. A success toast reports imported files and series touched; a warning toast lists each skipped row with its reason (for example "a manga needs an AniList or ComicVine match"). The scan then reloads.

## How it works

- Scan: `apps/web/src/server/importer/import-scan.ts:scanLibraryRootsForImport`. Without a folder it walks each distinct library folder once (types sharing a folder, e.g. manga+comic or ebook+light novel, are walked once under the first type). With a folder it walks that folder and detects the content type per folder from the extensions (archives: manga, documents: ebook, audio: audiobook; the row's type can be changed). Symlinks, dot folders and `@eaDir` are skipped; already-tracked paths (`listAllLibraryFilePaths`) are never offered. File extensions come from the shared table in `apps/web/src/server/scanner/formats.ts:isMediaFileFor` (manga/comic: cbz, cbr, zip, rar, 7z, epub, pdf; ebook/light novel: epub, mobi, pdf, azw, azw3; audiobook: m4b, m4a, mp3, aac, flac, ogg).
  - ebook / light novel: one item per file, wherever it sits (so `Author/Title/book.epub` works).
  - manga / comic / audiobook: one item per folder that holds media files. Volume folders inside a series folder ("Vol 01", "Volume 3", "v02") roll up into the series folder, and audiobook disc folders ("CD1", "Disc 2", "Part 3") into the book folder, so `Series/Vol 01/...`, `Publisher/Series (Year)/...` and `Author/Title/...` layouts give one item per title. An audiobook folder nested below the root reads as "Author - Title".
  - Loose files directly in a root are one item each. The exception is a folder you chose to scan that is itself one book (several audiobook tracks, no m4b/m4a) or one series (comic or manga volumes sharing a title): it becomes one item named after the folder.
  - Titles are cleaned from the name (separators to spaces, a trailing ` - v02...` or ` v02` removed).
- Ownership filter and local match: `apps/web/src/server/importer/owned-check.ts`. `isScanItemAlreadyOwned` hides an item whose parsed volume (default 1) is already owned by a title-matching series in the same storage folder family; `matchExistingSeries` offers "add to <series>" at the parsed volume. Author is not required (file names rarely carry it). Manga and comic folder items are decided per file instead (`withoutOwnedFiles`): each file's volume is parsed from its own name, files whose volume the matching series already owns are dropped from the item, files without a parseable volume are kept, and the item is hidden only when no file is left.
- Provider match (`apps/web/src/server/importer/match-candidate.ts:matchScanItem`), at most 8 items in parallel, failures give no candidates:
  - ebook / light novel: OpenLibrary, plus Google Books when its API key is set;
  - audiobook: iTunes;
  - manga: AniList;
  - comic: ComicVine when its API key is set (the publisher shows as the author), otherwise AniList.
    Candidates are ranked by title match ("Author - Title" names are also tried as author + title); when nothing title-matches, `best` is empty and the hits stay as alternatives.
- Adopt (`apps/web/src/server/importer/adopt.ts:adoptImportRows`), per row and fault-isolated (a failing row is reported in `skipped` with its reason):
  1. Existing series: use it at the parsed volume. Candidate: find a series by provider id (AniList, ComicVine, OpenLibrary work, Google Books volume) or exact title + content type, else create one with `createSeriesFromMatch` in the row's group and enqueue its jobs: ebook (ebook hydrate, collection detect), light novel (Google Books hydrate, collection detect), audiobook (audiobook hydrate, collection detect), manga (AniList metadata hydrate, volume granularity), comic (ComicVine hydrate, or AniList metadata hydrate; chapter granularity). Monitored new series also get a release search. A manga or comic row needs an AniList or ComicVine match. The group is the row's `groupId` (null: library root); with `structure: "mirror"` `apps/web/src/server/importer/import-group.ts:resolveImportGroup` (shared with the older folder-scan confirm) turns the folders between `scanRoot` (default: the content type's library folder) and the series folder (a folder item's folder, a single file's parent folder) into nested groups under it, creating missing ones; folders outside `scanRoot` fall back to `groupId`.
  2. Volumes: manga and comic files link to the volume parsed from their own name (falling back to the item's volume); audiobook tracks and single books share one volume. Missing volume rows are created.
  3. Insert a `library_files` row for every untracked file (idempotent by path), with the file's own size from disk.
  4. For created/resolved series only, set monitoring to `all` or `none` from the row toggle (existing-series adoption never changes monitoring).
  5. Re-derive `series.root_path` from the tracked files, then ask the media servers to rescan (see [Library sync](library-sync.md)).

### Folder scan API kept for older clients

The earlier folder-scan API (`POST /api/scan` with the `library_scan` job, `GET /api/scan/groups`, `POST /api/scan/groups/{dirHash}/match|confirm|reject`) still works for clients that use it; the web uses Library import only.

- Job: `apps/web/src/server/jobs/kinds/library-scan.ts` (1 attempt). Walks the payload folder plus every effective library folder, deduped and with nested roots dropped (`apps/web/src/server/scanner/walk.ts`). Files already tracked in `library_files` are never proposed, and a pending row left over for one from an earlier scan is dropped.
- Per directory, the content type is the most common by extension and a proposal comes from `apps/web/src/server/scanner/match.ts:proposeForDirectory` (AniList for manga/comic/light novel, OpenLibrary for ebook, iTunes for audiobook).
- Per file, a `scan_matches` row stores the parsed volume/chapter, confidence, proposal and the scan session (root, target group, structure flat/mirror). Confirmed and rejected paths are never re-proposed; pending ones are refreshed by a rescan.
- Confirm (`apps/web/src/app/api/scan/groups/[dirHash]/confirm/route.ts`): files already tracked are marked confirmed and counted as skipped; when every file is tracked the call returns the owning series with `importedCount: 0` and never creates a series. Otherwise reuse the proposed series, the series that owns tracked files in the same folder, or the AniList-matched series, else create one from the proposal (monitoring `none`, group from flat/mirror rules). Then insert a `library_files` row per file in one transaction and mark the rows confirmed; a new series gets the hydrate job for its type, and the media servers are asked to rescan when a file was added. 400 when the group has no match.

## Data

- `library_files`, `series`, `volumes`, `library_groups`; the older folder-scan API also uses `scan_matches` and audit events `scan.start`, `scan.group_confirm`.

## Content-type differences

| content type       | item                                                | match source                      | new series                                          |
| ------------------ | --------------------------------------------------- | --------------------------------- | --------------------------------------------------- |
| manga              | title folder (volume folders roll up) or loose file | AniList                           | volume granularity, files linked per parsed volume  |
| comic              | title folder (volume folders roll up) or loose file | ComicVine (AniList without a key) | chapter granularity, files linked per parsed volume |
| light novel, ebook | one file                                            | OpenLibrary, Google Books         | one volume per book                                 |
| audiobook          | book folder (disc folders roll up) or loose file    | iTunes                            | all tracks on volume 1                              |

## Edge cases and invariants

- Admin-only (page and routes).
- Adoption never moves files; `series.root_path` follows where the files actually are.
- Re-running an adoption with the same rows creates no new rows.

## Related

- [Naming and rename](naming-and-rename.md), [Library view and groups](library-view-and-groups.md), [Download import](download-import.md), [Library sync](library-sync.md)
- API reference: [docs/api.md - Library import](../../api.md#library-import), [docs/api.md - Scan](../../api.md#scan)
