/**
 * Suwayomi-Server GraphQL operations, pinned from introspection of the
 * official container image (see tests/fixtures/suwayomi/README.md).
 *
 * All operations go to `POST <baseUrl>/api/graphql` with a JSON body of
 * `{ query, variables }`. Each constant has a matching fixture at
 * tests/fixtures/suwayomi/<CONSTANT_NAME>.json.
 *
 * Strings only: the client that sends them lives elsewhere.
 */

/** Oldest Suwayomi-Server version these operations were verified against. */
export const SUWAYOMI_MIN_VERSION = 'v2.4.2366';

/**
 * How a completed chapter's payload is fetched.
 * - 'pages': `M_FETCH_CHAPTER_PAGES` returns page URLs relative to the base
 *   URL: `/api/v1/manga/<mangaId>/chapter/<sourceOrder>/page/<n>` (n from 0).
 *   The middle segment is the chapter's `sourceOrder`, NOT its id, and it can
 *   shift when the chapter list is refreshed, so always use the URLs returned
 *   by the mutation right away and never build them by hand. The page route
 *   404s until `fetchChapterPages` has run for that chapter. Each page is
 *   fetched with the same auth as GraphQL, then packed locally.
 * - 'cbz': `GET /api/v1/chapter/<chapterId>/download` streams a CBZ of a
 *   downloaded chapter (400 "Invalid folder to create CBZ" if not downloaded).
 *   Kept as the documented fallback; not used.
 */
export const PAGE_FETCH_MODE: 'pages' | 'cbz' = 'pages';

/**
 * Server name + version. `version` looks like "v2.4.2366"; `buildTime` is
 * epoch SECONDS as a string. In `ui_login` mode this query is public (works
 * without a token), so it cannot prove the credentials are right: follow it
 * with an authenticated query such as `Q_SERVER_SETTINGS`.
 */
export const Q_ABOUT_SERVER = /* GraphQL */ `
  query AboutServer {
    aboutServer {
      name
      version
      buildType
      buildTime
    }
  }
`;

/**
 * Installed sources. Includes the built-in Local source (id "0"), which
 * bookkeeprr should hide: its chapters are never downloaded (the downloader
 * drops them from the queue and `isDownloaded` stays false).
 * `contentWarning` is SAFE | MIXED | NSFW (replaces the deprecated `isNsfw`).
 */
export const Q_SOURCES = /* GraphQL */ `
  query Sources {
    sources {
      totalCount
      nodes {
        id
        name
        displayName
        lang
        contentWarning
        iconUrl
        supportsLatest
      }
    }
  }
`;

/**
 * One page of a source's manga: Popular, Latest or a title search. Variables:
 * `{ source: string (LongString id), type: 'SEARCH' | 'POPULAR' | 'LATEST',
 * query: string | null (SEARCH only), page: number (1-based) }`. Results are
 * Suwayomi manga rows (created on the fly); their chapter list is usually not
 * fetched yet, so chapter counts need `M_FETCH_CHAPTERS`. `LATEST` only works
 * on sources reporting `supportsLatest`.
 */
export const M_FETCH_SOURCE_MANGA = /* GraphQL */ `
  mutation FetchSourceManga(
    $source: LongString!
    $type: FetchSourceMangaType!
    $query: String
    $page: Int!
  ) {
    fetchSourceManga(input: { source: $source, type: $type, query: $query, page: $page }) {
      hasNextPage
      mangas {
        id
        sourceId
        title
        url
        realUrl
        thumbnailUrl
        author
        artist
        description
        genre
        status
      }
    }
  }
`;

/**
 * Full detail of one manga plus its chapter list (refreshed from the source).
 * Variables: `{ mangaId: number }`. `manga` is null when the id is unknown.
 */
export const M_FETCH_MANGA_DETAIL = /* GraphQL */ `
  mutation FetchMangaDetail($mangaId: Int!) {
    fetchMangaAndChapters(input: { id: $mangaId, fetchManga: true, fetchChapters: true }) {
      manga {
        id
        title
        url
        realUrl
        thumbnailUrl
        author
        artist
        description
        genre
        status
        source {
          id
          displayName
        }
      }
      chapters {
        id
      }
    }
  }
`;

/**
 * Refresh a manga's chapter list from its source and return it.
 * Variables: `{ mangaId: number }`. Uses `fetchMangaAndChapters`
 * (`fetchChapters` alone is deprecated). `chapterNumber` is -1 when the
 * source could not parse a number. `uploadDate` is epoch millis as a string.
 */
export const M_FETCH_CHAPTERS = /* GraphQL */ `
  mutation FetchChapters($mangaId: Int!) {
    fetchMangaAndChapters(input: { id: $mangaId, fetchManga: false, fetchChapters: true }) {
      chapters {
        id
        mangaId
        name
        chapterNumber
        scanlator
        uploadDate
        sourceOrder
        isDownloaded
        pageCount
        url
        realUrl
      }
    }
  }
`;

/** Shared selection for the downloader status (queue + downloader state). */
const DOWNLOAD_STATUS_SELECTION = `
  state
  queue {
    position
    progress
    state
    tries
    chapter {
      id
      mangaId
      chapterNumber
      isDownloaded
      pageCount
    }
    manga {
      id
      title
    }
  }
`;

