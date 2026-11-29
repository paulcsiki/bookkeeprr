# Suwayomi-Server fixtures

GraphQL responses for the operations in
`src/server/integrations/suwayomi/operations.ts`. Each operation constant has a
fixture named after it (`<CONSTANT>.json`); extra variants use a suffix
(`.empty.json`, `.error.json`, ...).

## Source

- Image: `ghcr.io/suwayomi/suwayomi-server:v2.4.2366` (image digest
  `sha256:f6ec424815098376ce47015376b9a32322089b4eae0eca59eb37b687e3ee0054`),
  the latest stable release at capture time. `aboutServer` reports
  `v2.4.2366`, build type `Stable`.
- `SUWAYOMI_MIN_VERSION` is set to `v2.4.2366`: it is the only version these
  operations were verified against. Older 2.x releases probably work (the
  operations below are not new), but `contentWarning` on sources and
  `fetchMangaAndChapters` are relatively recent, so nothing older is claimed.
- Run under rootless podman with bridge networking, `WEB_UI_ENABLED=false`, no
  extension repositories and no extensions. The only source is the built-in
  Local source, fed a generated manga folder (`local/Test Manga/Ch. 0.5.cbz`,
  `Ch. 1.cbz`, `Ch. 2.cbz`, three 8x8 PNG pages each).
- Operation names and fields come from GraphQL introspection
  (`POST /api/graphql`). Behaviour the Local source cannot show was read from
  the server source at the same tag.

## Capture method

Every operation string was sent verbatim from `operations.ts` with a small
script (`fetch` POST of `{ query, variables }`). Real responses are copied
unchanged except:

- JWT signatures in `M_LOGIN.json` / `M_REFRESH_TOKEN.json` are replaced with
  `fixture-signature-not-valid` (header and payload are the real ones; the
  payload has no user data).
- Error messages are cut at the first blank line. The raw message is
  `Exception while fetching data (/<field>) : <reason>\r\n\r\n<JVM stack trace>`.

Nothing personal is in any fixture (throwaway container, test user
`spikeuser`).

## Real vs synthetic

| Fixture | Kind |
| --- | --- |
| `Q_ABOUT_SERVER.json` | real |
| `Q_SOURCES.json` | real (Local source only) |
| `Q_SERVER_SETTINGS.json` | real (auth mode NONE) |
| `Q_SERVER_SETTINGS.unauthorized.error.json` | real (`ui_login`, no token) |
| `M_FETCH_SOURCE_MANGA.json` | real (Local source, POPULAR page 1) |
| `M_FETCH_SOURCE_MANGA.latest.json` | real (Local source, LATEST page 1) |
| `M_FETCH_SOURCE_MANGA.nulls.json` | **hand-edited** copy of the above: `author`, `description`, `thumbnailUrl`, `genre` set to null (null-tolerance test) |
| `M_FETCH_MANGA_DETAIL.json` | real (manga id 1 on the Local source) |
| `M_FETCH_CHAPTERS.json` | real |
| `M_ENQUEUE_CHAPTER.json` | real (QUEUED, downloader not yet started) |
| `M_DEQUEUE_CHAPTER.json` | **synthetic** (`"_synthetic": true`) |
| `M_DEQUEUE_CHAPTER.timeout.error.json` | real (dequeue of a chapter no longer queued) |
| `Q_DOWNLOAD_QUEUE.json` | **synthetic** (`"_synthetic": true`): DOWNLOADING, QUEUED and ERROR items |
| `Q_DOWNLOAD_QUEUE.empty.json` | real |
| `Q_CHAPTERS_BY_IDS.json` | real |
| `M_FETCH_CHAPTER_PAGES.json` | real |
| `M_LOGIN.json` | real (`ui_login`), signatures replaced |
| `M_LOGIN.error.json` | real (wrong password) |
| `M_REFRESH_TOKEN.json` | real, signature replaced |

The synthetic fixtures use exactly the selection sets in `operations.ts` and
the enum values from introspection; only the values are invented. They exist
because the Local source never really downloads: the downloader drops Local
chapters from the queue at once, so DOWNLOADING / ERROR states and a
successful dequeue cannot be produced without an online source.

## Operation names (pinned)

