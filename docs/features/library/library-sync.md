# Library sync (Audiobookshelf, Calibre)

## What it is

bookkeeprr can tell a media server to rescan after new files arrive, so they show up in Audiobookshelf or a Calibre Content Server without waiting for its own schedule. It only sends a "rescan" signal; it does not push files or metadata.

## User flow (web)

- **Settings > Library sync** (`/settings/library-sync`, admin): one card per integration.
  - Audiobookshelf: server URL, API token, library (picked from the server's book libraries), content types that trigger a scan (default audiobook), enabled toggle, **Test**.
  - Calibre: server URL, optional username/password, library id, content types (default ebook), enabled toggle, **Test**.
- Secrets come back masked (`••••••••`); sending `""` keeps the stored value.

## How it works

- Triggers: every change that places or moves library files asks the media servers to rescan, once per affected content type:
  - download import (`safeTriggerRefresh(downloadId)` from the import job, when at least one file landed);
  - library import adoption (`adoptImportRows`, when at least one file was adopted) and Import from disk confirm (when at least one file was added);
  - rename of one series (when a file or the folder moved), and Rename all (one rescan per content type at the end of the run);
  - re-route of a file (both the source and the target series' content types);
  - volume bundling (when a volume was packed).
    These use `apps/web/src/server/library-sync/index.ts:syncAfterLibraryChange(seriesIds)`, which resolves the content types and calls `triggerRefresh(contentType)`; it never throws.
- `triggerRefresh` runs each integration that is enabled, fully configured and lists the content type:
  - Audiobookshelf: `POST <baseUrl>/api/libraries/<libraryId>/scan` with `Authorization: Bearer <token>` (`apps/web/src/server/library-sync/audiobookshelf.ts:scanLibrary`).
  - Calibre: `POST <baseUrl>/cdb/cmd/refresh-library/0?library_id=<id>` with optional basic auth (`apps/web/src/server/library-sync/calibre.ts:refreshLibrary`).
  - 5 second timeout each; failures are logged and never affect the import, rename or other change that triggered them.
- Settings routes (all admin-only; 401/403 use the `{ message }` envelope): `GET|PATCH /api/settings/library-sync/audiobookshelf`, `GET|PATCH /api/settings/library-sync/calibre` (PATCH audited with changed fields). `GET /api/settings/library-sync/audiobookshelf/libraries` calls Audiobookshelf with the stored token and lists `book` libraries (503 when not configured, 502 on server error). `POST .../test` runs a real scan/refresh, also while the integration is off; 503 when the connection is incomplete.

## Data

- Settings `audiobookshelf` (`baseUrl`, `apiToken`, `libraryId`, `contentTypes`, `enabled`) and `calibre` (`baseUrl`, `username`, `password`, `libraryId`, `contentTypes`, `enabled`).

## Content-type differences

Each integration has its own list of content types that trigger it; defaults are audiobook for Audiobookshelf and ebook for Calibre. Light novels or comics can be added to either list.

## Edge cases and invariants

- "Enabled" only gates automatic triggers; Test works whenever URL (and token/library where needed) are saved.
- The media server must see the same files (shared mount) for the rescan to find them.

## Related

- [Download import](download-import.md)
- Operator guide: [docs/use.md - Library sync](../../use.md#library-sync-player-notifications)
