import { z } from 'zod';
import {
  LibraryGroupPatchResponse,
  NamingPutResponse,
  SeriesPatchResponse,
} from './schemas/rename-prompt';
import type { OperationDef } from './types';
import { ErrorResponse, MessageResponse } from './schemas/common';
import {
  ApiKeyCreateBody,
  ApiKeyCreatedResponse,
  AgentsListResponse,
  ApiKeysListResponse,
  ManualTokenBody,
  ManualTokenResponse,
  McpSetupInfoResponse,
  AuthOkResponse,
  LogoutAllResponse,
  ChangePasswordBody,
  ChangePasswordResponse,
  ForwardAuthConfigPatch422,
  ForwardAuthConfigPatchBody,
  ForwardAuthConfigResponse,
  LoginBody,
  LoginResponse,
  LoginSuccessResponse,
  LoginTotpBody,
  MeDeleteBody,
  MeNotificationsPatchBody,
  MeProfilePatchBody,
  MeProfileResponse,
  MeResponse,
  NotificationPrefsResponse,
  OidcConfigPatchBody,
  OidcConfigResponse,
  OidcInfoResponse,
  OidcTestBody,
  OidcTestFailureResponse,
  OidcTestResponse,
  PasswordConfirmBody,
  RecoveryCodesResponse,
  RegisterFirstAdminBody,
  RegisterFirstAdminResponse,
  SessionsListResponse,
  MobileDevicesListResponse,
  TotpEnableBody,
  TotpSetupResponse,
} from './schemas/auth';
import {
  AddMemberBody,
  BookSeriesDeleteResponse,
  BookSeriesDetailResponse,
  BookSeriesAddMemberResponse,
  BookSeriesListResponse,
  BookSeriesMemberDeleteResponse,
  BookSeriesRefreshResponse,
  BookSeriesSummaryResponse,
  ConvertToBookSeriesBody,
  ConvertToBookSeriesResponse,
  CreateBookSeriesBody,
  MatchBookSeriesBody,
  MatchCandidatesBody,
  MatchCandidatesResponse,
  UpdateBookSeriesBody,
} from './schemas/book-series';
import { BookSeriesContentType } from '@bookkeeprr/types';
import { CalendarFeedResponse, CalendarQuery, CalendarResponse } from './schemas/calendar';
import { FirstRunCompleteResponse, FirstRunStatusResponse, HealthResponse } from './schemas/system';
import {
  UserCreateBody,
  UserCreatedResponse,
  UserOkResponse,
  UserUnlockSignInResponse,
  UserPatchBody,
  UserResetPasswordBody,
  UsersListResponse,
} from './schemas/users';
import {
  DownloadDeleteQuery,
  DownloadRetryResponse,
  DownloadsCountsResponse,
  DownloadsListQuery,
  DownloadsListResponse,
  DownloadsRetryFailedBody,
  DownloadsRetryFailedResponse,
  HistoryClearResponse,
  NotSupportedResponse,
  OkResponse,
} from './schemas/downloads';
import {
  IndexerCreateBody,
  IndexerCreateResponse,
  IndexerPatchBody,
  IndexersListResponse,
  ProwlarrSyncBody,
  ProwlarrSyncResponse,
  ProwlarrTestBody,
  TorznabCapsBody,
  TorznabCapsResponse,
} from './schemas/indexers';
import {
  JobConflictResponse,
  JobEnqueuedResponse,
  JobRow,
  JobRunBody,
  JobRunResponse,
  JobsListResponse,
} from './schemas/jobs';
import {
  LibraryFileRerouteBody,
  LibraryFileRerouteResponse,
  LibraryFileRerouteError,
  LibraryGroupCreateBody,
  LibraryGroupDeleteResponse,
  LibraryGroupPatchBody,
  LibraryGroupRow,
  LibraryGroupsResponse,
  LibraryDestinationQuery,
  LibraryDestinationResponse,
  LibraryRenamePreviewResponse,
  LibrarySearchQuery,
  LibrarySearchResponse,
  LibrarySummaryResponse,
} from './schemas/library';
import {
  ImportAdoptBody,
  ImportAdoptResponse,
  ImportScanBody,
  ImportScanResponse,
} from './schemas/library-import';
import {
  QualityProfileCreateBody,
  QualityProfileDeleteConflict,
  QualityProfileDeleteResponse,
  QualityProfilePatchBody,
  QualityProfileRow,
  QualityProfilesListResponse,
} from './schemas/quality-profiles';
import {
  ReadarrAuthor,
  ReadarrAuthorLookupResult,
  ReadarrAuthorPostBody,
  ReadarrAuthorPutBody,
  ReadarrBook,
  ReadarrBookLookupResult,
  ReadarrBookPostBody,
  ReadarrBookPutBody,
  ReadarrCommandPostBody,
  ReadarrCommandRecord,
  ReadarrErrorResponse,
  ReadarrHealthResponse,
  ReadarrHistoryResponse,
  ReadarrLookupQuery,
  ReadarrMetadataProfile,
  ReadarrPaginationQuery,
  ReadarrQualityProfile,
  ReadarrQueueResponse,
  ReadarrRootFolder,
  ReadarrSystemStatusResponse,
} from './schemas/readarr';
import { GrabConflictResponse, ReleaseGrabBody, ReleaseGrabResponse } from './schemas/releases';
import {
  ScanGroupConfirmResponse,
  ScanGroupMatchBody,
  ScanGroupMatchResponse,
  ScanGroupRejectResponse,
  ScanGroupsResponse,
  ScanStartBody,
} from './schemas/scan';
import {
  ApiKeyGetResponse,
  ApiKeyPatchBody,
  ApiKeyPatchResponse,
  ApiKeyTestResponse,
  AutoGrabConfigResponse,
  AutoGrabPatchBody,
  AutoGrabPatchResponse,
  ComicVinePutBody,
  ComicVineSettingsResponse,
  ComicVineTestConnectionBody,
  ConnectionTestFailureResponse,
  DiscoverPutBody,
  DiscoverSettingsResponse,
  FlaresolverrSchema,
  FlaresolverrTestBody,
  GoogleBooksPutBody,
  GoogleBooksSettingsResponse,
  HousekeepingBackupsPatchBody,
  HousekeepingBackupsPatchResponse,
  HousekeepingGetResponse,
  HousekeepingJobsPatchBody,
  HousekeepingJobsPatchResponse,
  HousekeepingReleasesPatchBody,
  HousekeepingReleasesPatchResponse,
  HousekeepingVisibilityPatchBody,
  HousekeepingVisibilityPatchResponse,
  MalPutBody,
  MalSettingsResponse,
  MalTestBody,
  MatcherAdultFilterPatchBody,
  MatcherAdultFilterPatchResponse,
  MatcherAutoReplayPatchBody,
  MatcherAutoReplayPatchResponse,
  MatcherGetResponse,
  MatcherWeightsPatchBody,
  MatcherWeightsPatchResponse,
  NamingGetResponse,
  NamingPutBody,
  NamingQuery,
  NotificationsGetResponse,
  NotificationsPatchBody,
  NotificationsTestResponse,
  NytPutBody,
  NytSettingsResponse,
  NytTestBody,
  ProwlarrSettingsPutBody,
  ProwlarrSettingsResponse,
  QbtConnectionPutBody,
  QbtSettingsResponse,
  QbtTestConnectionBody,
  SearchProvidersSchema,
  TorrentClientConflictResponse,
  TorrentClientPutBody,
  TorrentClientPutResponse,
  TorrentClientSettingsResponse,
  TorrentClientTestBody,
  TorrentClientTestPathBody,
  TorrentClientTestPathResponse,
  TorrentClientTestResponse,
  SettingsOkResponse,
  SuwayomiSettingsSaveResponse,
  StoragePutBody,
  StorageSettingsResponse,
  SuwayomiSettingsResponse,
  SuwayomiSettingsSchema,
  SuwayomiSourcesResponse,
  SuwayomiTestBody,
  SuwayomiTestResponse,
  UpdatesPatchBody,
  UpdatesPatchResponse,
  PublicUrlPutBody,
  PublicUrlResponse,
} from './schemas/settings';
import {
  AudiobookshelfGetResponse,
  AudiobookshelfLibrariesResponse,
  AudiobookshelfPatchBody,
  CalibreGetResponse,
  CalibrePatchBody,
} from './schemas/settings-library-sync';
import {
  InteractiveGrabBody,
  InteractiveSearchBody,
  InteractiveSearchFailureResponse,
  InteractiveSearchResponse,
} from './schemas/search';
import {
  ManualGrabBody,
  ManualGrabResponse,
  SeriesCreateBody,
  SeriesConflictResponse,
  SeriesCreateResponse,
  SeriesCreateBookSeriesError,
  SeriesDeleteQuery,
  SeriesDetailResponse,
  SeriesChaptersResponse,
  SeriesAcquisitionResponse,
  SeriesListQuery,
  SeriesListResponse,
  SeriesPatchBody,
  SeriesReleasesResponse,
  SeriesSearchBody,
  SeriesSearchPostResponse,
  SeriesSearchQuery,
  SeriesSearchResponse,
} from './schemas/series';
import {
  NeedsGranularityChoiceResponse,
  SeriesSuwayomiLinkResponse,
  SuwayomiConfirmBody,
  SuwayomiConfirmConflictResponse,
  SuwayomiLinkResponse,
  SuwayomiLinksQuery,
  SuwayomiLinksResponse,
  SuwayomiUnlinkedResponse,
  SuwayomiMangaDetailResponse,
  SuwayomiManualLinkBody,
  SuwayomiMatchQuery,
  SuwayomiMatchResponse,
  SuwayomiProposeResponse,
  SuwayomiSearchQuery,
  SuwayomiSearchResponse,
  SuwayomiThumbnailQuery,
  SuwayomiThumbnailResponse,
  SuwayomiUnlinkResponse,
} from './schemas/suwayomi';
import {
  OauthAuthorizationServerMetadata,
  OauthAuthorizeDecisionBody,
  OauthAuthorizeDecisionResponse,
  OauthAuthorizeErrorResponse,
  OauthAuthorizeRequestQuery,
  OauthAuthorizeRequestResponse,
  OauthErrorResponse,
  OauthProtectedResourceMetadata,
  OauthRegisterBody,
  OauthRegisterResponse,
  OauthRevokeBody,
  OauthTokenBody,
  OauthTokenResponse,
} from './schemas/oauth';

const SeriesIdParam = { id: z.coerce.number().int() };
const LinkSeriesIdParam = { seriesId: z.coerce.number().int() };
const SuwayomiMangaIdParam = { mangaId: z.coerce.number().int() };
const ReleaseIdParam = { id: z.coerce.number().int() };
const IndexerIdParam = { id: z.coerce.number().int() };
const QualityProfileIdParam = { id: z.coerce.number().int() };
const LibraryFileIdParam = { id: z.coerce.number().int() };
const LibraryGroupIdParam = { id: z.coerce.number().int() };
const BookSeriesIdParam = { id: z.coerce.number().int() };
const BookSeriesMemberParam = { id: z.coerce.number().int(), seriesId: z.coerce.number().int() };
const JobIdParam = { id: z.coerce.number().int() };
const DirHashParam = {
  dirHash: z.string().describe('Directory hash from GET /api/scan/groups (`groups[n].dirHash`).'),
};
// The route handlers accept any non-empty string; the hash is whatever
// qBittorrent reports (a 40-char hex infohash in practice, not enforced).
const DownloadHashParam = {
  hash: z.string().describe('qBittorrent torrent hash (infohash)'),
};

/**
 * Every documented public operation. Family tasks append here; the drift
 * guard (tests/server/openapi/drift.test.ts) keeps this in lockstep with
 * the route files on disk.
 */
