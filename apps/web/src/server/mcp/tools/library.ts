import { z } from 'zod';
import { multiTool, op, simpleTool, toolList } from '@/server/mcp/define-tool';
import { route } from '@/server/mcp/route-ref';
import { GET as listSeriesRoute, POST as createSeriesRoute } from '@/app/api/series/route';
import {
  GET as getSeriesRoute,
  PATCH as patchSeriesRoute,
  DELETE as deleteSeriesRoute,
} from '@/app/api/series/[id]/route';
import {
  GET as listVolumesRoute,
  POST as createVolumesRoute,
} from '@/app/api/series/[id]/volumes/route';
import { GET as tocRoute } from '@/app/api/series/[id]/toc/route';
import { GET as chaptersRoute } from '@/app/api/series/[id]/chapters/route';
import { GET as releasesRoute } from '@/app/api/series/[id]/releases/route';
import { GET as hydrationRoute } from '@/app/api/series/[id]/hydration-status/route';
import { POST as refreshMetadataRoute } from '@/app/api/series/[id]/refresh-metadata/route';
import {
  GET as renamePreviewRoute,
  POST as renameApplyRoute,
} from '@/app/api/series/[id]/rename/route';
import { POST as chapterReadRoute } from '@/app/api/series/[id]/chapters/[chapterId]/read/route';
import {
  GET as getLinkRoute,
  PUT as putLinkRoute,
  DELETE as deleteLinkRoute,
} from '@/app/api/series/[id]/suwayomi/link/route';
import { GET as suwayomiSearchRoute } from '@/app/api/series/[id]/suwayomi/search/route';
import {
  GET as listBookSeriesRoute,
  POST as createBookSeriesRoute,
} from '@/app/api/book-series/route';
import {
  GET as getBookSeriesRoute,
  PATCH as patchBookSeriesRoute,
  DELETE as deleteBookSeriesRoute,
} from '@/app/api/book-series/[id]/route';
import { POST as addMemberRoute } from '@/app/api/book-series/[id]/members/route';
import { DELETE as removeMemberRoute } from '@/app/api/book-series/[id]/members/[seriesId]/route';
import { POST as refreshBookSeriesRoute } from '@/app/api/book-series/[id]/refresh/route';
import { POST as matchBookSeriesRoute } from '@/app/api/book-series/[id]/match/route';
import { POST as matchCandidatesRoute } from '@/app/api/book-series/match-candidates/route';
import { POST as convertRoute } from '@/app/api/book-series/convert/route';
import { GET as listGroupsRoute, POST as createGroupRoute } from '@/app/api/library/groups/route';
import {
  PATCH as patchGroupRoute,
  DELETE as deleteGroupRoute,
} from '@/app/api/library/groups/[id]/route';
import { GET as summaryRoute } from '@/app/api/library/summary/route';
import {
  GET as renameAllPreviewRoute,
  POST as renameAllRoute,
} from '@/app/api/library/rename-all/route';
import { POST as healthScanRoute } from '@/app/api/library/health-scan/route';
import { POST as rerouteRoute } from '@/app/api/library-files/[id]/reroute/route';
import { GET as profileRoute } from '@/app/api/profile/[userId]/route';
import { GET as dashboardRoute } from '@/app/api/dashboard/route';
import { GET as getPrefsRoute, PUT as putPrefsRoute } from '@/app/api/dashboard/prefs/route';
import {
  SeriesCreateBody,
  SeriesListQuery,
  SeriesPatchBody,
  SeriesDeleteQuery,
} from '@/server/openapi/schemas/series';
import {
  AddMemberBody,
  ConvertToBookSeriesBody,
  CreateBookSeriesBody,
  MatchBookSeriesBody,
  MatchCandidatesBody,
  UpdateBookSeriesBody,
} from '@/server/openapi/schemas/book-series';
import {
  LibraryFileRerouteBody,
  LibraryGroupCreateBody,
  LibraryGroupPatchBody,
} from '@/server/openapi/schemas/library';
import { SuwayomiManualLinkBody, SuwayomiSearchQuery } from '@/server/openapi/schemas/suwayomi';

const seriesId = z.number().int().positive().describe('Series id (from search_library).');
const bookSeriesId = z
  .number()
  .int()
  .positive()
  .describe('Book series (collection) id (from list_book_series).');
const groupId = z
  .number()
  .int()
  .positive()
  .describe('Library group id (from list_library_groups).');
const bookSeriesTypes = z.enum(['light_novel', 'ebook', 'audiobook']);

const str = (v: number) => String(v);

