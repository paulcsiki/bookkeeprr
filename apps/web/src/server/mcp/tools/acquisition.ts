import { z } from 'zod';
import { multiTool, op, simpleTool, toolList } from '@/server/mcp/define-tool';
import { route } from '@/server/mcp/route-ref';
import { CONTENT_TYPES } from '@/server/content-type';
import { DISCOVER_DETAIL_SOURCES, METADATA_PROVIDERS } from '@/server/discover/providers';
import { GET as discoverBrowseRoute } from '@/app/api/discover/browse/route';
import { GET as discoverCategoryRoute } from '@/app/api/discover/category/route';
import { GET as discoverDetailRoute } from '@/app/api/discover/detail/route';
import { GET as discoverResolveAudiobookRoute } from '@/app/api/discover/resolve-audiobook/route';
import { GET as discoverSearchRoute } from '@/app/api/discover/search/route';
import { GET as discoverSourcesRoute } from '@/app/api/discover/sources/route';
import { GET as seriesSearchRoute } from '@/app/api/series/search/route';
import { POST as manualGrabRoute } from '@/app/api/series/[id]/manual-grab/route';
import { POST as releaseGrabRoute } from '@/app/api/releases/[id]/grab/route';
import { POST as interactiveSearchRoute } from '@/app/api/search/interactive/route';
import { POST as interactiveGrabRoute } from '@/app/api/search/interactive/grab/route';
import { GET as listDownloadsRoute } from '@/app/api/downloads/route';
import { GET as downloadCountsRoute } from '@/app/api/downloads/counts/route';
import { DELETE as clearHistoryRoute } from '@/app/api/downloads/history/route';
import { POST as pauseAllRoute } from '@/app/api/downloads/pause-all/route';
import { POST as retryFailedRoute } from '@/app/api/downloads/retry-failed/route';
import { DELETE as cancelDownloadRoute } from '@/app/api/downloads/[hash]/route';
import { POST as pauseDownloadRoute } from '@/app/api/downloads/[hash]/pause/route';
import { POST as resumeDownloadRoute } from '@/app/api/downloads/[hash]/resume/route';
import { POST as retryDownloadRoute } from '@/app/api/downloads/[hash]/retry/route';
import { GET as calendarRoute } from '@/app/api/calendar/route';
import { POST as scanStartRoute } from '@/app/api/scan/route';
import { GET as scanGroupsRoute } from '@/app/api/scan/groups/route';
import { POST as groupMatchRoute } from '@/app/api/scan/groups/[dirHash]/match/route';
import { POST as groupConfirmRoute } from '@/app/api/scan/groups/[dirHash]/confirm/route';
import { POST as groupRejectRoute } from '@/app/api/scan/groups/[dirHash]/reject/route';
import { POST as importAdoptRoute } from '@/app/api/library/import/route';
import { POST as importScanRoute } from '@/app/api/library/import/scan/route';
import { POST as jobRunRoute } from '@/app/api/jobs/run/route';
import { GET as getJobRoute } from '@/app/api/jobs/[id]/route';
import { GET as listJobsRoute } from '@/app/api/jobs/route';
import { POST as novelUpdatesResolveRoute } from '@/app/api/integrations/novelupdates/resolve/route';
import { GET as suwayomiLinksRoute } from '@/app/api/suwayomi/links/route';
import { GET as suwayomiUnlinkedRoute } from '@/app/api/suwayomi/unlinked/route';
import { POST as linkConfirmRoute } from '@/app/api/suwayomi/links/[seriesId]/confirm/route';
import { POST as linkProposeRoute } from '@/app/api/suwayomi/links/[seriesId]/propose/route';
import { POST as linkRejectRoute } from '@/app/api/suwayomi/links/[seriesId]/reject/route';
import { GET as suwayomiMangaRoute } from '@/app/api/suwayomi/manga/[mangaId]/route';
import { GET as suwayomiMatchRoute } from '@/app/api/suwayomi/match/route';
import { InteractiveGrabBody, InteractiveSearchBody } from '@/server/openapi/schemas/search';
import { ManualGrabBody } from '@/server/openapi/schemas/series';
import { CalendarQuery } from '@/server/openapi/schemas/calendar';
import { DownloadsRetryFailedBody } from '@/server/openapi/schemas/downloads';
import { ScanGroupMatchBody, ScanStartBody } from '@/server/openapi/schemas/scan';
import { ImportAdoptBody } from '@/server/openapi/schemas/library-import';
import { JobRunBody } from '@/server/openapi/schemas/jobs';
import { SuwayomiConfirmBody, SuwayomiLinksQuery } from '@/server/openapi/schemas/suwayomi';

