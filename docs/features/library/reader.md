# Reader

## What it is

The built-in reader opens any owned file in the browser: an image reader for comic archives, a text reader for EPUB, PDF, MOBI and AZW3, and an audio player for audiobooks. Progress, bookmarks and reading time are stored per user and shared across devices.

## User flow (web)

- Entry points: the series page read button / volume rows, the continue-reading shelf and dashboard. Routes (outside the app shell, `apps/web/src/app/(reader)/`):
  - `/read/f/{fileId}` opens a specific file;
  - `/read/v/{volumeId}` opens a volume (audiobooks always use this, the whole multi-track book);
  - `?loc=` deep-links a position.
- The reader loads `GET /api/reader/manifest?volumeId=|fileId=` and renders the matching player (`apps/web/src/components/reader/Reader.tsx`, `ReaderRoot.tsx`): `ComicsReader`, `TextReader` (EPUB in a sandboxed iframe, `PdfSurface`, `FoliateSurface` for MOBI/AZW3), `AudioReader`. Shared chrome: top bar, progress rail with scrub bubble, side panel (contents, bookmarks), settings sheet, fullscreen, keyboard escape.
- Text font (EPUB, MOBI, AZW3): Book (the book's own fonts, no override; the default), Serif (system serif faces), Sans (Geist), Mono (Geist Mono) and Dyslexic (OpenDyslexic, SIL OFL), the same five on web and phone. Dyslexic, Sans and Mono are bundled in `packages/tokens/fonts/` and injected into the book document as an `@font-face` with `data:` URLs (`@bookkeeprr/tokens/reader-fonts`: `readerFontStack` and `readerFontFaceCss`, shared by both apps), so they also work offline in the mobile WebView. The choice is saved per device with the other text settings; a stored value the app no longer knows falls back to Book.
- PDF fit: the Display panel offers Fit page (the whole page in view, the default) and Fit width (the page fills the width and scrolls vertically). It is saved per device with the text settings.
- Comics fit and cover (phone and tablet): the Display sheet's Pages group offers Fit height (the default) and Fit width (each page fills its slot width and scrolls vertically; a forward turn starts at the top, a back turn at the bottom) in the paged layout, and "Show the cover on its own" (default on). On a phone the toggle shows whenever the layout is Paged, since spreads turn on in landscape; on a tablet it shows for Pages per screen Auto or Spread. Both are saved per device with the comics settings. The phone's font choice is a wrapping row of five chips, each label in its own face (Book and Dyslexic in the UI sans).
- Browser tab: while the reader is open the tab is named `Title · Volume · bookkeeprr` (the volume part is left out when there is none) and the previous tab title comes back when the reader closes. The comics reader hides the top bar and progress rail after the pointer idles (and at once in fullscreen) and shows them again on pointer move; the bars fade and slide away and the page area resizes with them, instantly when the system asks for reduced motion.
- A finished readable reopens at the start ("restart" toast); the finished view offers **Up next** (the next owned volume).
- When another device has newer progress, a handoff card offers to jump there.

## How it works

### Resolving what to open

`apps/web/src/server/reader/readable.ts:resolveReadable`:

- The player is chosen by file format, not content type: `cbz cbr zip rar 7z` -> comics; `epub pdf mobi azw azw3` -> text; `m4b m4a mp3 aac flac ogg` -> audio. A light novel delivered as CBZ opens in the image reader.
- `fileId`: an audiobook file redirects to its volume; otherwise that file (unknown format -> 415 `unsupported`).
- `volumeId`, audiobook: every audio file of the volume, natural-sorted by path, forms the timeline; files missing on disk are skipped.
- `volumeId`, other types: among the volume's readable files the richest format wins (EPUB > PDF > comics archives > MOBI/AZW3), natural order within a rank.
- Readable keys (`@bookkeeprr/types:buildReadableKey`): `page:<fileId>` for paged content, `audio:<volumeId>` for audiobooks. Progress, bookmarks and stats are keyed by it.

### Path safety

`apps/web/src/server/reader/path-safety.ts:resolveLibraryFilePath`: the file's real path (symlinks resolved) must be the media root or an effective per-type library folder (also resolved), or lie under one, or lie under the folder of the series that tracks the file, or under a folder the file was adopted from in place (files adopted from outside the library folders stay readable even when the series also has files elsewhere; a symlink leading out of that folder does not); otherwise `forbidden` (403). Missing row or file -> 404. Every file-serving route goes through it.

### Manifest

`apps/web/src/server/reader/manifest.ts:buildManifest` returns title, author, cover, volume label, reader kind, format, content type, plus by format:

- comics: `pageCount` (image entries, natural-sorted);
- EPUB: `opfDir`, `spine`, `toc`, and a 1-hour token scoped to file and user (`apps/web/src/server/reader/epub-token.ts`);
- PDF: `pageCount` and outline as `toc`;
- MOBI/AZW3: the same scoped token only (parsed client-side by foliate-js);
- audio: `tracks` (file id, duration), `totalSec` (sum of probed durations), `chapters` from the database for that volume, else embedded M4B chapters (QuickTime chapter track or Nero `chpl`, offset along the timeline), else one chapter per track with real start times;
- `progress` (finished readables come back at position 0 with `restartedFromFinish: true`);
- `upNext` (next owned volume, its reader kind and cover).

### File routes (any signed-in user)

| route                                          | serves                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/reader/comics/{fileId}/page/{n}`     | one image by index (zip family natively, RAR/7Z via `7z`). The sorted image list is cached in memory per file version (path, modification time, size; 64 most recent archives), so page turns do not re-list the archive. Failures are 500 with either "7z is not available" (binary missing; set `BOOKKEEPRR_7Z_BIN`) or "could not read the archive"                                                                     |
| `GET /api/reader/epub/{fileId}/resource?path=` | one literal entry of the EPUB (no traversal: only names present in the container), sent with `x-content-type-options: nosniff` and `content-security-policy: script-src 'none'; object-src 'none'; base-uri 'none'` so book content never runs scripts; styles, images and fonts still load                                                                                                                                |
| `GET /api/reader/epub/{fileId}/entries`        | the files inside an EPUB for saving it offline entry by entry: `{ "entries": [{ "path", "size" }], "totalBytes" }`, `size` the uncompressed size from the zip directory (directory entries are left out). Session, Bearer token or API key (no `?token=`); 404 unknown file, 403 outside the library, 415 not an EPUB. Each entry is then fetched from the resource route, whose `content-length` equals the listed `size` |
| `GET /api/reader/pdf/{fileId}`                 | the PDF with range support                                                                                                                                                                                                                                                                                                                                                                                                 |
| `GET /api/reader/audio/{fileId}`               | an audio track with HTTP range support                                                                                                                                                                                                                                                                                                                                                                                     |
| `GET /api/reader/ebook/{fileId}/download`      | the whole ebook file with range support (used by foliate for MOBI/AZW3)                                                                                                                                                                                                                                                                                                                                                    |

Every file route answers a failure with a non-2xx status and a JSON error, never a 200 whose body is an error message, so a client that saves a response can trust a 2xx. The EPUB resource and ebook download routes also accept the manifest's scoped `?token=` (HMAC-signed for one file and user, one hour) instead of a session, for clients that cannot attach headers to sub-requests. The auth proxy lets requests to exactly these two routes through when they carry a non-empty `token`, and the routes verify it themselves (401 when it is invalid).

### Progress

- `GET|PUT|DELETE /api/reader/progress/{readableKey}` (`apps/web/src/app/api/reader/progress/[readableKey]/route.ts`), `GET /api/reader/progress` (the user's continue-reading list, up to 50).
- One row per user and readable key; every device writes the same row, last write wins. `position` is 0..1; `finished` is `position >= 0.999`. Writes carry `seriesId`, optional `volumeId`/`libraryFileId`, content type, a locator, device id and name.
- Offline replays send `clientUpdatedAt`; a replay older than the stored row is ignored and answered `200 {stale: true}` with the stored progress. Future times are clamped; the stored time is always server time.
- On the transition to finished: a `finished` activity event, and the next owned volume is queued into continue-reading as an "up next" placeholder (`apps/web/src/server/reader/queue-next.ts`; never overwrites existing progress). At 100% of a volume, every chapter of that volume is marked read for the user.
- `GET /api/reader/progress/{readableKey}/peers?selfDeviceId=` returns other devices' progress for the handoff card.
- Bookmarks: `GET|POST /api/reader/bookmarks/{readableKey}`, `DELETE /api/reader/bookmarks/{readableKey}/{id}` (only the caller's own; 404 otherwise).

## Data

- `reading_progress` (unique user + readable key, `position`, `locator_json`, `finished`, `device_id`, `device_name`, `up_next_placeholder`), `reader_bookmarks`, `chapter_read`, `activity_events`; reads `library_files`, `volumes`, `chapters`, `series`.

## Content-type differences

- Audiobooks are always volume-level, multi-track readables; every other type is one file per readable.
- A volume with several formats opens the richest one; MOBI/AZW3 are parsed only in the browser, so there is no server page count or contents for them.

## Edge cases and invariants

- Progress and bookmarks are per user; nothing in the reader exposes another user's data.
- Renaming keeps file ids, so progress survives; replacing a file (new row) starts fresh unless bundling carried it.
- The system API key cannot read or write progress (routes need a human user).
- Mobile offline copies: every readable format can be saved on the phone. An EPUB is saved entry by entry (the entries route, then each entry from the resource route) into `reader/<key>/epub/` and opens from `file://` with the same reader and locator as online, so progress and bookmarks carry over. A path that could escape the book's folder (absolute, `..`, backslash), more than 5000 entries or an entry whose size doesn't match the list refuses the copy; free space must exceed the book's total by 10%; entries are judged by status and size, never content type (`.html` chapters are served as `text/html`); every book document gets a `script-src 'none'` CSP meta as the first child of its real head (a document that can't take it refuses the book), because file loads lose the server's header; SVG spine items open as an image inside a generated page, and offline the reader page can't navigate elsewhere. A non-JSON 404 from the entries route (an older server) gets "Update the server to save EPUB books offline"; a JSON 404 means the file is gone. Offline MOBI/AZW3 needs no file access: the app streams the saved book to the reader page in acknowledged chunks, and the page's CSP admits only the reader's own scripts, so a script in a book never runs (on Android book frames are also sandboxed without scripts). A stopped download shows why on its Downloads row. The sidecar (`offline.json`) is written last, so an interrupted copy never looks complete, and a paused EPUB resumes entry by entry.

## Related

- [Reading stats and profile](reading-stats-and-profile.md), [Volume bundling](volume-bundling.md), [Library health](library-health.md)
- API reference: [docs/api.md - Reader bookmarks](../../api.md#reader-bookmarks), [Reader manifest additions](../../api.md#reader-manifest-additions)