export const registry: OperationDef[] = [
  // ─── Series ─────────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/series',
    tag: 'Series',
    summary: 'List series, paginated, with read-state/health enrichment',
    query: SeriesListQuery,
    responses: { 200: SeriesListResponse, 400: ErrorResponse },
  },
  {
    method: 'post',
    path: '/api/series',
    tag: 'Series',
    summary: 'Add a series (per-content-type body branches)',
    description:
      'The body is a union discriminated on `contentType`. Most branches return ' +
      'the full created series row; the `light_novel` branch returns just `{ id }`. ' +
      'Every branch accepts an optional `groupId` to file the series under a ' +
      'library group (422 when the group does not exist). The `manga` and `comic` ' +
      'branches also accept an admin-only `suwayomiLink` that links the new series ' +
      'to a Suwayomi manga in the same request; its outcome is returned as ' +
      '`suwayomiLink` on the 201 body (403 for non-admins, nothing created). ' +
      'A 409 (already in the library) carries the existing series `id` when it ' +
      'can be identified. `monitoring` also accepts `auto`: resolved at create ' +
      'from `status` and `totalVolumes` (finished or cancelled, or a known total ' +
      'of 1 or less, becomes `all`; otherwise `future`), and re-resolved to `all` ' +
      'when later metadata shows the series finished or a single volume. The ' +
      'stored and returned `monitoring` is always concrete. The `ebook` and ' +
      '`audiobook` branches also accept an admin-only `bookSeriesId`: after creating, ' +
      'the title joins that collection as a manual member (same move semantics as ' +
      '`POST /api/book-series/{id}/members`) and the 201 body carries `bookSeries`. ' +
      '404 `book-series-not-found` for an unknown id and 422 ' +
      '`book-series-content-type-mismatch` for a collection of another content type ' +
      '(nothing is created either way); 400 when sent on another content type.',
    body: SeriesCreateBody,
    responses: {
      201: SeriesCreateResponse,
      400: ErrorResponse,
      403: MessageResponse,
      404: SeriesCreateBookSeriesError,
      409: SeriesConflictResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/series/search',
    tag: 'Series',
    summary: 'Metadata search across providers',
    description:
      'Federated metadata search; the provider is selected by `contentType` ' +
      '(AniList, ComicVine, OpenLibrary, Audnex). Manga responses use `hits`; ' +
      'the other content types use `results`. 503 only on `contentType=comic` ' +
      'when ComicVine is not configured.',
    query: SeriesSearchQuery,
    responses: {
      200: SeriesSearchResponse,
      400: ErrorResponse,
      502: ErrorResponse,
      503: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/series/search',
    tag: 'Series',
    summary: 'Manga metadata search (legacy body-based form)',
    description:
      'Searches manga only (AniList with MangaDex completion fallback). ' +
      'Prefer `GET /api/series/search?contentType=manga`.',
    body: SeriesSearchBody,
    responses: { 200: SeriesSearchPostResponse, 400: ErrorResponse, 502: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/series/{id}',
    tag: 'Series',
    summary: 'Series detail',
    description:
      'Returns the full series row plus enrichment fields (`title`, `monitored`, ' +
      '`volumes`, `downloaded`, `groupPath`, `volumesList`). Also includes ' +
      '`hydrating: true` while any background job (metadata/volume hydrate, ' +
      'chapter sync, import) is still active for this series. Clients should ' +
      'poll until `hydrating` is false to pick up freshly-enriched data. ' +
      '`files` summarises the library files (count, bytes, formats), `currentDir` ' +
      'is where they actually live and `suwayomiConfigured` says whether a ' +
      'Suwayomi server is set up. Volume `status` is `imported`, `downloading` ' +
      '(with `downloadPct`), `unaired` or `wanted`. Ebook and audiobook titles ' +
      'also carry `bookSeries` (the collection they belong to, or null).',
    params: SeriesIdParam,
    responses: { 200: SeriesDetailResponse, 400: ErrorResponse, 404: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/series/{id}/chapters',
    tag: 'Series',
    summary: 'Chapters with on-disk and read state',
    description:
      'Every known chapter in order, with whether it is on disk, being ' +
      'downloaded, a loose chapter file not yet inside a volume file, read by ' +
      'the current user, and the library file to open. Needs a signed-in user ' +
      '(session or Bearer); 401 otherwise.',
    params: SeriesIdParam,
    responses: {
      200: SeriesChaptersResponse,
      400: ErrorResponse,
      401: ErrorResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/series/{id}/acquisition',
    tag: 'Series',
    summary: 'Live acquisition state per volume or chapter',
    description:
      'One entry per volume (or chapter, for chapter-granularity series) with a ' +
      'derived `state`: owned, importing, downloading, queued, searching, missing, ' +
      'upcoming or unmonitored. Downloading units carry live `progress` (0-1), ' +
      '`speedBps` and `etaSeconds` when the client reports them. `jobs` says ' +
      'whether a search, import or hydrate is running. Needs a signed-in user ' +
      '(session or Bearer); 401 otherwise. Never cached.',
    params: SeriesIdParam,
    responses: {
      200: SeriesAcquisitionResponse,
      400: ErrorResponse,
      401: ErrorResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/series/{id}',
    tag: 'Series',
    summary: 'Update monitoring/root/profile fields; move between library groups',
    description:
      'Admin only (401 when not signed in, 403 for a member). ' +
      '`groupId` moves the series into a library group (`null` ungroups); ' +
      '422 when the group does not exist. ' +
      'Changing `monitoring` to anything but `none` queues a release search for the series. ' +
      'When a title or the group changed, `misplacedFiles` says how many tracked files ' +
      'a rename would now move (nothing is moved).',
    params: SeriesIdParam,
    body: SeriesPatchBody,
    responses: {
      200: SeriesPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/series/{id}',
    tag: 'Series',
    summary: 'Delete a series',
    description:
      'Admin only (401 when not signed in, 403 for a member). ' +
      'Cascades to volumes, chapters, releases, downloads, and library-file ' +
      'rows. With `deleteFiles=true` the series folder (or its individual ' +
      'tracked files, when the folder is shared or outside the library root) ' +
      'is deleted from disk and the series torrents are removed from ' +
      'qBittorrent with their data (best-effort). A disk failure returns 500 ' +
      'and leaves the series intact; retrying is safe. By default files on ' +
      'disk are not touched.',
    params: SeriesIdParam,
    query: SeriesDeleteQuery,
    responses: {
      204: null,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      500: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/series/{id}/releases',
    tag: 'Series',
    summary: 'Releases found for the series',
    description:
      'Annotated with ownership (`none` | `in-library` | `downloading`) and ' +
      'the source indexer. `suwayomiStale` is true for a Suwayomi release that ' +
      "cannot be grabbed (not from the series' confirmed link, there is none, " +
      'or the series is volume-based with no chapters mapped to volumes); it is ' +
      'false for every other release. Capped at 200 rows: highest score first ' +
      '(unscored last), newest first among equal scores.',
    params: SeriesIdParam,
    responses: { 200: SeriesReleasesResponse, 400: ErrorResponse, 404: ErrorResponse },
  },
  {
    method: 'post',
    path: '/api/series/{id}/manual-grab',
    tag: 'Series',
    summary: 'Grab a user-supplied magnet/torrent for the series',
    description:
      'Accepts JSON `{ magnet }` or a multipart form upload with a `torrent` ' +
      'file field (max 2 MiB). 409 when the torrent is already active or ' +
      'imported (body carries `code` `duplicate-grab` and `downloadId`); 503 when qBittorrent ' +
      'is unconfigured; 502 when the qBittorrent add fails. Admin only: 401 ' +
      'when not signed in, 403 for a member.',
    params: SeriesIdParam,
    body: ManualGrabBody,
    responses: {
      201: ManualGrabResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: GrabConflictResponse,
      502: ErrorResponse,
      503: ErrorResponse,
    },
  },

  // ─── Search ─────────────────────────────────────────────────────────────────
  {
    method: 'post',
    path: '/api/search/interactive',
    tag: 'Search',
    summary: 'Interactive indexer search for a series',
    description:
      'Forces a fresh poll of every enabled indexer covering the series ' +
      "content type (doesn't use cached releases). Matching results are " +
      'upserted into the releases table as a side effect, so subsequent grabs ' +
      'work. Every result is remembered for a few hours for the caller and this ' +
      'series, so POST /api/search/interactive/grab can grab it. ' +
      'Results are sorted matches-first (score desc), then by seeders. ' +
      '502 only when every indexer searched for the content type failed all ' +
      'its queries AND zero items were collected.',
    body: InteractiveSearchBody,
    responses: {
      200: InteractiveSearchResponse,
      400: ErrorResponse,
      404: ErrorResponse,
      500: ErrorResponse,
      502: InteractiveSearchFailureResponse,
    },
  },
  {
    method: 'post',
    path: '/api/search/interactive/grab',
    tag: 'Search',
    summary: 'Force-grab an interactive search result',
    description:
      'Grabs a result straight from an interactive search - including ' +
      'non-matching results, which have no release row yet. Pass the `item` ' +
      'and `parsed` objects back verbatim from the search response; the route ' +
      'upserts the release row and sends it to qBittorrent. 409 when the ' +
      'release already has an active download (body carries `code`: ' +
      '`already-grabbed` | `duplicate-grab` | `suwayomi-not-linked`, and ' +
      '`downloadId` of the blocking download for the first two). `force: true` ' +
      '("grab anyway") revives the release\'s own failed or superseded download ' +
      'and lifts its rejection (201); a row owned by another release still ' +
      'answers 409. 503 when ' +
      'qBittorrent is unconfigured; 502 when the qBittorrent add fails. ' +
      'Members may grab only a result their own recent interactive search of ' +
      'this series returned (or a release the indexers already stored) with its ' +
      'link unchanged; any other link is a free-form grab, which is admin-only: ' +
      '403 for a member, 401 when not signed in. An offered result is filed as ' +
      'the search showed it (series, title, parsed target and score come from ' +
      'the server, not the body); a stored release is grabbed as stored. ' +
      'Members get 403 for a release already filed under another series. A ' +
      'release with a download in flight is never rewritten (the grab answers 409).',
    body: InteractiveGrabBody,
    responses: {
      201: ReleaseGrabResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: GrabConflictResponse,
      502: ErrorResponse,
      503: ErrorResponse,
    },
  },

  // ─── Releases ───────────────────────────────────────────────────────────────
  {
    method: 'post',
    path: '/api/releases/{id}/grab',
    tag: 'Releases',
    summary: 'Grab a found release',
    description:
      'Sends the release to its download client (qBittorrent, or Suwayomi for ' +
      'a Suwayomi chapter release) and inserts a download row. The optional ' +
      'body `{ force: true }` ("grab anyway") revives the release\'s own failed ' +
      'or superseded download row (re-adding it to the client, lifting a ' +
      'rejection) and answers 201 as usual; a row owned by a different release ' +
      'still answers 409 `duplicate-grab`. 409 when the release already has an active download, or when a ' +
      "Suwayomi release is not from the series' current confirmed link (or the " +
      'series is excluded by the granularity choice); the 409 body carries ' +
      '`code` (`already-grabbed` | `duplicate-grab` | `suwayomi-not-linked`) and, ' +
      'for the first two, `downloadId` of the blocking download; 503 when ' +
      'qBittorrent is unconfigured; 502 when the add fails or the hash never ' +
      'appears in the qBittorrent category.',
    params: ReleaseIdParam,
    body: ReleaseGrabBody,
    responses: {
      201: ReleaseGrabResponse,
      400: ErrorResponse,
      404: ErrorResponse,
      409: GrabConflictResponse,
      502: ErrorResponse,
      503: ErrorResponse,
    },
  },

  // ─── Downloads ──────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/downloads',
    tag: 'Downloads',
    summary: 'Live downloads list',
    description:
      'Activity feed: download rows joined with their release + series, ' +
      'newest first, capped at 200. `?seriesId` narrows it to one series ' +
      '(filtered before the cap). Each row carries its `client` and ' +
      '`clientRef`; `qbtHash` is a deprecated alias of `clientRef`. Active ' +
      'qBittorrent rows are enriched best-effort with live transfer stats ' +
      '(progress/speed/ETA/seeds) - null when qBittorrent is unconfigured or ' +
      'unreachable. Suwayomi rows report their persisted `progress` and carry ' +
      "`suwayomiSourceName` (the series' linked source; null otherwise). " +
      '`clients.torrent` names the active torrent client and says how the ' +
      'live-stats call went (`ok`, `unreachable` with `error`, `not-configured`, ' +
      'or `idle` when no row is active so the client was not asked).',
    query: DownloadsListQuery,
    responses: { 200: DownloadsListResponse, 400: MessageResponse },
  },
  {
    method: 'get',
    path: '/api/downloads/counts',
    tag: 'Downloads',
    summary: 'Download counts for the Activity badge',
    description:
      'Cheap counts polled by the Activity nav badge: `active` (queued, ' +
      'downloading or importing), `failed`, and `failedRecent` (failed rows ' +
      'within the last 24 hours).',
    responses: { 200: DownloadsCountsResponse },
  },
  {
    method: 'delete',
    path: '/api/downloads/history',
    tag: 'Downloads',
    summary: 'Clear download history',
    description:
      'Admin only. Deletes all imported and failed download rows; active rows ' +
      'and completed rows (still waiting for their import) are kept. The ' +
      'cleared torrents are never adopted again. Error responses use the ' +
      '`{ message }` envelope.',
    responses: { 200: HistoryClearResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'delete',
    path: '/api/downloads/{hash}',
    tag: 'Downloads',
    summary: 'Remove a download',
    description:
      'Admin only. `{hash}` is the download `clientRef` (a torrent hash, or ' +
      '`mangaId:chapterId` for Suwayomi, percent-encoded). Cancels a download: ' +
      'removes it (with files) from its owning client AND deletes the download ' +
      'row. `?deleteFiles=false` skips the client removal (the torrent and its ' +
      'files stay in the client; bookkeeprr only stops tracking it). Both steps ' +
      'are best-effort and idempotent - a failed client removal still clears the ' +
      'row (200). A ref with no row is removed from the active torrent client; a ' +
      'detached row only has its row cleared. Error responses use the `{ message }` envelope.',
    params: DownloadHashParam,
    query: DownloadDeleteQuery,
    responses: {
      200: OkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/downloads/{hash}/pause',
    tag: 'Downloads',
    summary: 'Pause a download',
    description:
      'Admin only. Pauses the torrent in qBittorrent (`torrents/pause` on 4.x, ' +
      '`torrents/stop` on 5.x). A paused torrent is never treated as stalled; ' +
      '`GET /api/downloads` reports it with `paused: true`. 409 `not-supported` for a ' +
      'Suwayomi download (`{hash}` is its percent-encoded `clientRef`). 502 when ' +
      'qBittorrent is unconfigured or the call fails. The 401/403/502 responses ' +
      'use the `{ message }` envelope.',
    params: DownloadHashParam,
    responses: {
      200: OkResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: NotSupportedResponse,
      502: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/downloads/{hash}/resume',
    tag: 'Downloads',
    summary: 'Resume a download',
    description:
      'Admin only. Resumes the torrent in qBittorrent (`torrents/resume` on 4.x, ' +
      '`torrents/start` on 5.x). 409 `not-supported` for ' +
      'a Suwayomi download (`{hash}` is its percent-encoded `clientRef`). 502 ' +
      'when qBittorrent is unconfigured or the call fails. The 401/403/502 ' +
      'responses use the `{ message }` envelope.',
    params: DownloadHashParam,
    responses: {
      200: OkResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: NotSupportedResponse,
      502: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/downloads/{hash}/retry',
    tag: 'Downloads',
    summary: 'Re-search a failed download',
    description:
      'Admin only. `{hash}` is the download `clientRef` (percent-encoded). Only ' +
      '`failed` rows qualify (409 otherwise or when a concurrent retry claimed the ' +
      'row first, row untouched; 404 for an unknown ref). A stalled torrent or a ' +
      'health-rejected release is rejected and removed from its client with its ' +
      'files; any other failure (including a stalled Suwayomi chapter) is removed ' +
      'without files and its grab backoff is cleared. Client removal is ' +
      'best-effort. The row becomes `superseded` and a release search is queued ' +
      'for the series (`queued` is false when the release has no series or the ' +
      'series is unmonitored). Error responses use the `{ message }` envelope.',
    params: DownloadHashParam,
    responses: {
      200: DownloadRetryResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
      409: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/downloads/retry-failed',
    tag: 'Downloads',
    summary: 'Re-search all failed downloads',
    description:
      'Admin only. Retries every `failed` row (or only those whose `errorKind` ' +
      'matches `kind`) exactly like the per-download retry, then queues one ' +
      'release search per distinct monitored series. The body is optional. Error ' +
      'responses use the `{ message }` envelope.',
    body: DownloadsRetryFailedBody,
    responses: {
      200: DownloadsRetryFailedResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/downloads/pause-all',
    tag: 'Downloads',
    summary: 'Pause everything',
    description:
      'Admin only. Pauses every torrent across the per-content-type ' +
      "'bookkeeprr-*' qBittorrent categories. 502 when qBittorrent is " +
      'unconfigured or the call fails. Error responses use the `{ message }` ' +
      'envelope.',
    responses: {
      200: OkResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: MessageResponse,
    },
  },

  // ─── Indexers ───────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/indexers',
    tag: 'Indexers',
    summary: 'List configured indexers',
    description:
      'Admin only. Each row carries its per-kind config as a JSON-encoded ' +
      'string in `configJson`; secrets within (filelist `passkey`, torznab ' +
      '`apiKey`) come back masked to "". The internal "manual" sentinel ' +
      'indexer (hand-added torrents) and the "suwayomi" indexer (managed by ' +
      'the Suwayomi settings) are never listed. Error responses use the ' +
      '`{ message }` envelope.',
    responses: {
      200: IndexersListResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/indexers',
    tag: 'Indexers',
    summary: 'Add an indexer',
    description:
      'Admin only. `kind` must match `configJson.kind` (mismatch → 400); a ' +
      'body that fails schema validation returns 422. `kind` "suwayomi" or ' +
      '"manual" returns 400: those rows are created by bookkeeprr itself. ' +
      '401/403 use the `{ message }` envelope.',
    body: IndexerCreateBody,
    responses: {
      201: IndexerCreateResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/indexers/{id}',
    tag: 'Indexers',
    summary: 'Update indexer config/enabled/name',
    description:
      'Admin only. `configJson.kind` must match the existing row (sending a ' +
      'filelist body to a nyaa row returns 400). Blank secrets ("" for ' +
      'filelist `passkey` / torznab `apiKey`) leave the stored value ' +
      'unchanged - the GET route masks secrets to "", so a save that did not ' +
      're-enter one keeps the stored secret. 409 when the body sets `enabled` on ' +
      'the `suwayomi` indexer (it follows the Suwayomi settings). 401/403 use the ' +
      '`{ message }` envelope.',
    params: IndexerIdParam,
    body: IndexerPatchBody,
    responses: {
      200: OkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: ErrorResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/indexers/{id}',
    tag: 'Indexers',
    summary: 'Delete an indexer',
    description:
      'Admin only. 401/403 use the `{ message }` envelope. 409 for the ' +
      'Suwayomi indexer, which is managed by the Suwayomi settings and cannot ' +
      'be deleted (disable Suwayomi instead).',
    params: IndexerIdParam,
    responses: {
      200: OkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/indexers/prowlarr/sync',
    tag: 'Indexers',
    summary: 'Sync indexers from Prowlarr',
    description:
      'Admin only. When the body carries both `url` and `apiKey` the ' +
      'connection is persisted first; otherwise the stored connection is ' +
      'used. Mirrors every Prowlarr indexer as a managed torznab row ' +
      '(adds/updates/disables). 502 when Prowlarr is unreachable or not ' +
      'configured. 401/403 use the `{ message }` envelope.',
    body: ProwlarrSyncBody,
    responses: {
      200: ProwlarrSyncResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/indexers/prowlarr/test',
    tag: 'Indexers',
    summary: 'Test the Prowlarr connection',
    description:
      'Admin only. Blank/absent `url`/`apiKey` fall back to the stored ' +
      'connection so a test works without re-entering the masked key; 400 ' +
      'when neither the body nor the store yields both. 502 when the ' +
      'connection test fails. 401/403 use the `{ message }` envelope.',
    body: ProwlarrTestBody,
    responses: {
      200: OkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/indexers/torznab/caps',
    tag: 'Indexers',
    summary: "Probe a Torznab endpoint's caps",
    description:
      'Admin only. Fetches `t=caps` from the endpoint and returns its ' +
      'category tree. Send `apiKey: ""` plus `indexerId` to fall back to ' +
      "that row's stored key (the edit form masks it); 400 when no key is " +
      'available. 502 when the probe fails. 401/403 use the `{ message }` ' +
      'envelope.',
    body: TorznabCapsBody,
    responses: {
      200: TorznabCapsResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ErrorResponse,
    },
  },

  // ─── Library ────────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/library/summary',
    security: 'bearer',
    tag: 'Library',
    summary: 'Aggregate library counts',
    description:
      'Returns `{ total, monitored, missing }` series counts. Bearer-only: ' +
      'requires a mobile API token (`Authorization: Bearer …`); session ' +
      'cookies are not accepted on this endpoint.',
    responses: { 200: LibrarySummaryResponse, 401: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/library/search',
    tag: 'Library',
    summary: 'Search what is already in the library',
    description:
      'Case-insensitive substring search over series (English, romaji and ' +
      'native titles, author), collections (name, member-series authors) and ' +
      'library groups (name). Each section is ranked exact title, title prefix, ' +
      'title substring, alternate title, then author, and capped at `limit`. ' +
      '`matchedField` / `matchedText` say which value matched. Series hits ' +
      "carry owned/total, the direct group, and the caller's in-progress " +
      '`resume` readable (null for the X-Api-Key system actor). Accepts any ' +
      'credential, including a mobile Bearer token. 400 when `q` is empty ' +
      'after trimming or `limit` is out of range.',
    query: LibrarySearchQuery,
    responses: { 200: LibrarySearchResponse, 400: ErrorResponse, 401: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/library/destination',
    tag: 'Library',
    summary: 'Where imported files of a content type go',
    description:
      'Returns the effective library directory for `contentType`: the per-type ' +
      'library root override when set, otherwise `<media root>/<type folder>`. ' +
      'Imports place each series in its own folder (from the naming template) ' +
      'under this directory. Add forms show it as a read-only preview. Accepts ' +
      'any credential, including a mobile Bearer token. 400 for an unknown ' +
      'content type.',
    query: LibraryDestinationQuery,
    responses: { 200: LibraryDestinationResponse, 400: ErrorResponse, 401: ErrorResponse },
  },
  {
    method: 'post',
    path: '/api/library/health-scan',
    tag: 'Library',
    summary: 'Enqueue a health scan',
    description:
      'Admin only. Enqueues a background `library_health_scan` job that opens ' +
      'every library file with the reader probers and deletes / re-grabs ' +
      'corrupt or wrong-format content. Poll `GET /api/jobs/{jobId}` for ' +
      'progress. 409 (with the existing job id) when a health scan is already ' +
      'pending/running. 401/403 use the `{ message }` envelope.',
    responses: {
      202: JobEnqueuedResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: JobConflictResponse,
    },
  },
  {
    method: 'get',
    path: '/api/library/rename-all',
    tag: 'Library',
    summary: 'Preview rename-all (dry run)',
    description:
      'Admin only. Computes the rename plan for every series and returns only ' +
      'those with pending changes; nothing is written to disk. Series whose ' +
      'plan cannot be computed are skipped from the preview. 401/403 use the ' +
      '`{ message }` envelope.',
    responses: {
      200: LibraryRenamePreviewResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/library/rename-all',
    tag: 'Library',
    summary: 'Enqueue rename-all',
    description:
      'Admin only. Enqueues a background `library_rename_all` job that ' +
      're-applies the naming templates to every series on disk. Poll ' +
      '`GET /api/jobs/{jobId}` for progress. 409 (with the existing job id) ' +
      'when a rename-all is already pending or running. 401/403 use the ' +
      '`{ message }` envelope.',
    responses: {
      202: JobEnqueuedResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: JobConflictResponse,
    },
  },
  {
    method: 'get',
    path: '/api/library/groups',
    tag: 'Library',
    summary: 'List library groups',
    description:
      'Every group with its display `path` (ancestor names joined with ' +
      "`' / '`), RECURSIVE `seriesCount` (members of subgroups count into " +
      'the ancestor), and direct-children `subgroupCount`.',
    responses: { 200: LibraryGroupsResponse },
  },
  {
    method: 'post',
    path: '/api/library/groups',
    tag: 'Library',
    summary: 'Create a library group',
    description:
      'Admin only. Omit `parentId` for a root group. Sibling names must be ' +
      'unique - 409 on a conflict; 422 when `parentId` does not exist. ' +
      '401/403 use the `{ message }` envelope.',
    body: LibraryGroupCreateBody,
    responses: {
      201: LibraryGroupRow,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: ErrorResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/library/groups/{id}',
    tag: 'Library',
    summary: 'Rename / reparent a library group',
    description:
      'Admin only. Send `name` and/or `parentId` (`parentId: null` moves the ' +
      'group to the root). 409 on a sibling-name conflict; 422 when the ' +
      'reparent would create a cycle or the group/parent does not exist. ' +
      '`misplacedFiles` counts tracked files of series in the group tree that a ' +
      'rename would now move (nothing is moved). ' +
      '401/403 use the `{ message }` envelope.',
    params: LibraryGroupIdParam,
    body: LibraryGroupPatchBody,
    responses: {
      200: LibraryGroupPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: ErrorResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/library/groups/{id}',
    tag: 'Library',
    summary: 'Delete a library group (recursive cascade)',
    description:
      'Admin only. **Recursive cascade**: deletes the group, every subgroup ' +
      'beneath it, AND every member series record - each series goes through ' +
      'the regular series-delete path, so its volumes, files, and downloads ' +
      'cascade exactly like a manual delete. **Disk files are untouched.** ' +
      'Returns the deleted-group and deleted-series counts. 422 on an ' +
      'unknown id. 401/403 use the `{ message }` envelope.',
    params: LibraryGroupIdParam,
    responses: {
      200: LibraryGroupDeleteResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/library-files/{id}/reroute',
    tag: 'Library',
    summary: 'Re-route a misfiled library file',
    description:
      'Moves an existing library file to a different series and volume/chapter, ' +
      'renaming it on disk with the current naming template. Exactly one of ' +
      '`volumeNumber` / `chapterNumber` must be sent. 409 with `code` ' +
      '`destination-exists` when a different file is already at the rendered path, or ' +
      '`same-destination` when the file is already there; a file already tracked in the ' +
      'same target volume or chapter (a further audiobook track) is kept apart with a ' +
      'track-numbered name ("Title - 01.mp3") so playback order survives the move. 404 with ' +
      '`code` `file-not-found` (unknown library file), `series-not-found` (unknown target ' +
      'series) or `source-missing` (the file is gone from disk). 400 with `code` ' +
      '`unit-not-allowed` when a chapter is sent for an ebook or audiobook series ' +
      '(books and audiobooks only take `volumeNumber`). Admin only: 401 when not signed in, ' +
      '403 `{ message, code: "forbidden" }` for a member.',
    params: LibraryFileIdParam,
    body: LibraryFileRerouteBody,
    responses: {
      200: LibraryFileRerouteResponse,
      400: LibraryFileRerouteError,
      401: MessageResponse,
      403: MessageResponse.extend({ code: z.literal('forbidden').optional() }),
      404: LibraryFileRerouteError,
      409: LibraryFileRerouteError,
      500: ErrorResponse,
    },
  },

  // ─── Library import ─────────────────────────────────────────────────────────
  {
    method: 'post',
    path: '/api/library/import/scan',
    tag: 'Library',
    summary: 'Scan library roots (or one folder) for untracked files and suggest metadata matches',
    description:
      'Admin only. Scans every configured library root, or the absolute folder in ' +
      'the optional body `path`, for files not yet tracked as library_file rows. ' +
      'Books and light novels are one item per file; manga, comics and audiobooks ' +
      'one item per title folder (volume and disc subfolders roll up; ' +
      '`Author/Title` audiobooks read "Author - Title"); loose files in a root are ' +
      'one item each. Items of a series already in the library are matched ' +
      'locally; the rest query the provider for their content type (books: ' +
      'OpenLibrary/Google Books, audiobooks: iTunes, manga: AniList, comics: ' +
      'ComicVine or AniList), at most 8 at a time. Provider failures are ' +
      'swallowed - `best` is null when nothing matches. 400 for a bad body or a ' +
      'path that is not an absolute readable folder. 401/403 use the `{ message }` envelope.',
    body: ImportScanBody,
    responses: {
      200: ImportScanResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/library/import',
    tag: 'Library',
    summary: 'Adopt confirmed import rows into the library',
    description:
      'Admin only. Accepts a list of confirmed import rows (each pairing an ' +
      'on-disk item with a chosen metadata candidate), then creates (or reuses) ' +
      'the series record and inserts a library_file row per file. A created ' +
      'series goes into the row `groupId`; with `structure: "mirror"` the ' +
      'folders between `scanRoot` (default: the library folder) and its series ' +
      'folder become nested groups under it, created when missing. Fully ' +
      'idempotent - re-running the same rows creates 0 new rows. Rows that fail ' +
      '(for example a manga matched to a book provider) are skipped rather than ' +
      'aborting the batch - they appear in the `skipped` array with a reason. Returns the number of newly inserted library_file ' +
      'rows, the deduplicated series ids touched, and any skipped rows. ' +
      '401/403 use the `{ message }` envelope.',
    body: ImportAdoptBody,
    responses: {
      200: ImportAdoptResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },

  // ─── Book series ────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/book-series',
    tag: 'Book series',
    summary: 'List book series',
    description:
      'Returns all book series, optionally filtered by `contentType` ' +
      '(`ebook` | `audiobook`). Each entry includes `memberCount` (the number ' +
      'of library series linked to this book series). 400 when `contentType` ' +
      'is not a valid book-series content type.',
    query: z.object({ contentType: BookSeriesContentType.optional() }),
    responses: { 200: BookSeriesListResponse, 400: ErrorResponse },
  },
  {
    method: 'post',
    path: '/api/book-series',
    tag: 'Book series',
    summary: 'Create a book series',
    description:
      'Admin only. Creates a book series with `contentType` restricted to ' +
      '`ebook` or `audiobook`. `source` is set to `manual`; `memberCount` in ' +
      'the response is always `0` at creation time. ' +
      '400 on body validation failure. 401/403 use the `{ message }` envelope.',
    body: CreateBookSeriesBody,
    responses: {
      201: BookSeriesSummaryResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/book-series/{id}',
    tag: 'Book series',
    summary: 'Book series detail with merged books list',
    description:
      'Returns full detail for a book series. The `books` array merges owned ' +
      'library members with unmatched saga entries: entries matched by ' +
      '`externalRef` (isbn/asin) or title+position become owned entries; ' +
      'members with no matching entry are appended as owned orphans. The list ' +
      'is sorted by position (nulls last).',
    params: BookSeriesIdParam,
    responses: {
      200: BookSeriesDetailResponse,
      400: ErrorResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/book-series/{id}',
    tag: 'Book series',
    summary: 'Update a book series',
    description:
      'Admin only. Updates `name`, `description`, and/or `coverUrl`. At least ' +
      'one field is required. 401/403 use the `{ message }` envelope.',
    params: BookSeriesIdParam,
    body: UpdateBookSeriesBody,
    responses: {
      200: BookSeriesSummaryResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/book-series/{id}',
    tag: 'Book series',
    summary: 'Delete a book series',
    description:
      'Admin only. Removes the book series, its member links, and its saga ' +
      'entries. The linked library series themselves are not deleted. ' +
      '401/403 use the `{ message }` envelope.',
    params: BookSeriesIdParam,
    responses: {
      200: BookSeriesDeleteResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/book-series/{id}/members',
    tag: 'Book series',
    summary: 'Assign a library series to a book series',
    description:
      'Admin only. Assign means move: a title lives in one collection, so any ' +
      'membership in another collection is removed in the same transaction. ' +
      'Re-assigning a series that is already a member updates its position ' +
      '(idempotent, never 409) and the link becomes `manual`. Returns the ' +
      'refreshed detail plus `moved` (the collections the title left; empty ' +
      'when none). 422 when the library series does not exist or its content ' +
      'type does not match the book series; nothing changes in that case. ' +
      '401/403 use the `{ message }` envelope.',
    params: BookSeriesIdParam,
    body: AddMemberBody,
    responses: {
      200: BookSeriesAddMemberResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/book-series/{id}/members/{seriesId}',
    tag: 'Book series',
    summary: 'Unassign a library series from a book series',
    description:
      'Admin only. Removes the member link between a library series and this ' +
      'book series. Idempotent: deleting a series that is not a member is a ' +
      'no-op and returns 200. 401/403 use the `{ message }` envelope.',
    params: BookSeriesMemberParam,
    responses: {
      200: BookSeriesMemberDeleteResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/book-series/{id}/refresh',
    tag: 'Book series',
    summary: 'Trigger detection refresh for a book series (scaffold)',
    description:
      'Admin only. Enqueues a background detection refresh for the book series. ' +
      'Returns 202 immediately. ' +
      'NOTE: detection job wiring lands in a later task - this endpoint is a ' +
      'scaffold that accepts and acknowledges the request without enqueuing yet. ' +
      '401/403 use the `{ message }` envelope.',
    params: BookSeriesIdParam,
    responses: {
      202: BookSeriesRefreshResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/book-series/match-candidates',
    tag: 'Book series',
    summary: 'Discover book-series candidates for a selection or query',
    description:
      'Admin only. Candidate discovery for the convert-to-collection flow. ' +
      'Provide `seriesIds` to auto-match: detection runs across the selected ' +
      'titles and candidates are ranked by how many titles agree ' +
      '(`matchedSeriesIds`). Provide `query` to search providers by free text ' +
      '(Google Books + Open Library for ebooks, iTunes for audiobooks). ' +
      'Best-effort: a partial provider outage shrinks the list and zero ' +
      'candidates is a normal 200 (the providers answered with nothing). A ' +
      '`query` where every provider failed or timed out is 422 `{ error, code: ' +
      '"providers-unavailable" }`. Also 422 when a series id does not exist or ' +
      'does not match `contentType`. 401/403 use the `{ message }` envelope.',
    body: MatchCandidatesBody,
    responses: {
      200: MatchCandidatesResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/book-series/convert',
    tag: 'Book series',
    summary: 'Convert existing titles into a book series',
    description:
      'Admin only. Atomically converts the selected standalone titles into a ' +
      'collection. With `candidate` (from match-candidates): creates the ' +
      'collection with the provider metadata, or merges into an existing ' +
      'collection carrying the same `externalId`; members are linked with ' +
      'linkSource `manual` and positioned by catalogue matching; titles ' +
      'already in another collection are moved (reported in `moved`). With ' +
      '`manualName`: creates a blank manual collection. With ' +
      '`targetBookSeriesId`: merges the titles into that existing collection ' +
      '(any source; its metadata is untouched; `merged` is true). Exactly one of ' +
      '`candidate`/`manualName`/`targetBookSeriesId` is required (400 otherwise). ' +
      'Idempotent. 404 `book-series-not-found` for an unknown `targetBookSeriesId`. ' +
      '422 when a series id does not exist or content types mismatch. ' +
      '401/403 use the `{ message }` envelope.',
    body: ConvertToBookSeriesBody,
    responses: {
      200: ConvertToBookSeriesResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/book-series/{id}/match',
    tag: 'Book series',
    summary: 'Match a book series to a provider saga',
    description:
      'Admin only. Stamps the collection with a confirmed provider identity ' +
      '(a candidate from match-candidates): overwrites name, source, ' +
      'externalId, cover, description and totalBooks, replaces the catalogue ' +
      'entries, and back-fills member positions without touching manually-set ' +
      'ones. Returns the refreshed detail. 404 when the collection does not ' +
      'exist; 409 (`existingBookSeriesId`) when another collection already ' +
      'holds that provider identity; 422 when the candidate content type does ' +
      'not match. 401/403 use ' +
      'the `{ message }` envelope.',
    params: BookSeriesIdParam,
    body: MatchBookSeriesBody,
    responses: {
      200: BookSeriesDetailResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: ErrorResponse,
      422: ErrorResponse,
    },
  },

  // ─── Scan ───────────────────────────────────────────────────────────────────
  {
    method: 'post',
    path: '/api/scan',
    tag: 'Scan',
    summary: 'Kick a library scan',
    description:
      'Enqueues a `library_scan` job over `rootPath`. Poll ' +
      '`GET /api/jobs/{jobId}` until the job is terminal, then review the ' +
      'unmatched groups via `GET /api/scan/groups`. Optional `targetGroupId` ' +
      "+ `structure` ('flat' default | 'mirror') ride the scan session " +
      'through to confirm: newly created series are filed into the target ' +
      'group (flat) or into groups mirroring the folder tree under it ' +
      '(mirror); pre-existing matched series keep their group. 400 when ' +
      '`rootPath` is missing or not readable; 409 (with the existing job id) ' +
      'when a library scan is already pending/running; 422 when ' +
      '`targetGroupId` does not exist. Admin only: 401 when not signed in, 403 for a member.',
    body: ScanStartBody,
    responses: {
      202: JobEnqueuedResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: JobConflictResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/scan/groups',
    tag: 'Scan',
    summary: 'Unmatched scan groups',
    description:
      'Pending scan matches grouped by directory (one group per directory), ' +
      'sorted by `dirname`. Each group carries the proposed AniList match, ' +
      'average parser confidence, per-file parsed metadata, and ' +
      '`relativeDir` (the series dir relative to the scan root - the mirror ' +
      "import preview; '' for root-level dirs or legacy rows). Paths are " +
      'absolute host paths - scrub the response if proxying to less-trusted ' +
      'users. Admin only: 401 when not signed in, 403 for a member.',
    responses: { 200: ScanGroupsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'post',
    path: '/api/scan/groups/{dirHash}/match',
    tag: 'Scan',
    summary: 'Attach an AniList match to a group',
    description:
      'Manual fix-up: looks up `anilistId` on AniList and stamps the match ' +
      'onto every pending row in the group (overriding the parser proposal). ' +
      '502 when the AniList lookup fails. Admin only: 401 when not signed in, 403 for a member.',
    params: DirHashParam,
    body: ScanGroupMatchBody,
    responses: {
      200: ScanGroupMatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      502: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/scan/groups/{dirHash}/confirm',
    tag: 'Scan',
    summary: 'Confirm a match',
    description:
      'No request body. Imports the group into the library: creates the ' +
      'series if its AniList match is not already present (then enqueues ' +
      'metadata-hydrate jobs) and registers a library-file row per file; ' +
      'files already in the library count into `skippedCount`. A NEWLY ' +
      "created series is filed per the scan session's `targetGroupId` / " +
      '`structure` (mirror materializes the folder chain between scan root ' +
      'and series dir as nested groups, find-or-create per segment); ' +
      'pre-existing matched series keep their group. 400 when the ' +
      'group has no match attached; 404 when the group is unknown or already ' +
      'resolved. Admin only: 401 when not signed in, 403 for a member.',
    params: DirHashParam,
    responses: {
      200: ScanGroupConfirmResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/scan/groups/{dirHash}/reject',
    tag: 'Scan',
    summary: 'Reject a group',
    description:
      'No request body. Marks every pending row in the group rejected so it ' +
      'no longer appears in `GET /api/scan/groups`. Admin only: 401 when not ' +
      'signed in, 403 for a member.',
    params: DirHashParam,
    responses: {
      200: ScanGroupRejectResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
    },
  },

  // ─── Jobs ───────────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/jobs',
    tag: 'Jobs',
    summary: 'Recent tasks',
    description:
      'Admin only. The 50 most recent user-facing background jobs, newest ' +
      'first (scheduler housekeeping kinds such as `qbt_watch`, `indexer_poll`, ' +
      '`indexer_poll_fanout`, `updates_check` are left out). Rows omit ' +
      '`payloadJson` / `resultJson`; poll `GET /api/jobs/{id}` for one job. ' +
      '401/403 use the `{ message }` envelope.',
    responses: { 200: JobsListResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'get',
    path: '/api/jobs/{id}',
    tag: 'Jobs',
    summary: 'Job status',
    description:
      'Admin only (403 for members). Poll a background job. The row is returned ' +
      'as-is: `payloadJson` / `resultJson` are JSON-encoded strings; timestamps are ISO strings.',
    params: JobIdParam,
    responses: {
      200: JobRow,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/jobs/run',
    tag: 'Jobs',
    summary: 'Run a job kind now',
    description:
      'Admin only. Starts draining the pending jobs of the given kind in the ' +
      'background and answers at once; `ran` is the number of due jobs it was ' +
      'started for. Self-enqueueable kinds (`qbt_watch`, `housekeeping`) get a ' +
      'fresh empty-payload job enqueued first so this works as a "run it ' +
      'now" trigger; `import` and `library_scan` only drain what something ' +
      'else already enqueued (`ran: 0` when idle). 401/403 use the ' +
      '`{ message }` envelope.',
    body: JobRunBody,
    responses: {
      200: JobRunResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },

  // ─── Quality profiles ───────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/quality-profiles',
    tag: 'Quality profiles',
    summary: 'List quality profiles',
    description:
      'Returns the array directly (not wrapped). `preferredGroupsJson` / ' +
      '`preferredLanguagesJson` are JSON-encoded string arrays.',
    responses: { 200: QualityProfilesListResponse },
  },
  {
    method: 'post',
    path: '/api/quality-profiles',
    tag: 'Quality profiles',
    summary: 'Create a quality profile',
    description:
      'Admin only. Only `name` is required; groups default to none, languages ' +
      'to `["en"]`, sizes to unbounded. 400 on an invalid body (including ' +
      '`minSizeMb` above `maxSizeMb`). Errors use the `{ message }` envelope.',
    body: QualityProfileCreateBody,
    responses: {
      201: QualityProfileRow,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/quality-profiles/{id}',
    tag: 'Quality profiles',
    summary: 'Update a quality profile',
    description:
      'Admin only. Partial merge; returns the updated row. Errors use the ' +
      '`{ message }` envelope.',
    params: QualityProfileIdParam,
    body: QualityProfilePatchBody,
    responses: {
      200: QualityProfileRow,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/quality-profiles/{id}',
    tag: 'Quality profiles',
    summary: 'Delete a quality profile',
    description:
      'Admin only. 409 `{ message, seriesCount }` for the default profile or ' +
      'one that series still use.',
    params: QualityProfileIdParam,
    responses: {
      200: QualityProfileDeleteResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
      409: QualityProfileDeleteConflict,
    },
  },
  {
    method: 'post',
    path: '/api/quality-profiles/{id}/default',
    tag: 'Quality profiles',
    summary: 'Make a quality profile the default',
    description:
      'Admin only. Clears the default flag on every other profile and sets ' +
      'it on `id`, atomically; returns the updated row. All error responses ' +
      'on this endpoint (400/401/403/404) use the `{ message }` envelope.',
    params: QualityProfileIdParam,
    responses: {
      200: QualityProfileRow,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
    },
  },

  // ─── Calendar ───────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/calendar',
    tag: 'Calendar',
    summary: 'Release calendar',
    description:
      'Every volume with a known release date inside the `[from, to)` window ' +
      '(`to` is EXCLUSIVE), sorted by date, then series title, then volume ' +
      'number. Dates are YYYY-MM-DD interpreted as UTC midnight. 400 when ' +
      'either bound is malformed or `to` is not after `from`.',
    query: CalendarQuery,
    responses: { 200: CalendarResponse, 400: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/calendar/feed',
    tag: 'Calendar',
    summary: 'iCal feed link',
    description:
      "The signed-in user's iCalendar feed link, creating its read-only token on " +
      'first use. The token only unlocks `GET /api/calendar/feed.ics`. 401 for ' +
      'the X-Api-Key system actor (no user); 403 for a personal API key or an AI agent.',
    responses: { 200: CalendarFeedResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'post',
    path: '/api/calendar/feed',
    tag: 'Calendar',
    summary: 'Replace the iCal feed link',
    description:
      "Replaces the signed-in user's feed token; the previous link stops working. " +
      'No request body. 403 for a personal API key or an AI agent.',
    responses: { 200: CalendarFeedResponse, 401: MessageResponse, 403: MessageResponse },
  },

  // ─── Settings ───────────────────────────────────────────────────────────────
  // Reads are session-gated (any authenticated user) unless noted; ALL writes
  // are admin only and return 401/403 with the `{ message }` envelope.
  {
    method: 'get',
    path: '/api/settings/torrent-client',
    tag: 'Settings',
    summary: 'Torrent client settings',
    description:
      'Admin only. The single active torrent client (`kind`, null until chosen) plus the ' +
      'qBittorrent and rTorrent connection blocks, download dir and path mappings. Passwords ' +
      'are masked to "****" ("" when unset). `leftoverCount` is the number of imported torrents ' +
      'the active client still holds (asked live; the count of imported, attached download rows ' +
      'when the client cannot be reached).',
    responses: { 200: TorrentClientSettingsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/torrent-client',
    tag: 'Settings',
    summary: 'Save torrent client settings',
    description:
      'Admin only. Full replace; a blank or "****" password keeps the stored secret only while ' +
      "that client's endpoint (qBittorrent host, port and useHttps; rTorrent url) is unchanged, " +
      'otherwise it is cleared. The rTorrent url must be http(s) without embedded credentials ' +
      '(or "") and the qBittorrent host must not contain `@` (400 telling you to use the ' +
      'username/password fields); path mappings must use absolute paths. Changing ' +
      '`kind` is refused with 409 `reason: "active"` while the old client has active downloads, ' +
      'and with 409 `reason: "leftovers"` when it still holds imported torrents unless ' +
      '`confirmClearOld` is true (those torrents are then removed from the old client, with their ' +
      'data when `deleteOldData` is true; `cleared` counts them). Imported rows whose torrent is ' +
      'already gone are detached without a prompt. If the old client cannot be reached, the 409 ' +
      'counts the imported rows and a confirmed switch detaches them with one `clearErrors` entry.',
    body: TorrentClientPutBody,
    responses: {
      200: TorrentClientPutResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: TorrentClientConflictResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/qbt',
    tag: 'Settings',
    summary: 'qBittorrent connection settings (deprecated)',
    deprecated: true,
    description:
      'Deprecated: use `GET /api/settings/torrent-client`. Reads the `qbittorrent` block. ' +
      'The stored password is masked to "****" ("" when unset).',
    responses: { 200: QbtSettingsResponse },
  },
  {
    method: 'put',
    path: '/api/settings/qbt',
    tag: 'Settings',
    summary: 'Save the qBittorrent connection (deprecated)',
    deprecated: true,
    description:
      'Deprecated: use `PUT /api/settings/torrent-client`. Admin only. Writes only the `qbittorrent` ' +
      'block and never changes the active client, except on a fresh install (no client chosen) where ' +
      'a configured qBittorrent block activates qBittorrent. Full replace. `password: ""` keeps the ' +
      'stored password (the GET route masks it) only while host, port and useHttps are unchanged; ' +
      'otherwise it is cleared. There is no null-clear. A `host` containing `@` (URL userinfo) is ' +
      'refused with 400: use the username/password fields.',
    body: QbtConnectionPutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/suwayomi',
    tag: 'Settings',
    summary: 'Suwayomi-Server connection settings',
    description:
      'Admin only. The stored password is masked to "****" ("" when unset). ' +
      '401/403 use the `{ message }` envelope.',
    responses: { 200: SuwayomiSettingsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/suwayomi',
    tag: 'Settings',
    summary: 'Save the Suwayomi-Server settings',
    description:
      'Admin only. Full replace. `password: ""` (or "****") keeps the stored ' +
      'password, unless `baseUrl` moves to a different origin, which clears ' +
      'it (send the password again); there is no null-clear. Saving drops cached Suwayomi login ' +
      'tokens and syncs the Suwayomi indexer row (enabled while Suwayomi is ' +
      'enabled with a base URL). The first enable, and a later change to the preferred sources while enabled, queues a link-proposal pass ' +
      'over every eligible series; `proposeJobId` is that job (null when none was queued). `baseUrl` must be http(s) without embedded ' +
      'credentials (400 otherwise).',
    body: SuwayomiSettingsSchema,
    responses: {
      200: SuwayomiSettingsSaveResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/suwayomi/test',
    tag: 'Settings',
    summary: 'Test the Suwayomi-Server connection',
    description:
      'Admin only. Checks the server version (minimum supported version ' +
      'enforced), the credentials (an authenticated read) and counts the ' +
      'installed sources that can download. Omitted body fields fall back to ' +
      'the stored settings; a blank password uses the stored one only when ' +
      'the URL has the same origin. 502 with `{ ok: false, error }` on ' +
      'failure (including "not configured").',
    body: SuwayomiTestBody,
    responses: {
      200: SuwayomiTestResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ConnectionTestFailureResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/suwayomi/sources',
    tag: 'Settings',
    summary: 'List installed Suwayomi sources',
    description:
      'Admin only. Sources installed in Suwayomi, for the preferred-sources ' +
      'picker (works while Suwayomi is turned off). The built-in Local source ' +
      'is never listed. 409 when no server URL is saved; 502 when the server ' +
      'cannot be reached.',
    responses: {
      200: SuwayomiSourcesResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: ErrorResponse,
      502: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/suwayomi/thumbnail',
    tag: 'Suwayomi',
    summary: 'Proxy a Suwayomi manga thumbnail',
    description:
      'Admin only. Streams a manga thumbnail from Suwayomi with the stored ' +
      'credentials (the browser cannot send them). Only ' +
      '`/api/v1/manga/<id>/thumbnail` on the configured origin is allowed (400 ' +
      'otherwise). 409 `{ error }` when Suwayomi is not configured (as the other ' +
      'Suwayomi routes); 502 when it fails or does not return an image. Cached privately for a day.',
    query: SuwayomiThumbnailQuery,
    responses: {
      200: SuwayomiThumbnailResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: ErrorResponse,
      502: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/suwayomi/manga/{mangaId}',
    tag: 'Suwayomi',
    summary: 'A Suwayomi manga with its source and chapter count',
    description:
      'Admin only. Looks the manga up in Suwayomi, which also refreshes its ' +
      'chapter list from the source, so successful results are cached for 10 ' +
      'minutes. `sourceId` and `sourceName` are empty strings when Suwayomi ' +
      'reports no source. 400 for a non-numeric id; 404 when Suwayomi does ' +
      'not know the manga; 409 when Suwayomi is not configured; 502 when ' +
      'Suwayomi fails.',
    params: SuwayomiMangaIdParam,
    responses: {
      200: SuwayomiMangaDetailResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: ErrorResponse,
      502: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/suwayomi/match',
    tag: 'Suwayomi',
    summary: 'Metadata candidates for a Suwayomi manga',
    description:
      'Admin only. Searches the metadata providers for `q` (manga: AniList, ' +
      'MyAnimeList and MangaDex as enabled in the Search Providers setting; ' +
      'comic: ComicVine) and returns up to 8 candidates, each with the ' +
      'library series it already is (a shared provider id, else the same ' +
      'title). With `sourceId` and `mangaId`, `linkedSeries` is the series ' +
      'with a confirmed link to that manga. 400 for an invalid query; 409 ' +
      'when Suwayomi is not configured.',
    query: SuwayomiMatchQuery,
    responses: {
      200: SuwayomiMatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/suwayomi/links',
    tag: 'Suwayomi',
    summary: 'List Suwayomi series links',
    description:
      'Every series -> Suwayomi manga link, oldest first, with the series title, ' +
      'cover, granularity and `needsGranularityChoice`. The pending list uses ' +
      '`status=proposed` and `status=broken`. Each row carries `matchReason`. ' +
      'Admin only; 401/403 use the `{ message }` envelope.',
    query: SuwayomiLinksQuery,
    responses: {
      200: SuwayomiLinksResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/suwayomi/unlinked',
    tag: 'Suwayomi',
    summary: 'List manga and comic series without a Suwayomi link',
    description:
      'Admin only. Manga and comic series with no link, or whose proposal was rejected ' +
      '(`rejected: true`), oldest first. Backs the "Not linked" tab of the links review page.',
    responses: { 200: SuwayomiUnlinkedResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'post',
    path: '/api/suwayomi/links/{seriesId}/confirm',
    tag: 'Suwayomi',
    summary: 'Confirm a proposed Suwayomi link',
    description:
      'Admin only. The body is optional. Only a `proposed` or `rejected` link ' +
      'can be confirmed (409 `link-not-confirmable` otherwise; re-link a broken ' +
      'one with PUT /api/series/{id}/suwayomi/link). `mangaId`, when sent, must ' +
      'match the stored proposal (409 `proposal-changed`). For a volume-' +
      'granularity series with no chapter mapped to a volume, `switchToChapters` ' +
      'is required: without it the response is 409 `{ "error": ' +
      '"needs-granularity-choice", "ownedVolumeFiles": n }` and nothing changes; ' +
      '`true` switches the series to chapters (storing `ownedThroughChapter`, ' +
      'accepted only with `true`), `false` confirms but the series gets no ' +
      'Suwayomi grabs. The switch and the confirm are one transaction. ' +
      'Confirming queues a poll of the Suwayomi indexer. 404 when the series or ' +
      'its link does not exist.',
    params: LinkSeriesIdParam,
    body: SuwayomiConfirmBody,
    responses: {
      200: SuwayomiLinkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: SuwayomiConfirmConflictResponse,
    },
  },
  {
    method: 'post',
    path: '/api/suwayomi/links/{seriesId}/reject',
    tag: 'Suwayomi',
    summary: 'Reject a Suwayomi link',
    description:
      'Admin only. The link becomes `rejected` and the proposal job leaves the ' +
      'series alone until it is linked by hand. 404 when the series or its link ' +
      'does not exist.',
    params: LinkSeriesIdParam,
    responses: {
      200: SuwayomiLinkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/suwayomi/links/{seriesId}/propose',
    tag: 'Suwayomi',
    summary: 'Re-run the link proposal for a series',
    description:
      'Admin only. Queues a background proposal for the series (202). The job ' +
      'skips series whose link is confirmed or rejected. 400 for a series that ' +
      'is not manga or comic; 409 when Suwayomi is not configured.',
    params: LinkSeriesIdParam,
    responses: {
      202: SuwayomiProposeResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/series/{id}/suwayomi/search',
    tag: 'Suwayomi',
    summary: 'Search a Suwayomi source for a series',
    description:
      'Admin only. Proxies a Suwayomi source search for the manual link ' +
      'dialog. `q` defaults to the series title. 400 for the Local source ' +
      '("0"); 409 when Suwayomi is not configured; 502 when Suwayomi fails.',
    params: SeriesIdParam,
    query: SuwayomiSearchQuery,
    responses: {
      200: SuwayomiSearchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: ErrorResponse,
      502: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/series/{id}/suwayomi/link',
    tag: 'Suwayomi',
    summary: "A series' Suwayomi link",
    description: '`link` is null when the series is not linked.',
    params: SeriesIdParam,
    responses: { 200: SeriesSuwayomiLinkResponse, 400: ErrorResponse, 404: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/series/{id}/suwayomi-cover',
    tag: 'Suwayomi',
    summary: "A series' cover from its Suwayomi link",
    description:
      'Any signed-in user. Streams the thumbnail of the Suwayomi manga the ' +
      'series is linked to (confirmed or broken link), with the stored Suwayomi ' +
      'credentials. The image comes only from the stored link; the request ' +
      'cannot name another URL. Series added from a Suwayomi source without a ' +
      'metadata match use this as their cover. 404 when the series has no such ' +
      'link; 503 when Suwayomi is not configured; 502 when it fails or does not ' +
      'return an image. Cached privately for a day.',
    params: SeriesIdParam,
    responses: {
      200: SuwayomiThumbnailResponse,
      400: ErrorResponse,
      401: MessageResponse,
      404: ErrorResponse,
      502: ErrorResponse,
      503: ErrorResponse,
    },
  },
  {
    method: 'put',
    path: '/api/series/{id}/suwayomi/link',
    tag: 'Suwayomi',
    summary: 'Link a series to a Suwayomi manga (manual pick)',
    description:
      'Admin only. Replaces any existing link (including a rejected one) and ' +
      'confirms it at once (this is how a broken link is re-linked). Applies ' +
      'the same `switchToChapters` / `ownedThroughChapter` rule as confirm (409 ' +
      '`needs-granularity-choice` with `ownedVolumeFiles`). 400 for the Local ' +
      'source, a series that is not manga or comic, or `ownedThroughChapter` ' +
      'without `switchToChapters: true`. Once linked, a series whose `coverUrl` ' +
      'is empty or an admin-only `/api/suwayomi/thumbnail` URL gets ' +
      '`/api/series/{id}/suwayomi-cover` as its cover.',
    params: SeriesIdParam,
    body: SuwayomiManualLinkBody,
    responses: {
      200: SuwayomiLinkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: ErrorResponse,
      409: NeedsGranularityChoiceResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/series/{id}/suwayomi/link',
    tag: 'Suwayomi',
    summary: 'Unlink a series from Suwayomi',
    description: 'Admin only. Idempotent: `deleted` is false when there was no link.',
    params: SeriesIdParam,
    responses: {
      200: SuwayomiUnlinkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/naming',
    tag: 'Settings',
    summary: 'Naming templates for a content type',
    description:
      'Returns only the template keys valid for the content type ' +
      '(e.g. `chapter` only where chapters exist). `contentType` defaults to ' +
      '`manga` for back-compat.',
    query: NamingQuery,
    responses: { 200: NamingGetResponse, 400: ErrorResponse },
  },
  {
    method: 'put',
    path: '/api/settings/naming',
    tag: 'Settings',
    summary: 'Save naming templates for a content type',
    description:
      'Admin only. Only the keys valid for the content type are applied; an ' +
      'empty `volume_subfolder` flattens. Template-validation failures return ' +
      '400 with `error` and the failing `position`. `misplacedFiles` counts ' +
      'tracked files of the content type that a rename would now move (nothing ' +
      'is moved).',
    query: NamingQuery,
    body: NamingPutBody,
    responses: {
      200: NamingPutResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/comicvine',
    tag: 'Settings',
    summary: 'ComicVine API key',
    description: 'Admin only. The stored key is masked to "****" ("" when unset).',
    responses: { 200: ComicVineSettingsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/comicvine',
    tag: 'Settings',
    summary: 'Save the ComicVine API key',
    description: 'Admin only. `apiKey: ""` keeps the stored key; there is no null-clear.',
    body: ComicVinePutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/googlebooks',
    tag: 'Settings',
    summary: 'Google Books API key',
    description: 'Admin only. The stored key is masked to "****" ("" when unset).',
    responses: { 200: GoogleBooksSettingsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/googlebooks',
    tag: 'Settings',
    summary: 'Save the Google Books API key',
    description: 'Admin only. `apiKey: ""` keeps the stored key; there is no null-clear.',
    body: GoogleBooksPutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/mal',
    tag: 'Settings',
    summary: 'MyAnimeList Client ID',
    description: 'Admin only. The stored Client ID is masked to "****" ("" when unset).',
    responses: { 200: MalSettingsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/mal',
    tag: 'Settings',
    summary: 'Save the MyAnimeList Client ID',
    description:
      'Admin only. `clientId: ""` (or the literal "****") keeps the stored ' +
      'value; there is no null-clear.',
    body: MalPutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/mal/test',
    tag: 'Settings',
    summary: 'Test the MyAnimeList Client ID',
    description:
      'Admin only. Runs a probe search. Omit `clientId` to test the stored ' +
      'one; sending one tests it without persisting. 502 with ' +
      '`{ ok: false, error }` on failure.',
    body: MalTestBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ConnectionTestFailureResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/nyt',
    tag: 'Settings',
    summary: 'NYT Books API key',
    description: 'Admin only. The stored key is masked to "****" ("" when unset).',
    responses: { 200: NytSettingsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/nyt',
    tag: 'Settings',
    summary: 'Save the NYT Books API key',
    description:
      'Admin only. `apiKey: ""` (or the literal "****") keeps the stored ' +
      'key; there is no null-clear.',
    body: NytPutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/nyt/test',
    tag: 'Settings',
    summary: 'Test the NYT Books API key',
    description:
      'Admin only. Fetches the audio bestsellers list as a probe. Omit ' +
      '`apiKey` to test the stored one. 502 with `{ ok: false, error }` on ' +
      'failure.',
    body: NytTestBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ConnectionTestFailureResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/prowlarr',
    tag: 'Settings',
    summary: 'Prowlarr connection settings',
    description: 'The stored API key is masked to "****" ("" when unset).',
    responses: { 200: ProwlarrSettingsResponse },
  },
  {
    method: 'put',
    path: '/api/settings/prowlarr',
    tag: 'Settings',
    summary: 'Save the Prowlarr connection',
    description:
      'Admin only. `apiKey: ""` (or the literal "****") keeps the stored ' +
      'key; `url` is always applied. There is no null-clear.',
    body: ProwlarrSettingsPutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/flaresolverr',
    tag: 'Settings',
    summary: 'FlareSolverr endpoint',
    description: 'Admin only. Not a secret - the URL round-trips unmasked. "" means disabled.',
    responses: { 200: FlaresolverrSchema, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/flaresolverr',
    tag: 'Settings',
    summary: 'Save the FlareSolverr endpoint',
    description: 'Admin only. Set `url: ""` to disable.',
    body: FlaresolverrSchema,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/flaresolverr/test',
    tag: 'Settings',
    summary: 'Test the FlareSolverr endpoint',
    description:
      'Admin only. Solves a Cloudflare-protected probe page through the ' +
      'endpoint. Omit `url` to test the stored one. 502 with ' +
      '`{ ok: false, error }` on failure (including "not configured").',
    body: FlaresolverrTestBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ConnectionTestFailureResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/discover',
    tag: 'Settings',
    summary: 'Discover page settings',
    description: 'Admin only.',
    responses: { 200: DiscoverSettingsResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/discover',
    tag: 'Settings',
    summary: 'Save the Discover trending source',
    description: 'Admin only.',
    body: DiscoverPutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/search-providers',
    tag: 'Settings',
    summary: 'Discovery search-provider toggles',
    description: 'Admin only.',
    responses: { 200: SearchProvidersSchema, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'put',
    path: '/api/settings/search-providers',
    tag: 'Settings',
    summary: 'Save the discovery search-provider toggles',
    description:
      'Admin only. Strict full replace - every provider key is required and ' +
      'unknown keys are rejected.',
    body: SearchProvidersSchema,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/storage',
    tag: 'Settings',
    summary: 'Storage settings',
    description:
      'Admin only. Per-content-type library roots / qBittorrent categories, ' +
      'the torrent-cleanup policy, and the cover image cache.',
    responses: {
      200: StorageSettingsResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'put',
    path: '/api/settings/storage',
    tag: 'Settings',
    summary: 'Save storage settings',
    description:
      'Admin only. `imageCache` is optional (older clients); schema failures ' + 'return 422.',
    body: StoragePutBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/notifications',
    tag: 'Settings',
    summary: 'Notification settings',
    description:
      'Admin only. Webhook URLs are masked to "••••••••" (null when unset); the ' +
      '`*Configured` booleans report whether each transport is set up.',
    responses: { 200: NotificationsGetResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'patch',
    path: '/api/settings/notifications',
    tag: 'Settings',
    summary: 'Save notification settings',
    description:
      'Admin only. For the webhook fields, "" keeps the stored value and ' + 'null clears it.',
    body: NotificationsPatchBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/notifications/test',
    tag: 'Settings',
    summary: 'Send a test notification',
    description:
      'Admin only. No request body. Fires a synthetic event through every ' +
      'configured transport; always 200 with a per-transport result ("ok" | ' +
      '"not-configured" | `{ error }`).',
    responses: { 200: NotificationsTestResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'get',
    path: '/api/settings/library-sync/audiobookshelf',
    tag: 'Settings',
    summary: 'Audiobookshelf sync settings',
    description:
      'Admin only. The stored API token is masked to "••••••••" (null when ' +
      'unset). 401/403 use the `{ message }` envelope.',
    responses: { 200: AudiobookshelfGetResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'patch',
    path: '/api/settings/library-sync/audiobookshelf',
    tag: 'Settings',
    summary: 'Save Audiobookshelf sync settings',
    description:
      'Admin only. For `baseUrl` / `apiToken` / `libraryId`: "" keeps the ' +
      'stored value, null clears it.',
    body: AudiobookshelfPatchBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/library-sync/audiobookshelf/test',
    tag: 'Settings',
    summary: 'Test the Audiobookshelf connection',
    description:
      'No request body. Triggers a library scan on the configured server. ' +
      'Works while turned off. 503 when no URL, token and library are saved; ' +
      '502 (with `{ error }`) ' +
      'when the scan call fails.',
    responses: { 200: SettingsOkResponse, 502: ErrorResponse, 503: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/settings/library-sync/audiobookshelf/libraries',
    tag: 'Settings',
    summary: 'List Audiobookshelf libraries',
    description:
      'Admin only (it calls Audiobookshelf with the stored token). For the ' +
      'library-picker dropdown. 503 when Audiobookshelf is not configured; 502 ' +
      '(with `{ error }`) when the listing fails. 401/403 use the `{ message }` ' +
      'envelope.',
    responses: {
      200: AudiobookshelfLibrariesResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ErrorResponse,
      503: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/library-sync/calibre',
    tag: 'Settings',
    summary: 'Calibre sync settings',
    description:
      'Admin only. The stored password is masked to "••••••••" (null when ' +
      'unset). 401/403 use the `{ message }` envelope.',
    responses: { 200: CalibreGetResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'patch',
    path: '/api/settings/library-sync/calibre',
    tag: 'Settings',
    summary: 'Save Calibre sync settings',
    description:
      'Admin only. For `baseUrl` / `username` / `password`: "" keeps the ' +
      'stored value, null clears it.',
    body: CalibrePatchBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/library-sync/calibre/test',
    tag: 'Settings',
    summary: 'Test the Calibre connection',
    description:
      'No request body. Triggers a content-server library refresh. Works while ' +
      'turned off. 503 when no server URL is saved; 502 (with `{ error }`, e.g. ' +
      '"unsupported-version" for content-servers older than v6) when the ' +
      'refresh fails.',
    responses: { 200: SettingsOkResponse, 502: ErrorResponse, 503: ErrorResponse },
  },
  {
    method: 'get',
    path: '/api/settings/api-key',
    tag: 'Settings',
    summary: 'API key status',
    description:
      'Admin only. Unlike the other settings secrets, the key is returned in ' +
      'PLAINTEXT when enabled (the admin UI shows it for copy/paste); "" when disabled. ' +
      "Needs the admin's own sign-in (session, forward-auth, mobile Bearer): 403 for a " +
      'personal API key or an AI agent.',
    responses: { 200: ApiKeyGetResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'patch',
    path: '/api/settings/api-key',
    tag: 'Settings',
    summary: 'Generate or disable the API key',
    description:
      'Admin only. `action: "generate"` rotates and returns the new ' +
      'plaintext key; `action: "disable"` clears it (every /api/* request ' +
      'becomes open again). 403 for a personal API key or an AI agent.',
    body: ApiKeyPatchBody,
    responses: {
      200: ApiKeyPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/settings/api-key/test',
    tag: 'Settings',
    summary: 'Validate an X-Api-Key header',
    description:
      'No request body - send the candidate key as the `X-Api-Key` header. ' +
      '401 `{ ok: false, error }` on a mismatch or when no key is enabled ' +
      '(the gate then refuses every X-Api-Key request).',
    responses: { 200: ApiKeyTestResponse, 401: ConnectionTestFailureResponse },
  },
  {
    method: 'get',
    path: '/api/settings/auto-grab',
    tag: 'Settings',
    summary: 'Auto-grab settings',
    description:
      'Admin only. Returns the config blob bare: `{ dryRun, stallTimeoutMinutes }` ' +
      '(torrent stall timeout in minutes, default 30).',
    responses: {
      200: AutoGrabConfigResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/auto-grab',
    tag: 'Settings',
    summary: 'Save auto-grab settings',
    description: 'Admin only. Strict partial merge; schema failures return 422.',
    body: AutoGrabPatchBody,
    responses: {
      200: AutoGrabPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/housekeeping',
    tag: 'Settings',
    summary: 'Housekeeping retention settings',
    description:
      'Admin only. All four retention blobs (jobs / backups / visibility / ' +
      'releases); each is written via its own PATCH subroute.',
    responses: {
      200: HousekeepingGetResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/housekeeping/jobs',
    tag: 'Settings',
    summary: 'Save job retention',
    description: 'Admin only. Strict partial merge; schema failures return 422.',
    body: HousekeepingJobsPatchBody,
    responses: {
      200: HousekeepingJobsPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/housekeeping/backups',
    tag: 'Settings',
    summary: 'Save backup retention',
    description: 'Admin only. Strict partial merge; schema failures return 422.',
    body: HousekeepingBackupsPatchBody,
    responses: {
      200: HousekeepingBackupsPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/housekeeping/releases',
    tag: 'Settings',
    summary: 'Save release retention',
    description: 'Admin only. Strict partial merge; schema failures return 422.',
    body: HousekeepingReleasesPatchBody,
    responses: {
      200: HousekeepingReleasesPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/housekeeping/visibility',
    tag: 'Settings',
    summary: 'Save audit/log retention',
    description: 'Admin only. Strict partial merge; schema failures return 422.',
    body: HousekeepingVisibilityPatchBody,
    responses: {
      200: HousekeepingVisibilityPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/updates',
    tag: 'Settings',
    summary: 'Save update-check settings',
    description: 'Admin only. Strict partial merge; schema failures return 422.',
    body: UpdatesPatchBody,
    responses: {
      200: UpdatesPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/public-url',
    tag: 'Settings',
    summary: 'Public URL',
    description:
      'The configured external origin (`url`, null when unset) and the origin ' +
      'actually in effect (`effective`, resolved from the setting, forwarded ' +
      'headers or the Host header).',
    responses: { 200: PublicUrlResponse },
  },
  {
    method: 'put',
    path: '/api/settings/public-url',
    tag: 'Settings',
    summary: 'Save the public URL',
    description:
      'Admin only. `url` must be an http(s) origin with no path, or null to clear. ' +
      'Invalid values return 422.',
    body: PublicUrlPutBody,
    responses: {
      200: PublicUrlResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  // ─── OAuth ──────────────────────────────────────────────────────────────────
  {
    method: 'get',
    path: '/api/oauth/metadata/authorization-server',
    tag: 'OAuth',
    summary: 'OAuth authorization server metadata',
    description:
      'RFC 8414 document, also served at `/.well-known/oauth-authorization-server`. ' +
      'URLs use the resolved public origin.',
    open: true,
    responses: { 200: OauthAuthorizationServerMetadata },
  },
  {
    method: 'get',
    path: '/api/oauth/metadata/protected-resource',
    tag: 'OAuth',
    summary: 'OAuth protected resource metadata',
    description:
      'RFC 9728 document for the MCP endpoint, also served at ' +
      '`/.well-known/oauth-protected-resource`.',
    open: true,
    responses: { 200: OauthProtectedResourceMetadata },
  },
  {
    method: 'post',
    path: '/api/oauth/register',
    tag: 'OAuth',
    summary: 'Dynamic client registration',
    description:
      'RFC 7591, public clients only (`token_endpoint_auth_method` must be `none`; no ' +
      'secret is issued). Redirect URIs: https, loopback http (`localhost`, `127.0.0.1`, ' +
      '`[::1]`) or a custom scheme; no fragments. Limited to 20 registrations per IP per hour.',
    open: true,
    body: OauthRegisterBody,
    responses: {
      201: OauthRegisterResponse,
      400: OauthErrorResponse,
      429: OauthErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/oauth/token',
    tag: 'OAuth',
    summary: 'Exchange a code or refresh token',
    description:
      'Public clients, no authentication: the authorization code (with its PKCE verifier) or ' +
      'the refresh token is the credential. Accepts form-encoded (or JSON) bodies. ' +
      '`authorization_code` requires `code`, `redirect_uri`, `client_id` and `code_verifier`; ' +
      '`refresh_token` requires `refresh_token` and `client_id` and rotates the refresh ' +
      'token. Access tokens last one hour, capped at the grant expiry. Errors use the RFC ' +
      '6749 shape (`invalid_request`, `invalid_client`, `invalid_grant`, ' +
      '`unsupported_grant_type`). Limited to 120 requests per minute per IP (429).',
    open: true,
    body: OauthTokenBody,
    responses: {
      200: OauthTokenResponse,
      400: OauthErrorResponse,
      401: OauthErrorResponse,
      429: OauthErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/oauth/revoke',
    tag: 'OAuth',
    summary: 'Revoke a token',
    description:
      'RFC 7009. Revokes the whole grant behind an access or refresh token. Always returns ' +
      '200 with an empty body, including for unknown tokens.',
    open: true,
    body: OauthRevokeBody,
    responses: { 200: z.object({}).describe('Empty body.') },
  },
  {
    method: 'get',
    path: '/api/oauth/authorize/request',
    tag: 'OAuth',
    summary: 'Validate an OAuth authorization request',
    description:
      'Backs the consent page. Requires a web session cookie (bearer tokens and API keys ' +
      'are rejected with 401). Returns the client, the access it asks for and the grant ' +
      'durations on offer. 400 carries `redirectable` (false when the client or redirect URI ' +
      'is untrusted and the error must be shown, not redirected); 403 `must_change_password`.',
    query: OauthAuthorizeRequestQuery,
    responses: {
      200: OauthAuthorizeRequestResponse,
      400: OauthAuthorizeErrorResponse,
      401: MessageResponse,
      403: OauthAuthorizeErrorResponse,
    },
  },
  {
    method: 'post',
    path: '/api/oauth/authorize/decision',
    tag: 'OAuth',
    summary: 'Approve or deny an OAuth authorization request',
    description:
      'Requires a web session cookie and an `Origin` header equal to the public origin ' +
      '(403 otherwise). Re-validates the request, then returns `redirectTo`: the redirect URI ' +
      'with `code`, `state` and `iss` on approval, or `error=access_denied` and `state` on ' +
      'denial. `days` must be 7, 30 or 90 and `access` `full` or `read` (422 otherwise).',
    body: OauthAuthorizeDecisionBody,
    responses: {
      200: OauthAuthorizeDecisionResponse,
      400: OauthAuthorizeErrorResponse,
      401: MessageResponse,
      403: OauthAuthorizeErrorResponse,
      422: OauthAuthorizeErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/settings/matcher',
    tag: 'Settings',
    summary: 'Matcher settings',
    description:
      'Admin only. Scoring weights, the adult-content filter and the "replay after saving" flag.',
    responses: {
      200: MatcherGetResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/matcher/weights',
    tag: 'Settings',
    summary: 'Save matcher scoring weights',
    description:
      'Admin only. Strict partial merge; schema failures return 422. When ' +
      '"auto-replay on save" is enabled, the response also reports the ' +
      'enqueued replay run (or its error).',
    body: MatcherWeightsPatchBody,
    responses: {
      200: MatcherWeightsPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/matcher/adult-filter',
    tag: 'Settings',
    summary: 'Save the adult-content filter',
    description:
      'Admin only. Strict partial merge; schema failures return 422. When ' +
      '"auto-replay on save" is enabled, the response also reports the ' +
      'enqueued replay run (or its error).',
    body: MatcherAdultFilterPatchBody,
    responses: {
      200: MatcherAdultFilterPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/settings/matcher/auto-replay',
    tag: 'Settings',
    summary: 'Toggle auto-replay-on-save',
    description: 'Admin only. Schema failures return 422.',
    body: MatcherAutoReplayPatchBody,
    responses: {
      200: MatcherAutoReplayPatchResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ErrorResponse,
    },
  },

  // ─── Connection tests ───────────────────────────────────────────────────────
  {
    method: 'post',
    path: '/api/torrent-client/test',
    tag: 'Connection tests',
    summary: 'Test a torrent client connection',
    description:
      'Admin only. Probes the client named by `kind` with the submitted (unsaved) fields and ' +
      'returns its version (rTorrent: client and libtorrent versions). A blank or "****" ' +
      '`password` falls back to the stored one only when the full endpoint (qBittorrent host, ' +
      'port and useHttps; rTorrent url) equals the stored one, otherwise 400. 502 with ' +
      '`{ ok: false, error }` on failure.',
    body: TorrentClientTestBody,
    responses: {
      200: TorrentClientTestResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ConnectionTestFailureResponse,
    },
  },
  {
    method: 'post',
    path: '/api/torrent-client/test-path',
    tag: 'Connection tests',
    summary: 'Test a torrent client path mapping',
    description:
      'Admin only. Maps a client-side path to the local path using `pathMappings` (default: the ' +
      'stored mappings) and reports whether it exists on disk.',
    body: TorrentClientTestPathBody,
    responses: {
      200: TorrentClientTestPathResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/qbt/test-connection',
    tag: 'Connection tests',
    summary: 'Test a qBittorrent connection (deprecated)',
    deprecated: true,
    description:
      'Deprecated: use `POST /api/torrent-client/test`. Admin only. Probes the qBittorrent WebUI with the submitted ' +
      'connection. `password` blank/absent falls back to the stored password (the settings GET ' +
      'masks it) only when host, port and useHttps match the stored endpoint, otherwise 400. ' +
      '502 with `{ ok: false, error }` on failure.',
    body: QbtTestConnectionBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ConnectionTestFailureResponse,
    },
  },
  {
    method: 'post',
    path: '/api/comicvine/test-connection',
    tag: 'Connection tests',
    summary: 'Test a ComicVine API key',
    description:
      'Admin only. Validates the key against ComicVine. `apiKey` ' +
      'blank/absent falls back to the stored key; 400 when neither yields ' +
      'one. 502 with `{ ok: false, error }` on failure.',
    body: ComicVineTestConnectionBody,
    responses: {
      200: SettingsOkResponse,
      400: ErrorResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: ConnectionTestFailureResponse,
    },
  },

  // ─── Auth ───────────────────────────────────────────────────────────────────
  // The reverse-proxy gate (src/proxy.ts) exempts ALL of /api/auth/* — every
  // handler self-gates. Ops marked `open: true` are genuinely reachable with
  // no credentials; the rest require a session COOKIE specifically unless the
  // description says otherwise (bearer tokens work only where noted). Errors
  // in this family use the `{ message }` envelope throughout.
  {
    method: 'post',
    path: '/api/auth/register-first-admin',
    tag: 'Auth',
    summary: 'Create the first admin account',
    description:
      'Only works while ZERO users exist (409 afterwards). The email doubles ' +
      'as the username. Sets the session cookie and the `bookkeeprr_device` ' +
      'known-device cookie on success. Shares the ' +
      'per-IP sign-in rate limit (429 `{ message }` + `Retry-After`). When the ' +
      'server sets BOOKKEEPRR_SETUP_TOKEN, `setupToken` (or the ' +
      'X-Bookkeeprr-Setup-Token header) must match: 403 `{ message }` otherwise.',
    open: true,
    body: RegisterFirstAdminBody,
    responses: {
      201: RegisterFirstAdminResponse,
      400: MessageResponse,
      403: MessageResponse,
      409: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/login',
    tag: 'Auth',
    summary: 'Sign in with username + password',
    description:
      'Accepts JSON or a classic form POST. Two 200 shapes: `{ user, … }` ' +
      '(session cookie set) or `{ requiresTotp, challengeToken }` when the ' +
      'account has 2FA - complete via POST /api/auth/login/totp. Mobile ' +
      'onboarding: a `bookkeeprr://` `return_to` yields `redirect_to` with a ' +
      'one-time exchange code (non-JSON form posts get a real 302 instead), ' +
      'except for a `mustChangePassword` user: no `redirect_to` until POST ' +
      '/api/auth/change-password with the same `return_to`. ' +
      '`remember: false` sets a browser-session cookie (no Max-Age) instead ' +
      'of the 30-day one. ' +
      '400 is `{ message }` for body errors but `{ error }` for a bad ' +
      '`return_to` scheme. 403 when password sign-in is turned off (SSO only). ' +
      '401 is `Invalid username or password` for an unknown account or a wrong ' +
      'password alike; `Account disabled` only after the correct password. ' +
      'Rate limited: too many failed attempts for the account or client IP give ' +
      '429 `{ message }` with a `Retry-After` header (seconds). A completed ' +
      'sign-in also sets the `bookkeeprr_device` known-device cookie (HttpOnly, ' +
      '`Path=/api/auth`, one year); sent back on later sign-ins it skips the ' +
      'account and IP lockouts (own small budget instead).',
    open: true,
    body: LoginBody,
    responses: {
      200: LoginResponse,
      400: z.union([MessageResponse, ErrorResponse]),
      401: MessageResponse,
      403: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/login/totp',
    tag: 'Auth',
    summary: 'Complete the TOTP login challenge',
    description:
      'Exchanges the `challengeToken` from POST /api/auth/login plus a ' +
      '6-digit TOTP code (or a `xxxx-xxxx-xxxx` recovery code, consumed on ' +
      'use) for a session cookie. Re-send `remember` (and `return_to`) from ' +
      'the login call; the challenge token does not carry them. Like login, ' +
      '`redirect_to` is withheld for a `mustChangePassword` user. 400 is ' +
      '`{ message }` for body errors but `{ error }` for a bad `return_to` ' +
      '(checked before the code is verified). 403 when password sign-in is ' +
      'turned off (SSO only). Wrong codes count toward the sign-in rate limit ' +
      '(429 `{ message }` + `Retry-After`); after 5 wrong codes the challenge ' +
      'is dead (401 `Too many wrong codes. Please sign in again.`); a password ' +
      'change/reset or sign out everywhere since the password step also kills ' +
      'it (401). Success sets the `bookkeeprr_device` known-device cookie, and ' +
      'a valid one on this request skips the account and IP lockouts.',
    open: true,
    body: LoginTotpBody,
    responses: {
      200: LoginSuccessResponse,
      400: z.union([MessageResponse, ErrorResponse]),
      401: MessageResponse,
      403: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/logout',
    tag: 'Auth',
    summary: 'Sign out',
    description:
      'Revokes the current session (if any) and clears the cookie. Always ' +
      '204 - safe to call without a session.',
    open: true,
    responses: { 204: null },
  },
  {
    method: 'post',
    path: '/api/auth/logout/all',
    tag: 'Auth',
    summary: 'Sign out everywhere',
    description:
      'Session cookie or mobile bearer token. Revokes EVERY session of the ' +
      'current user, every mobile bearer token (including the calling one), ' +
      'every unredeemed mobile exchange / QR pair code, every AI agent grant ' +
      'and every known-device token, and replaces the calendar feed link if ' +
      'one was issued. A browser caller gets its session cookie cleared and a ' +
      'fresh known-device cookie; a mobile caller gets a fresh ' +
      '`knownDeviceToken` in the body (full if it sent a valid full one in ' +
      '`X-Bookkeeprr-Device`, else opportunistic). Personal API keys are not ' +
      'revoked. 403 for a personal API key or an AI agent; 401 for the ' +
      'X-Api-Key system actor.',
    responses: { 200: LogoutAllResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'get',
    path: '/api/auth/me',
    tag: 'Auth',
    summary: 'Current user',
    description:
      'Probe endpoint: returns `{ user }` with the session user when ' +
      'authenticated, or `{ user: null }` with HTTP 200 (never 401) when ' +
      'there is no valid session - safe to call without credentials. ' +
      '`totpEnabledAt` is epoch milliseconds, unlike the ISO timestamps elsewhere. ' +
      '`soleAdmin` is true when the user is the only enabled admin. ' +
      'A browser signed in with a session cookie but no valid `bookkeeprr_device` ' +
      'cookie for the user is handed one (Set-Cookie), so it counts as a known ' +
      'device at later sign-ins.',
    open: true,
    responses: { 200: MeResponse },
  },
  {
    method: 'delete',
    path: '/api/auth/me',
    tag: 'Auth',
    summary: 'Delete my account',
    description:
      'Session-cookie only; local accounts only (OIDC/forward-auth → 400). ' +
      'Requires the current password; cascades sessions and per-user data ' +
      'and clears the cookie. 409 when the caller is the only enabled admin ' +
      '(see `soleAdmin` on GET /api/auth/me). A wrong password is 403 ' +
      '`{ message }` (not 401, which means signed out); wrong guesses share ' +
      'the sign-in rate limit and answer 429 once used up.',
    body: MeDeleteBody,
    responses: {
      200: AuthOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/auth/me/profile',
    tag: 'Auth',
    summary: 'Update display name / email',
    description:
      'Any user credential (session cookie or bearer); the X-Api-Key system ' +
      'actor gets 401. "" clears a field (stored as null).',
    body: MeProfilePatchBody,
    responses: { 200: MeProfileResponse, 400: MessageResponse, 401: MessageResponse },
  },
  {
    method: 'get',
    path: '/api/auth/me/notifications',
    tag: 'Auth',
    summary: 'My notification preferences',
    description:
      'Any user credential. The `push*` flags choose which events push to the mobile ' +
      "app on the caller's paired phones (on by default). The `event*` flags and " +
      "`channel` are kept for older app builds and have no effect; the server's " +
      'Discord / Apprise messages are set up by admins. Creates the row with defaults ' +
      'on first read.',
    responses: { 200: NotificationPrefsResponse, 401: MessageResponse },
  },
  {
    method: 'patch',
    path: '/api/auth/me/notifications',
    tag: 'Auth',
    summary: 'Update my notification preferences',
    description:
      'Strict partial merge (unknown keys → 400). `pushGrabSuccess`, ' +
      '`pushImportSuccess`, `pushFailure` and `pushUpdateAvailable` take effect; the ' +
      '`event*` flags are accepted for older app builds and ignored.',
    body: MeNotificationsPatchBody,
    responses: {
      200: NotificationPrefsResponse,
      400: MessageResponse,
      401: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/auth/me/agents',
    tag: 'Auth',
    summary: 'List my AI agent connections',
    description:
      'Active (not revoked, not expired) AI agent (MCP) grants for the caller. ' +
      'Any user credential works (cookie, bearer, personal API key); the ' +
      'X-Api-Key "system" actor is rejected.',
    responses: { 200: AgentsListResponse, 401: MessageResponse },
  },
  {
    method: 'delete',
    path: '/api/auth/me/agents/{id}',
    tag: 'Auth',
    summary: 'Revoke an AI agent connection',
    params: { id: z.coerce.number().int() },
    responses: { 204: null, 400: MessageResponse, 401: MessageResponse, 404: MessageResponse },
  },
  {
    method: 'post',
    path: '/api/auth/me/agents/manual-token',
    tag: 'Auth',
    summary: 'Create a manual agent token',
    description:
      'Returns a `bkm_...` token ONCE, valid for 7, 30 or 90 days, for headless ' +
      "agents. Only the caller's own sign-in (session, forward-auth, mobile " +
      'Bearer); refused (403) for a personal API key or an AI agent (MCP) caller.',
    body: ManualTokenBody,
    responses: {
      201: ManualTokenResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/mcp/setup-info',
    tag: 'Auth',
    summary: 'MCP endpoint URL and client setup snippets',
    description:
      'The public MCP URL and connection instructions for Claude Code, claude.ai, ' +
      'Codex, OpenClaw and Hermes.',
    responses: { 200: McpSetupInfoResponse, 401: MessageResponse },
  },
  {
    method: 'get',
    path: '/api/auth/me/api-keys',
    tag: 'Auth',
    summary: 'List my personal API keys',
    description:
      'Any user credential works (cookie, bearer, personal API key); the ' +
      'X-Api-Key "system" actor is rejected. Secrets are never re-shown - ' +
      'only the display prefix.',
    responses: { 200: ApiKeysListResponse, 401: MessageResponse },
  },
  {
    method: 'post',
    path: '/api/auth/me/api-keys',
    tag: 'Auth',
    summary: 'Create a personal API key',
    description:
      'Returns the full `bkr_…` key in `plaintext` ONCE; only the prefix is ' +
      'stored for display. Use it as `Authorization: Bearer bkr_…`. ' +
      "Only the caller's own sign-in (session, forward-auth, mobile Bearer); " +
      'refused (403) for a personal API key (a key cannot mint siblings) or an ' +
      'AI agent (MCP) caller.',
    body: ApiKeyCreateBody,
    responses: {
      201: ApiKeyCreatedResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/auth/me/api-keys/{id}',
    tag: 'Auth',
    summary: 'Revoke a personal API key',
    params: { id: z.coerce.number().int() },
    responses: {
      200: AuthOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      404: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/me/totp/setup',
    tag: 'Auth',
    summary: 'Start 2FA setup',
    description:
      'Local accounts only (400 otherwise). Generates a secret + recovery ' +
      'codes WITHOUT persisting - enable via POST /api/auth/me/totp/enable. ' +
      "409 while 2FA is already on (turn it off first). Only the user's own " +
      'session or mobile Bearer token: a personal API key or AI agent gets 403.',
    responses: {
      200: TotpSetupResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/me/totp/enable',
    tag: 'Auth',
    summary: 'Enable 2FA',
    description:
      'Echo the /setup payload back with a valid current code and the ' +
      'current local password. A wrong password is 403 `{ message }` (401 ' +
      'only when signed out) and counts against the signed-in password ' +
      'budget: 429 with `Retry-After` once used up. 409 while 2FA is already ' +
      'on: the existing secret and recovery codes are never replaced (turn ' +
      '2FA off first). 422 when the code does not verify against the secret. ' +
      "Only the user's own session or mobile Bearer token: a personal API " +
      'key or AI agent gets 403.',
    body: TotpEnableBody,
    responses: {
      200: AuthOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: MessageResponse,
      422: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/auth/me/totp',
    tag: 'Auth',
    summary: 'Disable 2FA',
    description:
      'Requires the current local password (403 `{ message }` on mismatch; ' +
      '401 only when signed out). Clears the secret and recovery codes. ' +
      'Wrong passwords count against the sign-in rate limit (per account + ' +
      'client IP) and answer 429 with `Retry-After` once used up. A personal ' +
      'API key or AI agent gets 403.',
    body: PasswordConfirmBody,
    responses: {
      200: AuthOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/me/totp/recovery-codes/regenerate',
    tag: 'Auth',
    summary: 'Regenerate 2FA recovery codes',
    description:
      'Requires the current local password and 2FA enabled. Returns 10 fresh ' +
      'plaintext codes (shown once); the old codes stop working. A wrong ' +
      'password is 403 `{ message }` (401 only when signed out). Wrong ' +
      'passwords count against the sign-in rate limit and answer 429 with ' +
      '`Retry-After` once used up. A personal API key or AI agent gets 403.',
    body: PasswordConfirmBody,
    responses: {
      200: RecoveryCodesResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/change-password',
    tag: 'Auth',
    summary: 'Change my password',
    description:
      'Session cookie or mobile bearer token; local accounts only. ' +
      '`currentPassword` is required unless the account is flagged ' +
      '`mustChangePassword`. Revokes every OTHER session, mobile bearer token ' +
      'and AI agent grant. A browser caller gets a fresh cookie ' +
      '(`remember: false` = no Max-Age); a mobile caller keeps the token it ' +
      'sent, gets no cookie and receives a fresh `knownDeviceToken` in the ' +
      'body (the change revoked every known-device token). 403 for a personal ' +
      'API key or an AI agent, and for a wrong `currentPassword`; 401 for the ' +
      'X-Api-Key system actor. Mobile onboarding: a temporary-password ' +
      'user gets no `redirect_to` from login; pass the same `bookkeeprr://` ' +
      '`return_to` here and the response carries `redirect_to` with a one-time ' +
      'exchange code. 400 is `{ message }` for body/policy errors but `{ error }` ' +
      'for a bad `return_to` scheme. A wrong `currentPassword` is 403 ' +
      '`{ message: "Current password incorrect" }`; wrong guesses share the ' +
      'sign-in rate limit (per account + client IP) and answer 429 with ' +
      '`Retry-After` once used up.',
    body: ChangePasswordBody,
    responses: {
      200: ChangePasswordResponse,
      400: z.union([MessageResponse, ErrorResponse]),
      401: MessageResponse,
      403: MessageResponse,
      429: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/auth/devices',
    tag: 'Auth',
    summary: 'List my paired phones',
    description:
      'Any user credential. One entry per signed-in mobile app install (live token); ' +
      '`current` marks the Bearer token of the request.',
    responses: { 200: MobileDevicesListResponse, 401: MessageResponse },
  },
  {
    method: 'delete',
    path: '/api/auth/devices/{id}',
    tag: 'Auth',
    summary: 'Sign one paired phone out',
    description:
      "Deletes that install's token and refresh token; other devices are untouched. " +
      'A personal API key gets 403; 404 when the id is not one of your devices.',
    params: { id: z.coerce.number().int() },
    responses: {
      200: OkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/auth/sessions',
    tag: 'Auth',
    summary: 'List my sessions',
    description:
      'Session-cookie only. `id` is the first 12 chars of the session id ' +
      '(a hash of the session token, never the token itself) - the handle ' +
      'for DELETE /api/auth/sessions/{tokenPrefix}.',
    responses: { 200: SessionsListResponse, 401: MessageResponse },
  },
  {
    method: 'delete',
    path: '/api/auth/sessions/{tokenPrefix}',
    tag: 'Auth',
    summary: 'Revoke another session',
    description:
      'Session cookie, forward-auth, mobile Bearer or an AI agent; a personal ' +
      'API key gets 403. 400 when the prefix matches the CURRENT session ' +
      '(use logout); 409 when the prefix is ambiguous - send more characters.',
    params: {
      tokenPrefix: z.string().describe('Session id prefix from GET /api/auth/sessions.'),
    },
    responses: {
      200: AuthOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
      409: MessageResponse,
    },
  },
  {
    method: 'get',
    path: '/api/auth/oidc/info',
    tag: 'Auth',
    summary: 'OIDC login-button hint',
    description:
      'For the login page: whether SSO is enabled (and configured), the ' +
      'button label, and `localDisabled` (password sign-in turned off). No secrets.',
    open: true,
    responses: { 200: OidcInfoResponse },
  },
  {
    method: 'get',
    path: '/api/auth/oidc/config',
    tag: 'Auth',
    summary: 'OIDC SSO configuration',
    description: 'Admin only. `clientSecret` is masked to "••••••••" ("" when unset).',
    responses: { 200: OidcConfigResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'patch',
    path: '/api/auth/oidc/config',
    tag: 'Auth',
    summary: 'Save the OIDC SSO configuration',
    description:
      'Admin only. Partial merge. For `clientSecret`: "" keeps the stored ' +
      'secret, null clears it AND force-disables OIDC, a real value rotates. ' +
      '`localLoginDisabled: true` (SSO only) is 400 unless the merged config ' +
      'has OIDC enabled and fully configured; any save that leaves OIDC ' +
      "unconfigured resets it to false. Needs the admin's own sign-in: 403 for a " +
      'personal API key or an AI agent.',
    body: OidcConfigPatchBody,
    responses: {
      200: OidcConfigResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/auth/oidc/test',
    tag: 'Auth',
    summary: 'Test OIDC discovery',
    description:
      'Admin only. Runs issuer discovery with the submitted (or stored) ' +
      'client secret; blank/masked secret falls back to the stored one. 502 ' +
      'with `{ ok: false, error: "discovery_failed", detail }` on failure. 403 for a ' +
      'personal API key or an AI agent.',
    body: OidcTestBody,
    responses: {
      200: OidcTestResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      502: OidcTestFailureResponse,
    },
  },
  {
    method: 'get',
    path: '/api/auth/forward-auth/config',
    tag: 'Auth',
    summary: 'Forward-auth configuration',
    description:
      'Admin only. `secretValue` (the optional shared-secret header value) is ' +
      'masked; everything else round-trips unmasked. `proxyWarning` is set when ' +
      'a private address sent `X-Forwarded-For` without being a trusted proxy ' +
      '(a reverse proxy missing from the list: every client behind it shares ' +
      'one IP for sign-in rate limits); null otherwise.',
    responses: {
      200: ForwardAuthConfigResponse,
      401: MessageResponse,
      403: MessageResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/auth/forward-auth/config',
    tag: 'Auth',
    summary: 'Save the forward-auth configuration',
    description:
      'Admin only. Partial merge. 422 on invalid CIDRs, or - when flipping ' +
      '`enabled` on - when the CURRENT request does not already arrive from a ' +
      'trusted proxy (TCP peer address) with the user header and any configured ' +
      'shared secret (lockout guard; the 422 body is the readiness report). 400 ' +
      'when only one of `secretHeaderName` / `secretValue` would be set. Needs the ' +
      "admin's own sign-in: 403 for a personal API key or an AI agent, whatever " +
      'the change.',
    body: ForwardAuthConfigPatchBody,
    responses: {
      200: ForwardAuthConfigResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      422: ForwardAuthConfigPatch422,
    },
  },

  // ─── Users ──────────────────────────────────────────────────────────────────
  // Admin user management. All admin only; errors use the `{ message }`
  // envelope (including 400/404/409).
  {
    method: 'get',
    path: '/api/users',
    tag: 'Users',
    summary: 'List users',
    description:
      'Admin only. Full user rows minus the password hash; the avatar is ' +
      'exposed as `avatarUrl`.',
    responses: { 200: UsersListResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'post',
    path: '/api/users',
    tag: 'Users',
    summary: 'Create a user',
    description:
      'Admin only. `mustChangePassword` defaults to true (the user is forced ' +
      'to set their own password on first login). 409 on a duplicate ' +
      'username. Unlike the list view, the created row carries the raw ' +
      '`avatarPath` (null) instead of `avatarUrl`. A personal API key or AI agent ' +
      'always gets `mustChangePassword: true` and 403 for `role: "admin"`.',
    body: UserCreateBody,
    responses: {
      201: UserCreatedResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      409: MessageResponse,
    },
  },
  {
    method: 'patch',
    path: '/api/users/{id}',
    tag: 'Users',
    summary: 'Update role / disabled',
    description:
      'Admin only. Disabling revokes all of the target’s sessions. 409 ' +
      'guards: cannot demote or disable the last enabled admin; cannot ' +
      'disable your own account. A disabled admin is not counted. 403 for a personal ' +
      'API key or AI agent promoting a user to admin, or demoting, disabling or ' +
      're-enabling an admin.',
    params: { id: z.coerce.number().int() },
    body: UserPatchBody,
    responses: {
      200: UserOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
      409: MessageResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/users/{id}',
    tag: 'Users',
    summary: 'Delete a user',
    description:
      'Admin only. 409 guards: cannot delete your own account or the last ' +
      'enabled admin. 403 for a personal API key or AI agent deleting an admin.',
    params: { id: z.coerce.number().int() },
    responses: {
      204: null,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
      409: MessageResponse,
    },
  },
  {
    method: 'post',
    path: '/api/users/{id}/reset-password',
    tag: 'Users',
    summary: 'Reset a user’s password',
    description:
      'Admin only. Sets the new password, revokes all of the target’s ' +
      'sessions, mobile bearer tokens, unredeemed exchange / QR pair codes and AI agent ' +
      'connections (personal API keys are not revoked), and (by default) forces a change ' +
      'on next login. An admin resetting their own password keeps the session or mobile ' +
      'token the request came with. A personal API key or AI agent gets 403 for any ' +
      'admin target (its own owner included), checked before the 409, and always ' +
      'forces the change. 409 for a single ' +
      'sign-on or reverse-proxy account, which has no local password.',
    params: { id: z.coerce.number().int() },
    body: UserResetPasswordBody,
    responses: {
      200: UserOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
      409: MessageResponse,
    },
  },

  {
    method: 'post',
    path: '/api/users/{id}/reset-two-factor',
    tag: 'Users',
    summary: 'Reset a user’s two-factor',
    description:
      'Admin only, from the admin’s own sign-in (a personal API key or AI agent ' +
      'gets 403). For a user who lost their authenticator and recovery codes: turns ' +
      'two-factor off (secret and recovery codes cleared, pending two-factor steps and ' +
      'remembered devices invalidated). The user signs in with their password and can ' +
      'enroll again. Audit-logged as `totp.reset`. 409 when two-factor is not on, or ' +
      'for your own account (turn it off from Account with your password).',
    params: { id: z.coerce.number().int() },
    responses: {
      200: UserOkResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
      409: MessageResponse,
    },
  },

  {
    method: 'post',
    path: '/api/users/{id}/unlock-sign-in',
    tag: 'Users',
    summary: 'Unlock a user’s sign-in',
    description:
      'Admin only. Clears the sign-in rate limiter’s lockout for this account: its ' +
      'failure count and lockout, plus those of its known devices and signed-in ' +
      'password checks, so the user can sign in again at once. Per-IP lockouts are ' +
      'left alone. `wasLocked` says whether anything was locked. Audit-logged as ' +
      '`user.unlock_sign_in`. The counters live in memory, so a restart also clears them. ' +
      '403 for a personal API key or AI agent unlocking an admin.',
    params: { id: z.coerce.number().int() },
    responses: {
      200: UserUnlockSignInResponse,
      400: MessageResponse,
      401: MessageResponse,
      403: MessageResponse,
      404: MessageResponse,
    },
  },
  // ─── System ─────────────────────────────────────────────────────────────────
  // Health probe + first-run wizard status: permanently exempt from the auth
  // gate (src/proxy.ts). The wizard's write routes are open only until the
  // first account exists, then need an admin.
  {
    method: 'get',
    path: '/api/health',
    tag: 'System',
    summary: 'Health probe',
    description:
      'Container/liveness probe keyed on the background worker heartbeat: ' +
      '200 while the heartbeat is fresh (≤ 3 min), 503 with the SAME body ' +
      'shape when stale or absent.',
    open: true,
    responses: { 200: HealthResponse, 503: HealthResponse },
  },
  {
    method: 'get',
    path: '/api/first-run/status',
    tag: 'System',
    summary: 'First-run wizard status',
    open: true,
    responses: { 200: FirstRunStatusResponse },
  },
  {
    method: 'post',
    path: '/api/first-run/complete',
    tag: 'System',
    summary: 'Mark the first-run wizard complete',
    description:
      'No request body. Idempotent. Open only while no account exists; once the ' +
      "wizard has created the admin it calls this with that admin's credentials, " +
      'and any other caller gets 401 (not signed in) or 403 (not an admin).',
    responses: { 200: FirstRunCompleteResponse, 401: MessageResponse, 403: MessageResponse },
  },
  {
    method: 'get',
    path: '/api/openapi.json',
    tag: 'System',
    summary: 'OpenAPI 3.1 document for this instance',
    description:
      'Returns the live OpenAPI 3.1 document generated from the registry. ' +
      // Documenting the full doc shape recursively in the schema is noise —
      // callers know what an OpenAPI document looks like; we just confirm openapi version.
      'The response body shape is the full OpenAPI 3.1 object; only the top-level ' +
      '`openapi` version field is modelled here.',
    responses: {
      200: z.object({ openapi: z.string().describe('OpenAPI version string, e.g. "3.1.0"') }),
    },
  },

  // ─── Readarr compat ─────────────────────────────────────────────────────────
  // The Calibre-Web-targeted /api/readarr/v1/* adapter (docs/api.md →
  // "Readarr-compatible surface"). Same global auth gate as the native
  // surface — session cookie OR X-Api-Key both work (compat clients send
  // X-Api-Key) — so the global security default stands. Mutating routes are
  // additionally admin-only for user actors (the system X-Api-Key is always
  // allowed). Errors use Readarr's `{ message, description? }` envelope, not
  // the native `{ error }` one.
  {
    method: 'get',
    path: '/api/readarr/v1/system/status',
    tag: 'Readarr compat',
    summary: 'Connection test',
    responses: { 200: ReadarrSystemStatusResponse },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/qualityprofile',
    tag: 'Readarr compat',
    summary: 'Quality profiles, Readarr-shaped',
    responses: { 200: z.array(ReadarrQualityProfile) },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/metadataprofile',
    tag: 'Readarr compat',
    summary: 'The five content-type profiles',
    description: 'Static list: 1=ebook, 2=audiobook, 3=light_novel, 4=manga, 5=comic.',
    responses: { 200: z.array(ReadarrMetadataProfile) },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/rootfolder',
    tag: 'Readarr compat',
    summary: 'Media roots, one per content type',
    responses: { 200: z.array(ReadarrRootFolder) },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/author',
    tag: 'Readarr compat',
    summary: 'Authors (= bookkeeprr series), all 5 content types',
    description: 'Returns up to 500 series, title-ascending, each with its books (volumes).',
    responses: { 200: z.array(ReadarrAuthor) },
  },
  {
    method: 'post',
    path: '/api/readarr/v1/author',
    tag: 'Readarr compat',
    summary: 'Add a series to monitoring',
    description:
      'Open to every signed-in user and the system `X-Api-Key`, like native `POST /api/series`. ' +
      '`metadataProfileId` selects the content type; `foreignAuthorId` is the ' +
      'provider id (see the body schema). 409 when the series already exists.',
    body: ReadarrAuthorPostBody,
    responses: {
      201: ReadarrAuthor,
      400: ReadarrErrorResponse,
      401: ReadarrErrorResponse,
      409: ReadarrErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/author/{id}',
    tag: 'Readarr compat',
    summary: 'Single author detail',
    params: { id: z.coerce.number().int() },
    responses: { 200: ReadarrAuthor, 400: ReadarrErrorResponse, 404: ReadarrErrorResponse },
  },
  {
    method: 'put',
    path: '/api/readarr/v1/author/{id}',
    tag: 'Readarr compat',
    summary: 'Update rootFolderPath / monitored / qualityProfileId',
    description:
      'Admin only for user actors (403 for a member); the system `X-Api-Key` is always allowed.',
    params: { id: z.coerce.number().int() },
    body: ReadarrAuthorPutBody,
    responses: {
      200: ReadarrAuthor,
      400: ReadarrErrorResponse,
      401: ReadarrErrorResponse,
      403: ReadarrErrorResponse,
      404: ReadarrErrorResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/readarr/v1/author/{id}',
    tag: 'Readarr compat',
    summary: 'Delete the bookkeeprr series',
    description:
      'Admin only for user actors (403 for a member); the system `X-Api-Key` is always allowed. ' +
      'Honors `deleteFiles=true` (the Readarr convention): also deletes the ' +
      'series files on disk and removes its torrents from qBittorrent. ' +
      'Without it, files on disk are untouched. 500 = disk deletion failed, ' +
      'series kept.',
    params: { id: z.coerce.number().int() },
    query: SeriesDeleteQuery,
    responses: {
      204: null,
      400: ReadarrErrorResponse,
      401: ReadarrErrorResponse,
      403: ReadarrErrorResponse,
      404: ReadarrErrorResponse,
      500: ReadarrErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/author/lookup',
    tag: 'Readarr compat',
    summary: 'Federated metadata search, Author-shaped',
    description: 'Searches all five metadata providers; results are not yet in the library.',
    query: ReadarrLookupQuery,
    responses: { 200: z.array(ReadarrAuthorLookupResult), 400: ReadarrErrorResponse },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/book',
    tag: 'Readarr compat',
    summary: 'Books (= volumes of all series)',
    responses: { 200: z.array(ReadarrBook) },
  },
  {
    method: 'post',
    path: '/api/readarr/v1/book',
    tag: 'Readarr compat',
    summary: 'Add a single-volume series',
    description:
      'Open to every signed-in user and the system `X-Api-Key`, like native `POST /api/series`. ' +
      'Creates a series with one volume. 409 when a series with the same ' +
      'provider id already exists.',
    body: ReadarrBookPostBody,
    responses: {
      201: ReadarrBook,
      400: ReadarrErrorResponse,
      401: ReadarrErrorResponse,
      409: ReadarrErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/book/{id}',
    tag: 'Readarr compat',
    summary: 'Single book detail',
    params: { id: z.coerce.number().int() },
    responses: { 200: ReadarrBook, 400: ReadarrErrorResponse, 404: ReadarrErrorResponse },
  },
  {
    method: 'put',
    path: '/api/readarr/v1/book/{id}',
    tag: 'Readarr compat',
    summary: 'Update the volume title',
    description:
      'Admin only for user actors (403 for a member); the system `X-Api-Key` is always allowed. ' +
      '`monitored` is accepted and silently ignored.',
    params: { id: z.coerce.number().int() },
    body: ReadarrBookPutBody,
    responses: {
      200: ReadarrBook,
      400: ReadarrErrorResponse,
      401: ReadarrErrorResponse,
      403: ReadarrErrorResponse,
      404: ReadarrErrorResponse,
    },
  },
  {
    method: 'delete',
    path: '/api/readarr/v1/book/{id}',
    tag: 'Readarr compat',
    summary: 'Delete the volume; the series stays',
    description:
      'Admin only for user actors (403 for a member); the system `X-Api-Key` is always allowed.',
    params: { id: z.coerce.number().int() },
    responses: {
      204: null,
      400: ReadarrErrorResponse,
      401: ReadarrErrorResponse,
      403: ReadarrErrorResponse,
      404: ReadarrErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/book/lookup',
    tag: 'Readarr compat',
    summary: 'Federated metadata search, Book-shaped',
    query: ReadarrLookupQuery,
    responses: { 200: z.array(ReadarrBookLookupResult), 400: ReadarrErrorResponse },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/command',
    tag: 'Readarr compat',
    summary: 'Recent jobs in Readarr command shape (last 50)',
    responses: { 200: z.array(ReadarrCommandRecord) },
  },
  {
    method: 'post',
    path: '/api/readarr/v1/command',
    tag: 'Readarr compat',
    summary: 'Dispatch a Readarr command to bookkeeprr’s job kinds',
    description:
      'Admin only for user actors (403 for a member); the system `X-Api-Key` is always allowed. ' +
      'Otherwise always 201. Refresh*/…Search (with `authorId`) and RescanFolders enqueue a ' +
      'job - the record’s `id` is the bookkeeprr jobId and `message` the job kind; ' +
      'anything else (including an empty body) returns a synthetic `completed` ' +
      'no-op record with `id` 0.',
    body: ReadarrCommandPostBody,
    responses: { 201: ReadarrCommandRecord, 401: ReadarrErrorResponse, 403: ReadarrErrorResponse },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/command/{id}',
    tag: 'Readarr compat',
    summary: 'Single command status (= bookkeeprr job)',
    params: { id: z.coerce.number().int() },
    responses: {
      200: ReadarrCommandRecord,
      400: ReadarrErrorResponse,
      404: ReadarrErrorResponse,
    },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/queue',
    tag: 'Readarr compat',
    summary: 'Live downloads, paginated',
    description:
      'Downloads with status != imported/superseded. Invalid pagination ' +
      'params fall back to the defaults rather than erroring.',
    query: ReadarrPaginationQuery,
    responses: { 200: ReadarrQueueResponse },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/history',
    tag: 'Readarr compat',
    summary: 'Grabbed + imported + failed events, paginated',
    description:
      'Union of grabbed / bookFileImported / downloadFailed events, newest ' +
      'first, capped at the most recent 1000.',
    query: ReadarrPaginationQuery,
    responses: { 200: ReadarrHistoryResponse },
  },
  {
    method: 'get',
    path: '/api/readarr/v1/health',
    tag: 'Readarr compat',
    summary: 'Health stub',
    description: 'Always `[]` - Readarr clients only check the shape.',
    responses: { 200: ReadarrHealthResponse },
  },
];