| Constant | GraphQL field | Notes |
| --- | --- | --- |
| `Q_ABOUT_SERVER` | `aboutServer` | public even in `ui_login` mode |
| `Q_SOURCES` | `sources { nodes }` | `supportsLatest`; `contentWarning` SAFE/MIXED/NSFW; `isNsfw` is deprecated |
| `M_FETCH_SOURCE_MANGA` | `fetchSourceManga(input: { source, type, query, page })` | `type` is `FetchSourceMangaType` (SEARCH, POPULAR, LATEST); source id is a `LongString` (string); `query` only for SEARCH |
| `M_FETCH_MANGA_DETAIL` | `fetchMangaAndChapters(input: { id, fetchManga: true, fetchChapters: true })` | `manga` is null for an unknown id; the Local source has no author/description/genres, so tests that need them edit the fixture in memory |
| `M_FETCH_CHAPTERS` | `fetchMangaAndChapters(input: { id, fetchManga: false, fetchChapters: true })` | `fetchChapters` exists but is deprecated |
| `M_ENQUEUE_CHAPTER` | `enqueueChapterDownload(input: { id })` | |
| `M_DEQUEUE_CHAPTER` | `dequeueChapterDownload(input: { id })` | |
| `Q_DOWNLOAD_QUEUE` | `downloadStatus { state queue }` | |
| `Q_CHAPTERS_BY_IDS` | `chapters(filter: { id: { in } })` | extra: reads `isDownloaded` for poll |
| `M_FETCH_CHAPTER_PAGES` | `fetchChapterPages(input: { chapterId })` | |
| `M_LOGIN` | `login(input: { username, password })` | returns `accessToken`, `refreshToken` |
| `M_REFRESH_TOKEN` | `refreshToken(input: { refreshToken })` | returns `accessToken` only |
| `Q_SERVER_SETTINGS` | `settings { downloadAsCbz maxSourcesInParallel authMode }` | never select `authPassword` (returned in clear text) |

## Payload path: `PAGE_FETCH_MODE = 'pages'`

Verified live: `fetchChapterPages` returns page URLs, each fetched with
`GET <base><url>` returned the original PNG bytes (compared byte for byte with
the source CBZ).

- URL shape: `/api/v1/manga/<mangaId>/chapter/<sourceOrder>/page/<n>`, `n`
  from 0. The middle segment is the chapter's `sourceOrder`, not its id
  (see `M_FETCH_CHAPTER_PAGES.json`: chapter id 2 has `sourceOrder` 3), and
  it changes when new chapters shift the list. Use the URLs from the mutation
  immediately; never build them.
- The page route 404s until `fetchChapterPages` has run for that chapter.
- Responses carry the image `Content-Type` (e.g. `image/png`).
- Optional query params on the page route: `updateProgress=true` marks
  reading progress (do not send it), `format=<ext>` converts.
- Fallback (not used): `GET /api/v1/chapter/<chapterId>/download` streams a
  CBZ of a downloaded chapter; for a non-downloaded chapter it is HTTP 400
  `Invalid folder to create CBZ for chapter ID: <id>`.

## Auth

Configured through the container env (`AUTH_MODE`, `AUTH_USERNAME`,
`AUTH_PASSWORD`). `settings.authMode` reports `NONE | BASIC_AUTH |
SIMPLE_LOGIN | UI_LOGIN`.

- `basic_auth`: every request (GraphQL and REST, including `aboutServer` and
  page images) needs `Authorization: Basic ...`. Missing or wrong
  credentials: HTTP 401, `WWW-Authenticate: Basic`, plain-text body
  `Unauthorized`.
- `ui_login`:
  - `aboutServer` and `login` work without a token. Everything else needs
    `Authorization: Bearer <accessToken>`.
  - GraphQL auth failure is **HTTP 200**, no `data` key, and
    `errors[0].message` starting `Exception while fetching data (/<field>) :
    Unauthorized`. A garbage token looks the same as no token (expiry was
    not observed, but goes through the same check). Detect it by
    message, not by status code.
  - REST page images return HTTP 401 `Unauthorized` without a token and
    accept the same Bearer header.
  - Default lifetimes: access 5 min (`jwtTokenExpiry`), refresh 60 days
    (`jwtRefreshExpiry`). `refreshToken` returns a new access token only; the
    refresh token is not rotated. Passing an access token to `refreshToken`
    fails with `Cannot use access token to refresh`.
  - Wrong password: HTTP 200, no `data`, message `... (/login) : Incorrect
    username or password.`
- `simple_login` was not tested (unsupported by bookkeeprr).

## Behaviour notes (affect the client)

- Enqueue and dequeue both wait server-side up to 30 s for a matching queue
  event. Enqueueing an already-queued chapter or dequeueing one that is not
  queued gets no event and returns `null` plus `Timed out waiting for 30000
  ms` after 30 s. The HTTP client timeout must exceed 30 s, and callers
  should check the queue first.
- Enqueue does not skip chapters already downloaded; check `isDownloaded`.
- The downloader starts itself on enqueue; the enqueue response may still
  show `state: STOPPED`.
- Finished downloads leave the queue after `isDownloaded` is set, so poll
  must read `isDownloaded` (`Q_CHAPTERS_BY_IDS`) for items not in the queue.
- Failed downloads stay in the queue as `ERROR` with `tries` at the cap.
  `tries` caps at 3. There is no error-message field. Re-enqueueing an `ERROR` item retries it.
- Local source chapters are dropped from the queue without downloading.
- `chapterNumber` is -1 when unparseable; `pageCount` is -1 until pages are
  fetched; `uploadDate` is epoch milliseconds as a string; ids of sources are
  strings (`LongString`), manga and chapter ids are ints.
- Search results are Suwayomi manga rows; their chapter list is usually not
  fetched yet, so chapter counts need `M_FETCH_CHAPTERS`.