const contentType = z.enum(CONTENT_TYPES);
const provider = z
  .enum(['all', ...METADATA_PROVIDERS, 'suwayomi'])
  .describe(
    'Metadata provider to restrict to, default all. suwayomi is admin-only and needs sourceId.',
  );
const sourceId = z.string().min(1).describe('Suwayomi source id (from discover sources).');
const seriesId = z.number().int().positive().describe('Series id (from search_library).');
const downloadRef = z
  .string()
  .min(1)
  .describe('Download client reference: the torrent hash (or a Suwayomi ref).');
const dirHash = z.string().min(1).describe('Scan group id (dirHash from list_scan_groups).');

const str = (v: number) => String(v);

// ---------------------------------------------------------------------------
// Read tools
// ---------------------------------------------------------------------------

const discoverSearch = simpleTool({
  name: 'discover_search',
  title: 'Search for new titles',
  description:
    'Search metadata providers (AniList, MyAnimeList, MangaDex, ComicVine, OpenLibrary, Audnex, NovelUpdates, Suwayomi sources) for titles to add, across manga, comics, light novels, ebooks and audiobooks. Results carry the provider ids needed by add_series. Makes external requests; adds nothing.',
  input: z.object({
    q: z.string().min(1).describe('Title search text.'),
    contentType: z
      .enum(['all', ...CONTENT_TYPES])
      .optional()
      .describe('Default all.'),
    provider: provider.optional(),
    sourceId: sourceId.optional(),
    page: z.number().int().min(1).optional().describe('Page number, default 1.'),
  }),
  ref: route('GET', '/api/discover/search', discoverSearchRoute, { safe: true }),
  toInput: (a) => ({ query: a }),
});

const discover = multiTool({
  name: 'discover',
  title: 'Browse and inspect discoverable titles',
  description:
    'Discovery helpers, picked with `section`: browse (default; trending/popular rows for a content type, optional provider), category (one browse row, paginated; needs contentType and row), detail (extended info for one result; needs contentType, source and id), resolve_audiobook (find the Audible ASIN for an audiobook by title and author, needed before add_series for NYT or LibriVox tiles), sources (which providers are configured/enabled and which Suwayomi sources exist). Read-only; makes external requests.',
  selector: 'section',
  fallback: 'browse',
  ops: {
    browse: op({
      schema: z.object({
        contentType: contentType.optional().describe('Default manga.'),
        provider: provider.optional(),
        sourceId: sourceId.optional(),
      }),
      ref: route('GET', '/api/discover/browse', discoverBrowseRoute, { safe: true }),
      toInput: (a) => ({ query: a }),
    }),
    category: op({
      schema: z.object({
        contentType,
        row: z.string().min(1).describe('Row id from a browse result.'),
        page: z.number().int().min(1).optional(),
        sourceId: sourceId.optional(),
      }),
      ref: route('GET', '/api/discover/category', discoverCategoryRoute, { safe: true }),
      toInput: (a) => ({ query: a }),
    }),
    detail: op({
      schema: z.object({
        contentType,
        source: z
          .enum(DISCOVER_DETAIL_SOURCES)
          .exclude(['fixture'])
          .describe('Provider the result came from.'),
        id: z.string().min(1).describe('Provider id of the result.'),
        mdexId: z.string().optional().describe('Cross-linked MangaDex id (chapter counts).'),
        title: z.string().optional().describe('Display title (chapter-count fallback).'),
      }),
      ref: route('GET', '/api/discover/detail', discoverDetailRoute, { safe: true }),
      toInput: (a) => ({ query: a }),
    }),
    resolve_audiobook: op({
      schema: z.object({
        title: z.string().min(1),
        author: z.string().optional(),
      }),
      ref: route('GET', '/api/discover/resolve-audiobook', discoverResolveAudiobookRoute, {
        safe: true,
      }),
      toInput: (a) => ({ query: a }),
    }),
    sources: op({
      schema: z.object({}),
      ref: route('GET', '/api/discover/sources', discoverSourcesRoute, { safe: true }),
    }),
  },
});