const idParams = (a: { id: number }) => ({ params: { id: str(a.id) } });
function idAndBody<T extends { id: number }>(a: T) {
  const { id, ...body } = a;
  return { params: { id: str(id) }, body };
}

// ---------------------------------------------------------------------------
// Read tools
// ---------------------------------------------------------------------------

const searchLibrary = simpleTool({
  name: 'search_library',
  title: 'Search the library',
  description:
    'List or search the series in the library (manga, comics, light novels, ebooks, audiobooks), paginated. `q` matches titles. Returns title, content type, monitored state, volume and downloaded counts, reading state and download health.',
  input: z.object({
    q: SeriesListQuery.shape.q.describe('Title search text.'),
    page: z.number().int().min(1).optional().describe('Page number, default 1.'),
    limit: z.number().int().min(1).max(100).optional().describe('Page size, default 20.'),
    sort: z
      .enum(['added_at:desc', 'added_at:asc', 'title:asc'])
      .optional()
      .describe('Sort order, default added_at:desc.'),
  }),
  ref: route('GET', '/api/series', listSeriesRoute, { safe: true }),
  toInput: (a) => ({ query: a }),
});

const getSeries = multiTool({
  name: 'get_series',
  title: 'Get a series',
  description:
    'Read one series. `section` picks what to return: details (default: metadata, monitoring settings and the full volume list with status and read state, any content type), volumes (plain volume rows), chapters (every chapter with on-disk, downloading, your read state and the files it owns), toc (table of contents of the epub/pdf; empty for comics, manga archives and audiobooks), releases (indexer releases found, up to 200, with ownership), hydration_status (are metadata jobs still running), suwayomi_link (linked Suwayomi manga; manga and comic), suwayomi_search (admin: search one Suwayomi source, needs sourceId, optional q; scrapes the source), rename_preview (admin: planned folder and file renames, changes nothing).',
  selector: 'section',
  fallback: 'details',
  ops: {
    details: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}', getSeriesRoute, { safe: true }),
      toInput: idParams,
    }),
    volumes: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}/volumes', listVolumesRoute, { safe: true }),
      toInput: idParams,
    }),
    chapters: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}/chapters', chaptersRoute, { safe: true }),
      toInput: idParams,
    }),
    toc: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}/toc', tocRoute, { safe: true }),
      toInput: idParams,
    }),
    releases: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}/releases', releasesRoute, { safe: true }),
      toInput: idParams,
    }),
    hydration_status: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}/hydration-status', hydrationRoute, { safe: true }),
      toInput: idParams,
    }),
    suwayomi_link: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}/suwayomi/link', getLinkRoute, { safe: true }),
      toInput: idParams,
    }),
    suwayomi_search: op({
      schema: z.object({ id: seriesId, ...SuwayomiSearchQuery.shape }),
      ref: route('GET', '/api/series/{id}/suwayomi/search', suwayomiSearchRoute, { safe: true }),
      toInput: (a) => ({
        params: { id: str(a.id) },
        query: { sourceId: a.sourceId, q: a.q },
      }),
    }),
    rename_preview: op({
      schema: z.object({ id: seriesId }),
      ref: route('GET', '/api/series/{id}/rename', renamePreviewRoute, { safe: true }),
      toInput: idParams,
    }),
  },
});

const listBookSeries = simpleTool({
  name: 'list_book_series',
  title: 'List book series',
  description:
    'List book series (collections grouping several light novel, ebook or audiobook titles), optionally for one content type.',
  input: z.object({ contentType: bookSeriesTypes.optional() }),
  ref: route('GET', '/api/book-series', listBookSeriesRoute, { safe: true }),
  toInput: (a) => ({ query: { contentType: a.contentType } }),
});

const getBookSeries = simpleTool({
  name: 'get_book_series',
  title: 'Get a book series',
  description:
    'Get one book series with its member titles and catalogue entries (owned and still-missing books in reading order).',
  input: z.object({ id: bookSeriesId }),
  ref: route('GET', '/api/book-series/{id}', getBookSeriesRoute, { safe: true }),
  toInput: idParams,
});

const findBookSeriesCandidates = simpleTool({
  name: 'find_book_series_candidates',
  title: 'Find book series candidates',
  description:
    'Admin only. Look up provider collections (Open Library, iTunes, Audible, Google Books) for a set of library titles (`seriesIds`) or a free-text `query` - exactly one of the two. Changes nothing. A `query` where every provider failed is an error (providers-unavailable), not an empty list. Use before manage_book_series match or convert.',
  input: z.object(MatchCandidatesBody.shape),
  ref: route('POST', '/api/book-series/match-candidates', matchCandidatesRoute, { safe: true }),
  toInput: (a) => ({ body: a }),
  adminOnly: true,
});

