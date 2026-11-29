# Readarr-compatible API

## What it is

A subset of Readarr's v1 API under `/api/readarr/v1/*`, so tools built for Readarr (Calibre-Web in particular) can list, add and manage bookkeeprr content. It maps bookkeeprr series to Readarr "authors" and volumes to "books" across all five content types.

## User flow (web)

No UI of its own. An admin enables the instance key under **Settings > API access** and pastes it with the server URL into the client.

## How it works

- Routes live in `app/api/readarr/v1/` (author, author/{id}, author/lookup, book, book/{id}, book/lookup, command, command/{id}, queue, history, health, qualityprofile, metadataprofile, rootfolder, system/status).
- Mapping helpers in `server/readarr/`: `mappers.ts` (series to author, volume to book, foreign ids: OpenLibrary id for ebooks, ASIN for audiobooks, AniList id for light novels and manga with MangaDex as manga fallback, ComicVine id for comics), `profiles.ts` (five metadata profiles, one per content type), `queue-mapper.ts`, `history-mapper.ts`, `command-dispatcher.ts` (Readarr commands to bookkeeprr job kinds), `schemas.ts`.
- `POST /command` (`server/readarr/command-dispatcher.ts:dispatchReadarrCommand`): `RefreshAuthor` / `RefreshBook` / `RefreshAuthors` queue `metadata_hydrate` (`comicvine_hydrate` for comics) for the `authorId` series; `AuthorSearch` / `BookSearch` / `MissingBookSearch` queue a `series_release_search` for that series, reusing one already pending; `RescanFolders` queues a `library_scan` of the media root. A missing or unknown `authorId` and any other command are a no-op.
- Auth: the requests pass the global gate like any other API route, so the instance `X-Api-Key` (the `system` actor) or any user credential works. `server/readarr/require-writer.ts`:
  - `requireReadarrCaller` (adding an author or book): any authenticated caller, like native `POST /api/series`.
  - `requireReadarrWriter` (`PUT`/`DELETE` author and book, `POST /command`): the `system` actor, or a user who is an admin (403 for members).
  - `GET` routes: any authenticated caller.
- Errors use Readarr's `{ message, description? }` envelope (`server/readarr/auth.ts:readarrError`).
- Writes are audited with `auditActor` (see [audit-and-logs.md](audit-and-logs.md)): a call with the instance `X-Api-Key` is recorded as `system`, a personal API key as its user.

## Data

Reads and writes the same `series`, `volumes`, `downloads`, `jobs` and quality-profile rows as the native API; no tables of its own.

## Content-type differences

All five types appear. The metadata profile id encodes the content type (1 ebook, 2 audiobook, 3 light novel, 4 manga, 5 comic) and the foreign id source differs per type (above). Comic "author" names fall back to the publisher.

## Edge cases and invariants

- The instance key may change and delete data here (Readarr tools must work), while native admin routes refuse it.
- `DELETE /author/{id}?deleteFiles=true` removes files and torrents; without it files stay.
- The key is read from the `X-Api-Key` header only.

## Related

- [api-keys.md](api-keys.md), [users-and-roles.md](users-and-roles.md)
- [docs/api.md - Readarr-compatible surface](../../api.md#readarr-compatible-surface-apireadarrv1)
