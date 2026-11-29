# Library health

## What it is

bookkeeprr opens files with the same probers the reader uses to decide whether content is readable. This runs at two points: as a gate during every download import, and as an on-demand **Library health scan** that sweeps every tracked file and removes broken ones so auto-grab can fetch a replacement.

## User flow (web)

- The import gate is invisible until it rejects a release: the download fails, the release is marked rejected (shown in the series' releases list and skipped by auto-grab), and a `release.rejected` audit event is written.
- The health scan is started by an admin (library/settings action); `POST /api/library/health-scan` returns `202 {jobId}`, or `409 {existingJobId}` when a scan is already pending or running. Progress and the result appear in Activity.

## How it works

- Classifier: `apps/web/src/server/importer/health-check.ts:checkFile` returns `ok`, `bad` or `inconclusive`:
  1. Unknown extension -> `bad/unknown-format`.
  2. Reader kind not accepted for the series' content type -> `bad/wrong-format` (see the table below; manga and comic also accept EPUB and PDF).
  3. File missing -> `bad/missing`; other stat errors -> `inconclusive/io-error`. The import gate rejects on a missing file; the health scan treats it separately (below).
  4. Comics archives: zip family (cbz/zip) read natively, a read error is `bad/unreadable-archive`, zero images is `bad/no-images`. RAR/7Z need the `7z` binary: if it cannot run (probed once per process with `7z i`) the result is `inconclusive/7z-unavailable`; a listing failure is also inconclusive.
  5. EPUB: parse the container; empty spine -> `bad/empty-epub`, parse failure -> `bad/unreadable-epub`. PDF: page count < 1 or parse failure -> `bad/unreadable-pdf`. MOBI/AZW3: `inconclusive/no-server-parser` (they are parsed client-side).
  6. Audio: no decodable duration -> `bad/unreadable-audio`.
  7. Permission and similar IO errors are always inconclusive; an unexpected throw is inconclusive.
- `checkFiles` is `ok` only when nothing is `bad` and at least one file was checked; inconclusive files never flip it.
- Import gate: `apps/web/src/server/importer/index.ts:importDownload` (see [Download import](download-import.md)).
- Scan job: `apps/web/src/server/jobs/kinds/library-health-scan.ts` (10x default timeout). For each `library_files` row it resolves the path through the reader's path guard (falling back to the stored path), classifies it, and for `bad` only: warn-logs and writes a `library.bad_content` audit event. A downloaded file (it has a source release) is then unlinked (tolerating a missing file), its row deleted, its release marked rejected and its series remembered. A file you adopted from disk yourself has no release to re-grab, so it is kept on disk and in the library and only counted as `flagged` in the result, with its path listed in `flaggedPaths`, for you to decide. It is audited the first time it is found, not again on every scan. A missing file is not treated as corruption: its release is never rejected and nothing is unlinked. After the sweep, missing rows are removed (with a `library.bad_content` audit event, reason `missing`) only when the library root that holds them is available (it exists and is not empty, so an unmounted share does not count) and the missing files are no more than 5 files or 20% of the library; otherwise they are left alone, counted as inconclusive, and the result carries an error asking to check that the library folders are mounted. Each affected series then gets a `series_release_search` job (which does nothing for unmonitored series). `inconclusive` and `ok` files are never touched. Result: scanned, bad, deleted, flagged, flagged paths, inconclusive, missing, series requeued, errors.

## Data

- Reads `library_files` joined to `series.content_type`. Writes: deletes `library_files` rows and files, `releases` rejection, `audit_events`, `jobs`.

## Content-type differences

| content type       | accepted reader kinds                                              |
| ------------------ | ------------------------------------------------------------------ |
| manga, comic       | comics archives, plus EPUB and PDF (fixed-layout digital releases) |
| light novel, ebook | text (EPUB, PDF, MOBI, AZW3) and comics archives                   |
| audiobook          | audio                                                              |

## Edge cases and invariants

- Destructive action happens only on `bad`. A host problem (missing `7z`, permission errors, an unmounted or empty library folder) classifies as inconclusive so it can never cause mass deletion; a missing file only drops its orphaned row and never blacklists the release.
- The scan deletes files from disk; there is no dry run.

## Related

- [Download import](download-import.md), [Reader](reader.md)
- API reference: [docs/api.md - POST /api/library/health-scan](../../api.md#post-apilibraryhealth-scan)