const searchMetadata = simpleTool({
  name: 'search_metadata',
  title: 'Search metadata for one content type',
  description:
    'Content-type specific title search used before add_series: manga and light novels (AniList), comics (ComicVine, needs an API key), ebooks (OpenLibrary/Google Books), audiobooks (iTunes; no ASIN). Returns the ids and fields add_series needs for that content type. Read-only.',
  input: z.object({
    q: z.string().min(1).describe('Title search text.'),
    contentType: contentType.optional().describe('Default manga.'),
  }),
  ref: route('GET', '/api/series/search', seriesSearchRoute, { safe: true }),
  toInput: (a) => ({ query: a }),
});

const interactiveSearch = simpleTool({
  name: 'interactive_search',
  title: 'Search indexers for releases',
  description:
    'Search every enabled indexer for releases of one series and return all results (matching ones first) with parsed volume/chapter, seeders, size, ownership and match verdict. Does not start a download itself, but matching results are recorded as known releases for the series and may be picked up by auto-grab; pass a result to grab_release to download it explicitly. Any content type.',
  input: InteractiveSearchBody.extend({
    seriesId,
    queryOverride: z
      .string()
      .min(1)
      .optional()
      .describe('Search text instead of the series title.'),
  }),
  ref: route('POST', '/api/search/interactive', interactiveSearchRoute),
  toInput: (a) => ({ body: a }),
});

const listDownloads = multiTool({
  name: 'list_downloads',
  title: 'List downloads',
  description:
    'Download queue. `section`: list (default; the 200 most recent downloads with series, release, status, live progress, speed, ETA and failure kind) or counts (badge counts of active and failed downloads).',
  selector: 'section',
  fallback: 'list',
  ops: {
    list: op({
      schema: z.object({}),
      ref: route('GET', '/api/downloads', listDownloadsRoute, { safe: true }),
    }),
    counts: op({
      schema: z.object({}),
      ref: route('GET', '/api/downloads/counts', downloadCountsRoute, { safe: true }),
    }),
  },
});

const getCalendar = simpleTool({
  name: 'get_calendar',
  title: 'Release calendar',
  description:
    'Volumes and chapters with a known release date in a date window, across the library. `to` is exclusive. Each entry has `preFloor` (true when a Future only series does not target that unit) and `futureFloor`.',
  input: z.object(CalendarQuery.shape),
  ref: route('GET', '/api/calendar', calendarRoute, { safe: true }),
  toInput: (a) => ({ query: a }),
});

const listScanGroups = simpleTool({
  name: 'list_scan_groups',
  title: 'List library scan groups',
  description:
    'Admin only. Pending groups of files found by a library scan, one per directory, with the proposed match and parser confidence. Review them with manage_scan (match, confirm, reject).',
  input: z.object({}),
  adminOnly: true,
  ref: route('GET', '/api/scan/groups', scanGroupsRoute, { safe: true }),
});

const getJob = simpleTool({
  name: 'get_job',
  title: 'Get a background job',
  description:
    'Status of one background job (for example the jobId returned by manage_scan start or manage_suwayomi_proposal propose): pending, running, done or failed, with result and error.',
  input: z.object({ id: z.number().int().positive().describe('Job id.') }),
  ref: route('GET', '/api/jobs/{id}', getJobRoute, { safe: true }),
  toInput: (a) => ({ params: { id: str(a.id) } }),
});