/**
 * Queue one chapter for download. Variables: `{ id: number }` (chapter id).
 * The downloader starts automatically. Returns the full download status.
 *
 * Server-side it waits up to 30 s for a queue update about this chapter.
 * Enqueueing a chapter that is already queued (not ERROR) emits no update,
 * so the call returns `data.enqueueChapterDownload: null` plus a
 * "Timed out waiting for 30000 ms" error after 30 s. Check the queue first,
 * and use an HTTP timeout above 30 s. It does NOT skip chapters that are
 * already downloaded (they are downloaded again), so check `isDownloaded`.
 */
export const M_ENQUEUE_CHAPTER = /* GraphQL */ `
  mutation EnqueueChapter($id: Int!) {
    enqueueChapterDownload(input: { id: $id }) {
      downloadStatus {
        ${DOWNLOAD_STATUS_SELECTION}
      }
    }
  }
`;

/**
 * Remove one chapter from the download queue. Variables: `{ id: number }`.
 * Same 30 s wait as enqueue: dequeueing a chapter that is not in the queue
 * returns `null` plus a "Timed out waiting for 30000 ms" error after 30 s
 * (fixture M_DEQUEUE_CHAPTER.timeout.error.json). Treat that as "gone".
 */
export const M_DEQUEUE_CHAPTER = /* GraphQL */ `
  mutation DequeueChapter($id: Int!) {
    dequeueChapterDownload(input: { id: $id }) {
      downloadStatus {
        ${DOWNLOAD_STATUS_SELECTION}
      }
    }
  }
`;

/**
 * Current downloader state (STARTED | STOPPED) and queue. Queue item `state`
 * is QUEUED | DOWNLOADING | FINISHED | ERROR; `progress` is 0..1.
 * Finished items leave the queue (the chapter's `isDownloaded` turns true
 * first). ERROR items stay in the queue with `tries` at the retry cap; no
 * error text is exposed. Re-enqueueing an ERROR item retries it.
 */
export const Q_DOWNLOAD_QUEUE = /* GraphQL */ `
  query DownloadQueue {
    downloadStatus {
      ${DOWNLOAD_STATUS_SELECTION}
    }
  }
`;

/**
 * Downloaded flag for a batch of chapters (the queue drops finished items,
 * so poll uses this to tell "completed" from "vanished").
 * Variables: `{ ids: number[] }`.
 */
export const Q_CHAPTERS_BY_IDS = /* GraphQL */ `
  query ChaptersByIds($ids: [Int!]!) {
    chapters(filter: { id: { in: $ids } }) {
      nodes {
        id
        mangaId
        chapterNumber
        isDownloaded
        pageCount
      }
    }
  }
`;

/**
 * Page URLs for a chapter, in reading order. Variables: `{ chapterId: number }`.
 * URLs are relative to the server root; fetch each with the GraphQL auth
 * (see PAGE_FETCH_MODE for the URL shape and its pitfalls). Per the server
 * source, the page route serves a downloaded chapter from Suwayomi's
 * download store, falling back to the source if that read fails.
 */
export const M_FETCH_CHAPTER_PAGES = /* GraphQL */ `
  mutation FetchChapterPages($chapterId: Int!) {
    fetchChapterPages(input: { chapterId: $chapterId }) {
      pages
      chapter {
        id
        mangaId
        sourceOrder
        pageCount
        isDownloaded
      }
    }
  }
`;

/**
 * `ui_login` auth: exchange credentials for a JWT pair. Variables:
 * `{ username: string, password: string }`. Send the access token as
 * `Authorization: Bearer <accessToken>` on GraphQL and page requests.
 * Access tokens last 5 min and refresh tokens 60 days by default.
 *
 * Auth failures in GraphQL are NOT HTTP 401: the response is HTTP 200 with
 * no `data` and `errors[0].message` = "Exception while fetching data
 * (/<field>) : Unauthorized" (stack trace follows in the raw message). The
 * REST page route does answer 401. Wrong credentials give
 * "... (/login) : Incorrect username or password."
 */
export const M_LOGIN = /* GraphQL */ `
  mutation Login($username: String!, $password: String!) {
    login(input: { username: $username, password: $password }) {
      accessToken
      refreshToken
    }
  }
`;

/**
 * `ui_login` auth: new access token from a refresh token.
 * Variables: `{ refreshToken: string }`. The refresh token itself is not rotated.
 */
export const M_REFRESH_TOKEN = /* GraphQL */ `
  mutation RefreshToken($refreshToken: String!) {
    refreshToken(input: { refreshToken: $refreshToken }) {
      accessToken
    }
  }
`;

/**
 * Server settings relevant to bookkeeprr. Never select `authPassword`:
 * Suwayomi returns it in clear text to any authenticated caller.
 */
export const Q_SERVER_SETTINGS = /* GraphQL */ `
  query ServerSettings {
    settings {
      downloadAsCbz
      maxSourcesInParallel
      authMode
    }
  }
`;