const listLibraryGroups = simpleTool({
  name: 'list_library_groups',
  title: 'List library groups',
  description:
    'List the library groups (the folder-like tree series are filed under) with display paths and series counts.',
  input: z.object({}),
  ref: route('GET', '/api/library/groups', listGroupsRoute, { safe: true }),
});

const getLibrarySummary = multiTool({
  name: 'get_library_summary',
  title: 'Get library summary',
  description:
    'Library-wide read. `section` picks: summary (default: total series, monitored series, monitored series with missing volumes) or rename_preview (admin: planned folder and file renames for every series with pending changes under the naming templates; changes nothing, can be slow on large libraries).',
  selector: 'section',
  fallback: 'summary',
  ops: {
    summary: op({
      schema: z.object({}),
      ref: route('GET', '/api/library/summary', summaryRoute, { safe: true }),
    }),
    rename_preview: op({
      schema: z.object({}),
      ref: route('GET', '/api/library/rename-all', renameAllPreviewRoute, { safe: true }),
    }),
  },
});

const getDashboard = multiTool({
  name: 'get_dashboard',
  title: 'Get the dashboard',
  description:
    'Read the current user dashboard. `section` picks: dashboard (default: stats for `range` week/month/year/all, continue-reading and the household activity feed) or prefs (widget order and which widgets are enabled; needed before update_dashboard_prefs).',
  selector: 'section',
  fallback: 'dashboard',
  ops: {
    dashboard: op({
      schema: z.object({
        range: z
          .enum(['week', 'month', 'year', 'all'])
          .optional()
          .describe('Stats period, default week.'),
      }),
      ref: route('GET', '/api/dashboard', dashboardRoute, { safe: true }),
      toInput: (a) => ({ query: { range: a.range } }),
    }),
    prefs: op({
      schema: z.object({}),
      ref: route('GET', '/api/dashboard/prefs', getPrefsRoute, { safe: true }),
    }),
  },
});

const getUserProfile = simpleTool({
  name: 'get_user_profile',
  title: 'Get a user profile',
  description:
    'Get your own profile: reading stats and recent activity. Pass your own user id (from whoami); profiles are private, so any other id answers 404.',
  input: z.object({ userId: z.number().int().positive().describe('User id.') }),
  ref: route('GET', '/api/profile/{userId}', profileRoute, { safe: true }),
  toInput: (a) => ({ params: { userId: str(a.userId) } }),
});

// ---------------------------------------------------------------------------
// Write tools
// ---------------------------------------------------------------------------

const addSeries = simpleTool({
  name: 'add_series',
  title: 'Add a series to the library',
  description:
    'Add a new series. `series` is a body whose shape depends on contentType: manga (anilistId or mangadexId, titles, status), comic (comicvineId, titleEnglish), light_novel (anilistId or novelUpdatesSlug, titleEnglish), ebook (flow "single" or "series", olid, title) or audiobook (title, optional asin). All need qualityProfileId. Optional monitoring none/all/missing/future/auto (auto: all for a finished, cancelled or single-volume series, otherwise future). `suwayomiLink` (manga and comic only) is admin-only. `bookSeriesId` (ebook and audiobook only, admin-only) joins the new title to that collection as a manual member (404 when unknown, 422 for another content type). Queues metadata hydration and a release search (which may start downloads when monitoring is on).',
  input: z.object({
    series: SeriesCreateBody.describe('Create body; the contentType field selects the shape.'),
  }),
  ref: route('POST', '/api/series', createSeriesRoute),
  toInput: (a) => ({ body: a.series }),
});