const listJobs = simpleTool({
  name: 'list_jobs',
  title: 'List recent background tasks',
  description:
    'Admin only. The 50 most recent user-facing background jobs (renames, scans, metadata refreshes, release searches, imports), newest first, with status and error. Scheduler housekeeping such as download polling is left out. Use get_job for one job in full.',
  input: z.object({}),
  ref: route('GET', '/api/jobs', listJobsRoute, { safe: true }),
  adminOnly: true,
});

const scanForImport = simpleTool({
  name: 'scan_library_for_import',
  title: 'Find untracked files for import',
  description:
    'Admin only. Scan the library roots for files not yet tracked and match each to metadata (light novels, ebooks, audiobooks, comics; items belonging to an existing series are offered as add-to-series). Can take a while; changes nothing. Feed chosen rows to import_library_files.',
  input: z.object({}),
  ref: route('POST', '/api/library/import/scan', importScanRoute, { safe: true }),
  adminOnly: true,
});

const resolveNovelUpdates = simpleTool({
  name: 'resolve_novelupdates',
  title: 'Resolve a NovelUpdates slug',
  description:
    'Admin only. Look up the NovelUpdates series slug for a light novel title (and alternate titles). Returns match none, exact or fuzzy with the candidate title. Read-only; one upstream request.',
  input: z.object({
    title: z.string().min(1).max(500),
    altTitles: z.array(z.string().max(500)).max(20).optional(),
  }),
  ref: route('POST', '/api/integrations/novelupdates/resolve', novelUpdatesResolveRoute, {
    safe: true,
  }),
  toInput: (a) => ({ body: a }),
  adminOnly: true,
});

const suwayomiInfo = multiTool({
  name: 'suwayomi_info',
  title: 'Suwayomi discovery info',
  description:
    'Suwayomi read helpers (manga and comic), picked with `section`: links (default; series-to-Suwayomi links, optional status filter proposed/confirmed/rejected/broken; each row has a matchReason), unlinked (admin: manga and comic series with no link or a rejected proposal), manga (admin: one Suwayomi manga with its source and chapter count; needs mangaId; refreshes the chapter list from the source), match (admin: metadata candidates for a Suwayomi manga being added, and which library series each already is; needs contentType manga or comic and q).',
  selector: 'section',
  fallback: 'links',
  ops: {
    links: op({
      schema: z.object({ status: SuwayomiLinksQuery.shape.status }),
      ref: route('GET', '/api/suwayomi/links', suwayomiLinksRoute, { safe: true }),
      toInput: (a) => ({ query: { status: a.status } }),
    }),
    unlinked: op({
      schema: z.object({}),
      ref: route('GET', '/api/suwayomi/unlinked', suwayomiUnlinkedRoute, { safe: true }),
      toInput: () => ({}),
    }),
    manga: op({
      schema: z.object({ mangaId: z.number().int().positive().describe('Suwayomi manga id.') }),
      ref: route('GET', '/api/suwayomi/manga/{mangaId}', suwayomiMangaRoute, { safe: true }),
      toInput: (a) => ({ params: { mangaId: str(a.mangaId) } }),
    }),
    match: op({
      schema: z.object({
        contentType: z.enum(['manga', 'comic']),
        q: z.string().min(1).describe('Title to search the metadata providers for.'),
        sourceId: sourceId.optional(),
        mangaId: z.number().int().positive().optional(),
      }),
      ref: route('GET', '/api/suwayomi/match', suwayomiMatchRoute, { safe: true }),
      toInput: (a) => ({ query: a }),
    }),
  },
});

// ---------------------------------------------------------------------------
// Write tools
// ---------------------------------------------------------------------------

const grabRelease = multiTool({
  name: 'grab_release',
  title: 'Download a release',
  description:
    'Send a release to the download client (qBittorrent or rTorrent; Suwayomi for linked chapter series). Starts a download and, once finished, the importer moves files into the library. `action`: release (id of a known release from get_series releases), interactive (a result from interactive_search: pass seriesId, item, parsed and optional score verbatim, plus force to grab a rejected release again; works for non-matching results too, but only as returned by the search; use grab_magnet for your own link).',
  selector: 'action',
  ops: {
    release: op({
      schema: z.object({
        id: z.number().int().positive().describe('Release id.'),
        force: z
          .boolean()
          .optional()
          .describe(
            "Grab anyway: revive this release's own failed or superseded download and lift its rejection.",
          ),
      }),
      ref: route('POST', '/api/releases/{id}/grab', releaseGrabRoute),
      toInput: (a) => ({ params: { id: str(a.id) }, body: a.force ? { force: true } : {} }),
    }),
    interactive: op({
      schema: InteractiveGrabBody,
      ref: route('POST', '/api/search/interactive/grab', interactiveGrabRoute),
      toInput: (a) => ({ body: a }),
    }),
  },
});