const manageSeries = multiTool({
  name: 'manage_series',
  title: 'Manage a series',
  description:
    'Change or act on one existing series. `action`: update (admin: id + any of titleEnglish/titleRomaji/titleNative, mangadexId, status, coverUrl, description, totalVolumes, totalChapters, rootPath, monitoring none/all/future/missing, granularity volume/chapter, ownedThroughChapter, qualityProfileId, extraSearchTermsJson, groupId; only given fields change); delete (admin: id, optional deleteFiles=true also deletes files on disk and torrents in the torrent client (qBittorrent or rTorrent) with their data, cannot be undone); refresh_metadata (admin: queue metadata re-hydration, background); apply_rename (admin: rename the series folder and files on disk to the naming templates, moves files; preview first with get_series rename_preview); add_volumes (admin: create volume rows for inclusive range from..to, max 999); mark_chapter_read (id, chapterId, read true/false for the current user; chapter-granularity manga, comics, light novels).',
  selector: 'action',
  destructive: true,
  ops: {
    update: op({
      schema: z.object({ id: seriesId, ...SeriesPatchBody.shape }),
      ref: route('PATCH', '/api/series/{id}', patchSeriesRoute),
      toInput: idAndBody,
    }),
    delete: op({
      schema: z.object({
        id: seriesId,
        deleteFiles: z
          .boolean()
          .optional()
          .describe('delete: also delete files on disk and torrents with data. Default false.'),
      }),
      ref: route('DELETE', '/api/series/{id}', deleteSeriesRoute),
      toInput: (a) => ({
        params: { id: str(a.id) },
        query: SeriesDeleteQuery.parse({ deleteFiles: a.deleteFiles ? 'true' : 'false' }),
      }),
    }),
    refresh_metadata: op({
      schema: z.object({ id: seriesId }),
      ref: route('POST', '/api/series/{id}/refresh-metadata', refreshMetadataRoute),
      toInput: idParams,
    }),
    apply_rename: op({
      schema: z.object({ id: seriesId }),
      ref: route('POST', '/api/series/{id}/rename', renameApplyRoute),
      toInput: idParams,
    }),
    add_volumes: op({
      schema: z.object({
        id: seriesId,
        from: z.number().int().min(1).max(10000).describe('add_volumes: first volume number.'),
        to: z.number().int().min(1).max(10000).describe('add_volumes: last volume number.'),
      }),
      ref: route('POST', '/api/series/{id}/volumes', createVolumesRoute),
      toInput: idAndBody,
    }),
    mark_chapter_read: op({
      schema: z.object({
        id: seriesId,
        chapterId: z
          .number()
          .int()
          .positive()
          .describe('mark_chapter_read: chapter id from get_series.'),
        read: z.boolean().describe('mark_chapter_read: true for read, false for unread.'),
      }),
      ref: route('POST', '/api/series/{id}/chapters/{chapterId}/read', chapterReadRoute),
      toInput: (a) => ({
        params: { id: str(a.id), chapterId: str(a.chapterId) },
        body: { read: a.read },
      }),
    }),
  },
});

const manageSuwayomiLink = multiTool({
  name: 'manage_suwayomi_link',
  title: 'Manage a Suwayomi link',
  description:
    'Admin only. Manga and comic series only. `action`: set (link the series to a Suwayomi manga found via get_series suwayomi_search; confirmed at once and used for grabs; needs sourceId, sourceName, mangaId, mangaTitle, mangaUrl) or remove (unlink the series).',
  selector: 'action',
  adminOnly: true,
  destructive: true,
  idempotent: true,
  ops: {
    set: op({
      schema: z.object({ id: seriesId, ...SuwayomiManualLinkBody.shape }),
      ref: route('PUT', '/api/series/{id}/suwayomi/link', putLinkRoute),
      toInput: idAndBody,
    }),
    remove: op({
      schema: z.object({ id: seriesId }),
      ref: route('DELETE', '/api/series/{id}/suwayomi/link', deleteLinkRoute),
      toInput: idParams,
    }),
  },
});

const manageBookSeries = multiTool({
  name: 'manage_book_series',
  title: 'Manage book series',
  description:
    'Admin only. Manage collections of light novel, ebook or audiobook titles. `action`: create (name, contentType; empty manual collection); update (id + name/description/coverUrl); delete (id; removes the collection, member links and catalogue, member titles stay in the library); add_member (id, seriesId, optional position; content types must match; moves the title out of any other collection); remove_member (id, seriesId; the series is not deleted); match (id + candidate from find_book_series_candidates; overwrites name, cover, description, catalogue); refresh (id; re-run saga detection for all members, background); convert (seriesIds + exactly one of candidate, manualName or targetBookSeriesId; groups standalone titles into a new, matched or existing collection, moving them out of other collections; targetBookSeriesId merges into any existing collection without touching its metadata).',
  selector: 'action',
  adminOnly: true,
  destructive: true,
  ops: {
    create: op({
      schema: z.object(CreateBookSeriesBody.shape),
      ref: route('POST', '/api/book-series', createBookSeriesRoute),
      toInput: (a) => ({ body: a }),
    }),
    update: op({
      schema: z.object({ id: bookSeriesId, ...UpdateBookSeriesBody.shape }),
      ref: route('PATCH', '/api/book-series/{id}', patchBookSeriesRoute),
      toInput: idAndBody,
    }),
    delete: op({
      schema: z.object({ id: bookSeriesId }),
      ref: route('DELETE', '/api/book-series/{id}', deleteBookSeriesRoute),
      toInput: idParams,
    }),
    add_member: op({
      schema: z.object({ id: bookSeriesId, ...AddMemberBody.shape }),
      ref: route('POST', '/api/book-series/{id}/members', addMemberRoute),
      toInput: idAndBody,
    }),
    remove_member: op({
      schema: z.object({ id: bookSeriesId, seriesId }),
      ref: route('DELETE', '/api/book-series/{id}/members/{seriesId}', removeMemberRoute),
      toInput: (a) => ({
        params: { id: str(a.id), seriesId: str(a.seriesId) },
      }),
    }),
    match: op({
      schema: z.object({ id: bookSeriesId, ...MatchBookSeriesBody.shape }),
      ref: route('POST', '/api/book-series/{id}/match', matchBookSeriesRoute),
      toInput: idAndBody,
    }),
    refresh: op({
      schema: z.object({ id: bookSeriesId }),
      ref: route('POST', '/api/book-series/{id}/refresh', refreshBookSeriesRoute),
      toInput: idParams,
    }),
    convert: op({
      schema: z.object(ConvertToBookSeriesBody.shape),
      ref: route('POST', '/api/book-series/convert', convertRoute),
      toInput: (a) => ({ body: a }),
    }),
  },
});