// A free-form magnet is admin-only, so it is its own tool: members never see it.
const grabMagnet = simpleTool({
  name: 'grab_magnet',
  title: 'Download your own magnet link',
  description:
    'Admin only. Send a magnet link you supply to the download client for a series (seriesId + magnet). Starts a download that the importer files into that series once finished. To download a release an indexer found, use grab_release.',
  input: z.object({ seriesId, magnet: ManualGrabBody.shape.magnet }),
  ref: route('POST', '/api/series/{id}/manual-grab', manualGrabRoute),
  toInput: (a) => ({ params: { id: str(a.seriesId) }, body: { magnet: a.magnet } }),
  adminOnly: true,
});

const manageDownload = multiTool({
  name: 'manage_download',
  title: 'Manage downloads',
  description:
    'Admin only. Control the download queue. `action`: pause / resume (one torrent by hash; torrent downloads only, not Suwayomi), retry (re-search a failed download: removes the failed torrent from the client, deleting its files when it stalled or failed health checks, rejects bad releases and queues a new search), cancel (removes the download from its client AND DELETES ITS FILES, and clears the row), pause_all (pause every bookkeeprr torrent), retry_failed (retry all failed downloads, optional kind filter), clear_history (deletes finished and failed download rows).',
  selector: 'action',
  adminOnly: true,
  destructive: true,
  ops: {
    pause: op({
      schema: z.object({ hash: downloadRef }),
      ref: route('POST', '/api/downloads/{hash}/pause', pauseDownloadRoute),
      toInput: (a) => ({ params: { hash: a.hash } }),
    }),
    resume: op({
      schema: z.object({ hash: downloadRef }),
      ref: route('POST', '/api/downloads/{hash}/resume', resumeDownloadRoute),
      toInput: (a) => ({ params: { hash: a.hash } }),
    }),
    retry: op({
      schema: z.object({ hash: downloadRef }),
      ref: route('POST', '/api/downloads/{hash}/retry', retryDownloadRoute),
      toInput: (a) => ({ params: { hash: a.hash } }),
    }),
    cancel: op({
      schema: z.object({ hash: downloadRef }),
      ref: route('DELETE', '/api/downloads/{hash}', cancelDownloadRoute),
      toInput: (a) => ({ params: { hash: a.hash } }),
    }),
    pause_all: op({
      schema: z.object({}),
      ref: route('POST', '/api/downloads/pause-all', pauseAllRoute),
    }),
    retry_failed: op({
      schema: z.object({ kind: DownloadsRetryFailedBody.shape.kind }),
      ref: route('POST', '/api/downloads/retry-failed', retryFailedRoute),
      toInput: (a) => ({ body: a }),
    }),
    clear_history: op({
      schema: z.object({}),
      ref: route('DELETE', '/api/downloads/history', clearHistoryRoute),
    }),
  },
});

const manageScan = multiTool({
  name: 'manage_scan',
  title: 'Scan the library and review matches',
  description:
    'Admin only. Import existing files from a directory. `action`: start (rootPath, optional targetGroupId and structure flat|mirror; enqueues a background scan, returns jobId for get_job; one scan at a time), match (dirHash + anilistId; set the AniList match for a manga group), confirm (dirHash; import the group as the proposed or matched series, registers its files and may create a series), reject (dirHash; discard the group). Review groups with list_scan_groups.',
  selector: 'action',
  // Reads arbitrary host folders and creates series: admin-only, like import.
  adminOnly: true,
  ops: {
    start: op({
      schema: z.object(ScanStartBody.shape),
      ref: route('POST', '/api/scan', scanStartRoute),
      toInput: (a) => ({ body: a }),
    }),
    match: op({
      schema: z.object({ dirHash, anilistId: ScanGroupMatchBody.shape.anilistId }),
      ref: route('POST', '/api/scan/groups/{dirHash}/match', groupMatchRoute),
      toInput: (a) => ({ params: { dirHash: a.dirHash }, body: { anilistId: a.anilistId } }),
    }),
    confirm: op({
      schema: z.object({ dirHash }),
      ref: route('POST', '/api/scan/groups/{dirHash}/confirm', groupConfirmRoute),
      toInput: (a) => ({ params: { dirHash: a.dirHash } }),
    }),
    reject: op({
      schema: z.object({ dirHash }),
      ref: route('POST', '/api/scan/groups/{dirHash}/reject', groupRejectRoute),
      toInput: (a) => ({ params: { dirHash: a.dirHash } }),
    }),
  },
});

const importLibraryFiles = simpleTool({
  name: 'import_library_files',
  title: 'Import untracked files',
  description:
    'Admin only. Adopt untracked files found by scan_library_for_import: each row pairs a scanned item with the chosen metadata candidate (or an existing series), creates or reuses the series and registers the files. Idempotent; files already tracked are skipped.',
  input: z.object(ImportAdoptBody.shape),
  ref: route('POST', '/api/library/import', importAdoptRoute),
  toInput: (a) => ({ body: a }),
  adminOnly: true,
});

const runJob = simpleTool({
  name: 'run_job',
  title: 'Run a background job now',
  description:
    'Admin only. Run a background job immediately and wait for it: qbt_watch (check downloads and start imports), import (process pending imports), library_scan (drain pending scans), housekeeping (applies the retention and seeding-cleanup policies: removes torrents and their files, old jobs, releases, backups and logs).',
  input: z.object(JobRunBody.shape),
  ref: route('POST', '/api/jobs/run', jobRunRoute),
  toInput: (a) => ({ body: a }),
  adminOnly: true,
  destructive: true,
});

const manageSuwayomiProposal = multiTool({
  name: 'manage_suwayomi_proposal',
  title: 'Review Suwayomi link proposals',
  description:
    'Admin only. Manga and comic series. `action`: propose (seriesId; re-run the automatic Suwayomi match for the series in the background, returns jobId), confirm (seriesId; accept the proposed or rejected link, optional switchToChapters, ownedThroughChapter and mangaId guard; may switch the series to chapter tracking so grabs come from Suwayomi), reject (seriesId; reject the link and stop proposals). List proposals with suwayomi_info links.',
  selector: 'action',
  adminOnly: true,
  ops: {
    propose: op({
      schema: z.object({ seriesId }),
      ref: route('POST', '/api/suwayomi/links/{seriesId}/propose', linkProposeRoute),
      toInput: (a) => ({ params: { seriesId: str(a.seriesId) } }),
    }),
    confirm: op({
      schema: z.object({ seriesId, ...SuwayomiConfirmBody.shape }),
      ref: route('POST', '/api/suwayomi/links/{seriesId}/confirm', linkConfirmRoute),
      toInput: (a) => {
        const { seriesId: id, ...body } = a;
        return { params: { seriesId: str(id) }, body };
      },
    }),
    reject: op({
      schema: z.object({ seriesId }),
      ref: route('POST', '/api/suwayomi/links/{seriesId}/reject', linkRejectRoute),
      toInput: (a) => ({ params: { seriesId: str(a.seriesId) } }),
    }),
  },
});

export const ACQUISITION_TOOLS = toolList(
  discoverSearch,
  discover,
  searchMetadata,
  interactiveSearch,
  listDownloads,
  getCalendar,
  listScanGroups,
  getJob,
  listJobs,
  scanForImport,
  resolveNovelUpdates,
  suwayomiInfo,
  grabRelease,
  grabMagnet,
  manageDownload,
  manageScan,
  importLibraryFiles,
  runJob,
  manageSuwayomiProposal,
);