const manageLibraryGroup = multiTool({
  name: 'manage_library_group',
  title: 'Manage library groups',
  description:
    'Admin only. `action`: create (name, optional parentId; root when omitted); update (id + name and/or parentId, null moves to root); delete (id; recursive: sub-groups AND every series filed under them are deleted, cannot be undone).',
  selector: 'action',
  adminOnly: true,
  destructive: true,
  ops: {
    create: op({
      schema: z.object(LibraryGroupCreateBody.shape),
      ref: route('POST', '/api/library/groups', createGroupRoute),
      toInput: (a) => ({ body: a }),
    }),
    update: op({
      schema: z.object({ id: groupId, ...LibraryGroupPatchBody.shape }),
      ref: route('PATCH', '/api/library/groups/{id}', patchGroupRoute),
      toInput: idAndBody,
    }),
    delete: op({
      schema: z.object({ id: groupId }),
      ref: route('DELETE', '/api/library/groups/{id}', deleteGroupRoute),
      toInput: idParams,
    }),
  },
});

const libraryMaintenance = multiTool({
  name: 'library_maintenance',
  title: 'Library maintenance',
  description:
    'Admin only. Library-wide file operations. `action`: rename_all (admin: queue a background job renaming folders and files of every series to the naming templates, moves files; preview with get_library_summary rename_preview); health_scan (admin: queue a background job that opens every library file and DELETES corrupt or wrong-format ones, re-grabbing where possible; refused while a scan runs); reroute_file (admin: id = library file id, seriesId = target series, exactly one of volumeNumber or chapterNumber; moves the file on disk; the tracks of a multi-track audiobook part are renamed with their track number so playback order is kept).',
  selector: 'action',
  // Every operation moves or deletes files on disk and its route is admin-only.
  adminOnly: true,
  destructive: true,
  ops: {
    rename_all: op({
      schema: z.object({}),
      ref: route('POST', '/api/library/rename-all', renameAllRoute),
    }),
    health_scan: op({
      schema: z.object({}),
      ref: route('POST', '/api/library/health-scan', healthScanRoute),
    }),
    reroute_file: op({
      schema: z.object({
        id: z.number().int().positive().describe('reroute_file: library file id.'),
        ...LibraryFileRerouteBody.shape,
      }),
      ref: route('POST', '/api/library-files/{id}/reroute', rerouteRoute),
      toInput: idAndBody,
    }),
  },
});

const updateDashboardPrefs = simpleTool({
  name: 'update_dashboard_prefs',
  title: 'Update dashboard preferences',
  description:
    'Replace the current user dashboard widget layout. `order` must list every widget id exactly once and `enabled` must have a boolean for every widget; read them first with get_dashboard section prefs.',
  input: z.object({
    order: z.array(z.string()).describe('Every widget id, in display order.'),
    enabled: z
      .record(z.string(), z.boolean())
      .describe('Widget id to visible flag, for every widget.'),
  }),
  ref: route('PUT', '/api/dashboard/prefs', putPrefsRoute),
  toInput: (a) => ({ body: a }),
  idempotent: true,
});

export const LIBRARY_TOOLS = toolList(
  searchLibrary,
  getSeries,
  listBookSeries,
  getBookSeries,
  findBookSeriesCandidates,
  listLibraryGroups,
  getLibrarySummary,
  getDashboard,
  getUserProfile,
  addSeries,
  manageSeries,
  manageSuwayomiLink,
  manageBookSeries,
  manageLibraryGroup,
  libraryMaintenance,
  updateDashboardPrefs,
);
