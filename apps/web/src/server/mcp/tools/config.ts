import { z } from 'zod';
import {
  defineTool,
  multiTool,
  op,
  simpleTool,
  toolList,
  type Operation,
  type ToolCall,
} from '@/server/mcp/define-tool';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { route, type RouteRef } from '@/server/mcp/route-ref';
import { GET as namingGet, PUT as namingPut } from '@/app/api/settings/naming/route';
import { GET as qbtGet, PUT as qbtPut } from '@/app/api/settings/qbt/route';
import { GET as suwayomiGet, PUT as suwayomiPut } from '@/app/api/settings/suwayomi/route';
import { GET as suwayomiSourcesGet } from '@/app/api/settings/suwayomi/sources/route';
import { GET as comicvineGet, PUT as comicvinePut } from '@/app/api/settings/comicvine/route';
import { GET as googlebooksGet, PUT as googlebooksPut } from '@/app/api/settings/googlebooks/route';
import { GET as malGet, PUT as malPut } from '@/app/api/settings/mal/route';
import { GET as nytGet, PUT as nytPut } from '@/app/api/settings/nyt/route';
import { GET as prowlarrGet, PUT as prowlarrPut } from '@/app/api/settings/prowlarr/route';
import {
  GET as flaresolverrGet,
  PUT as flaresolverrPut,
} from '@/app/api/settings/flaresolverr/route';
import { GET as discoverGet, PUT as discoverPut } from '@/app/api/settings/discover/route';
import {
  GET as searchProvidersGet,
  PUT as searchProvidersPut,
} from '@/app/api/settings/search-providers/route';
import { GET as storageGet, PUT as storagePut } from '@/app/api/settings/storage/route';
import {
  GET as notificationsGet,
  PATCH as notificationsPatch,
} from '@/app/api/settings/notifications/route';
import {
  GET as calibreGet,
  PATCH as calibrePatch,
} from '@/app/api/settings/library-sync/calibre/route';
import {
  GET as audiobookshelfGet,
  PATCH as audiobookshelfPatch,
} from '@/app/api/settings/library-sync/audiobookshelf/route';
import { GET as audiobookshelfLibrariesGet } from '@/app/api/settings/library-sync/audiobookshelf/libraries/route';
import { GET as autoGrabGet, PATCH as autoGrabPatch } from '@/app/api/settings/auto-grab/route';
import { GET as housekeepingGet } from '@/app/api/settings/housekeeping/route';
import { PATCH as housekeepingJobsPatch } from '@/app/api/settings/housekeeping/jobs/route';
import { PATCH as housekeepingBackupsPatch } from '@/app/api/settings/housekeeping/backups/route';
import { PATCH as housekeepingReleasesPatch } from '@/app/api/settings/housekeeping/releases/route';
import { PATCH as housekeepingVisibilityPatch } from '@/app/api/settings/housekeeping/visibility/route';
import { GET as matcherGet } from '@/app/api/settings/matcher/route';
import { PATCH as matcherWeightsPatch } from '@/app/api/settings/matcher/weights/route';
import { PATCH as matcherAdultFilterPatch } from '@/app/api/settings/matcher/adult-filter/route';
import { PATCH as matcherAutoReplayPatch } from '@/app/api/settings/matcher/auto-replay/route';
import { GET as publicUrlGet, PUT as publicUrlPut } from '@/app/api/settings/public-url/route';
import { GET as cloudGet } from '@/app/api/settings/cloud/route';
import { GET as cloudTermsGet } from '@/app/api/settings/cloud/terms/route';
import { PATCH as deploymentModePatch } from '@/app/api/settings/deployment-mode/route';
import { PATCH as updatesSettingsPatch } from '@/app/api/settings/updates/route';
import { GET as updatesGet } from '@/app/api/updates/route';
import { GET as updateReleasesGet } from '@/app/api/updates/releases/route';
import { POST as updatesCheckPost } from '@/app/api/updates/check/route';
import {
  GET as torrentClientGet,
  PUT as torrentClientPut,
} from '@/app/api/settings/torrent-client/route';
import { POST as torrentClientTestPost } from '@/app/api/torrent-client/test/route';
import { POST as torrentClientTestPathPost } from '@/app/api/torrent-client/test-path/route';
import { POST as qbtTestPost } from '@/app/api/qbt/test-connection/route';
import { POST as comicvineTestPost } from '@/app/api/comicvine/test-connection/route';
import { POST as flaresolverrTestPost } from '@/app/api/settings/flaresolverr/test/route';
import { POST as malTestPost } from '@/app/api/settings/mal/test/route';
import { POST as nytTestPost } from '@/app/api/settings/nyt/test/route';
import { POST as suwayomiTestPost } from '@/app/api/settings/suwayomi/test/route';
import { POST as notificationsTestPost } from '@/app/api/settings/notifications/test/route';
import { POST as calibreTestPost } from '@/app/api/settings/library-sync/calibre/test/route';
import { POST as audiobookshelfTestPost } from '@/app/api/settings/library-sync/audiobookshelf/test/route';
import { POST as prowlarrTestPost } from '@/app/api/indexers/prowlarr/test/route';
import { POST as prowlarrSyncPost } from '@/app/api/indexers/prowlarr/sync/route';
import { POST as torznabCapsPost } from '@/app/api/indexers/torznab/caps/route';
import { GET as indexersGet, POST as indexersPost } from '@/app/api/indexers/route';
import { PATCH as indexerPatch, DELETE as indexerDelete } from '@/app/api/indexers/[id]/route';
import {
  GET as qualityProfilesGet,
  POST as qualityProfilesPost,
} from '@/app/api/quality-profiles/route';
import {
  PATCH as qualityProfilePatch,
  DELETE as qualityProfileDelete,
} from '@/app/api/quality-profiles/[id]/route';
import {
  QualityProfileCreateBody,
  QualityProfilePatchBody,
} from '@/server/openapi/schemas/quality-profiles';
import { POST as qualityProfileDefaultPost } from '@/app/api/quality-profiles/[id]/default/route';
import { GET as replaysGet, POST as replaysPost } from '@/app/api/settings/matcher/replays/route';
import { GET as replayRunGet } from '@/app/api/settings/matcher/replays/[runId]/route';
import { POST as replayAdoptPost } from '@/app/api/settings/matcher/replays/[runId]/adopt/route';
import { GET as auditEventsGet } from '@/app/api/audit/events/route';
import { GET as logFilesGet } from '@/app/api/audit/logs/files/route';
import { GET as logFileGet } from '@/app/api/audit/logs/files/[name]/route';
import {
  AudiobookshelfPatchBody,
  CalibrePatchBody,
} from '@/server/openapi/schemas/settings-library-sync';
import {
  AutoGrabPatchBody,
  ComicVinePutBody,
  ComicVineTestConnectionBody,
  DiscoverPutBody,
  FlaresolverrSchema,
  FlaresolverrTestBody,
  GoogleBooksPutBody,
  HousekeepingBackupsPatchBody,
  HousekeepingJobsPatchBody,
  HousekeepingReleasesPatchBody,
  HousekeepingVisibilityPatchBody,
  MalPutBody,
  MatcherAdultFilterPatchBody,
  MatcherAutoReplayPatchBody,
  MatcherWeightsPatchBody,
  NamingPutBody,
  NamingQuery,
  NotificationsPatchBody,
  NytPutBody,
  ProwlarrSettingsPutBody,
  PublicUrlPutBody,
  QbtConnectionSchema,
  QbtTestConnectionBody,
  SearchProvidersSchema,
  StoragePutBody,
  SuwayomiSettingsSchema,
  SuwayomiTestBody,
  TorrentClientPutBody,
  TorrentClientTestPathBody,
  UpdatesPatchBody,
} from '@/server/openapi/schemas/settings';
import {
  IndexerCreateBody,
  IndexerPatchBody,
  ProwlarrSyncBody,
  ProwlarrTestBody,
  TorznabCapsBody,
} from '@/server/openapi/schemas/indexers';

const str = (v: number) => String(v);

// GET responses mask stored secrets as "****" (or "••••••••" for notifications
// and library sync). Several PUT/PATCH routes only treat "" as "keep the stored
// value" (qBittorrent, ComicVine, Google Books, notifications, library sync), so
// an agent that echoes a read-back config would overwrite the secret with the
// mask. Map the mask literals to "" before dispatch.
const MASKS = new Set(['****', '••••••••']);
const unmask = <T extends string | null | undefined>(v: T): T | '' =>
  typeof v === 'string' && MASKS.has(v) ? '' : v;

const noInput = z.object({});

function get(path: string, handler: unknown): Operation {
  return op({ schema: noInput, ref: route('GET', path, handler, { safe: true }) });
}

// ---------------------------------------------------------------------------
// get_settings
// ---------------------------------------------------------------------------

const getSettings = multiTool({
  name: 'get_settings',
  title: 'Read configuration',
  description:
    'Admin only. Read one configuration area, picked with `area`: naming (file/folder templates; optional contentType, default manga), torrent_client (the torrent client, qBittorrent or rTorrent: active kind, both connection blocks, download dir, path mappings, leftoverCount), qbt (alias: the qBittorrent block only), suwayomi, suwayomi_sources (installed Suwayomi sources), comicvine, googlebooks, mal, nyt, prowlarr (connection), flaresolverr, discover (trending source), search_providers (which metadata providers are enabled), storage (per-content-type library roots and torrent client categories / labels, torrent cleanup policy, image cache), notifications, calibre and audiobookshelf (library sync), audiobookshelf_libraries, auto_grab, housekeeping (retention), matcher (release scoring weights and adult filter), public_url, cloud, cloud_terms, updates (build info, update state and config), update_releases (recent upstream releases). Secrets are masked ("****"); read-only.',
  selector: 'area',
  adminOnly: true,
  ops: {
    naming: op({
      schema: z.object({ contentType: NamingQuery.shape.contentType }),
      ref: route('GET', '/api/settings/naming', namingGet, { safe: true }),
      toInput: (a) => ({ query: { contentType: a.contentType } }),
    }),
    torrent_client: get('/api/settings/torrent-client', torrentClientGet),
    qbt: get('/api/settings/qbt', qbtGet),
    suwayomi: get('/api/settings/suwayomi', suwayomiGet),
    suwayomi_sources: get('/api/settings/suwayomi/sources', suwayomiSourcesGet),
    comicvine: get('/api/settings/comicvine', comicvineGet),
    googlebooks: get('/api/settings/googlebooks', googlebooksGet),
    mal: get('/api/settings/mal', malGet),
    nyt: get('/api/settings/nyt', nytGet),
    prowlarr: get('/api/settings/prowlarr', prowlarrGet),
    flaresolverr: get('/api/settings/flaresolverr', flaresolverrGet),
    discover: get('/api/settings/discover', discoverGet),
    search_providers: get('/api/settings/search-providers', searchProvidersGet),
    storage: get('/api/settings/storage', storageGet),
    notifications: get('/api/settings/notifications', notificationsGet),
    calibre: get('/api/settings/library-sync/calibre', calibreGet),
    audiobookshelf: get('/api/settings/library-sync/audiobookshelf', audiobookshelfGet),
    audiobookshelf_libraries: get(
      '/api/settings/library-sync/audiobookshelf/libraries',
      audiobookshelfLibrariesGet,
    ),
    auto_grab: get('/api/settings/auto-grab', autoGrabGet),
    housekeeping: get('/api/settings/housekeeping', housekeepingGet),
    matcher: get('/api/settings/matcher', matcherGet),
    public_url: get('/api/settings/public-url', publicUrlGet),
    cloud: get('/api/settings/cloud', cloudGet),
    cloud_terms: get('/api/settings/cloud/terms', cloudTermsGet),
    updates: get('/api/updates', updatesGet),
    update_releases: get('/api/updates/releases', updateReleasesGet),
  },
});

// ---------------------------------------------------------------------------
// update_settings
// ---------------------------------------------------------------------------

type Method = 'PUT' | 'PATCH';

/** One update area: the route body is the area's own fields (minus `area`). */
function put<S extends z.ZodObject>(
  schema: S,
  method: Method,
  path: string,
  handler: unknown,
  fix?: (a: z.infer<S>) => unknown,
): Operation {
  return op({
    schema,
    ref: route(method, path, handler),
    toInput: (a) => ({ body: fix ? fix(a) : a }),
  });
}

const deploymentModeBody = z.object({
  mode: z.enum(['auto', 'docker', 'kubernetes']).describe('Deployment mode override.'),
});

const updateSettings = multiTool({
  name: 'update_settings',
  title: 'Change configuration',
  description:
    'Admin only. Change one configuration area, picked with `area`; send that area\'s fields. PUT-style areas (torrent_client, qbt, suwayomi, comicvine, googlebooks, nyt, mal, prowlarr, flaresolverr, discover, search_providers, storage, notifications, calibre, audiobookshelf, public_url) replace their whole config, so call get_settings first and resend every field you are not changing; naming and the housekeeping, matcher, auto_grab and updates areas are partial (send only what changes). Secrets: get_settings shows them as "****"; sending the masked value back (or "") keeps the stored secret and a real value rotates it. Torrent client and qbt passwords are kept only while the endpoint is unchanged (qBittorrent host, port and useHttps; rTorrent url); changing the endpoint without a new password clears the stored one. Clearing differs per area: in notifications (discordWebhookUrl, appriseUrl), calibre (password) and audiobookshelf (apiToken) null clears the secret; in suwayomi, changing baseUrl to another origin without a new password clears the stored password; in torrent_client and qbt, changing the endpoint without a new password clears it; in comicvine, googlebooks, nyt, mal and prowlarr a stored secret cannot be cleared through this tool. Never invent a secret. Areas: torrent_client (kind qbittorrent|rtorrent|null, qbittorrent {host, port, username, password, useHttps}, rtorrent {url, username, password}, downloadDir, pathMappings [{remote, local}], plus optional confirmClearOld / deleteOldData; changing kind is refused with a message while the old client has downloads in flight or still holds imported torrents, and confirmClearOld: true removes those torrents from the old client, with their data when deleteOldData is true - confirm with the user first), naming (contentType + templates: series_folder, volume, chapter, batch, volume_subfolder; invalid templates are rejected), qbt (alias that edits only the qBittorrent block: host, port, username, password, useHttps), suwayomi (enabled, baseUrl, authMode, username, password, preferredSources, maxEnqueuePerSeriesPerCycle, maxConcurrentDownloads; may queue a link-proposal pass), comicvine / googlebooks / nyt (apiKey), mal (clientId), prowlarr (url, apiKey), flaresolverr (url), discover (trendingSource), search_providers (all provider booleans), storage (contentTypePaths for every content type, torrentCleanup, imageCache; the cleanup policy causes later deletion of torrents and files), notifications (full webhook/apprise/event config), calibre and audiobookshelf (library sync config; null clears a field), auto_grab (dryRun), housekeeping_jobs / housekeeping_backups / housekeeping_releases / housekeeping_visibility (retention periods; housekeeping policies cause later deletion of old jobs, releases, backups and logs), matcher_weights, matcher_adult_filter, matcher_auto_replay (enabled; may enqueue a replay), updates (frequency, behavior, notifyOnIntegrations, showChangelogOnFirstLaunch), public_url (url origin or null), deployment_mode (mode).',
  selector: 'area',
  adminOnly: true,
  destructive: true,
  ops: {
    naming: op({
      schema: z.object({
        contentType: NamingQuery.shape.contentType,
        templates: NamingPutBody.shape.templates,
      }),
      ref: route('PUT', '/api/settings/naming', namingPut),
      toInput: (a) => ({ query: { contentType: a.contentType }, body: { templates: a.templates } }),
    }),
    torrent_client: put(
      z.object(TorrentClientPutBody.shape),
      'PUT',
      '/api/settings/torrent-client',
      torrentClientPut,
      (a) => ({
        ...a,
        qbittorrent: { ...a.qbittorrent, password: unmask(a.qbittorrent.password) },
        rtorrent: { ...a.rtorrent, password: unmask(a.rtorrent.password) },
      }),
    ),
    qbt: put(z.object(QbtConnectionSchema.shape), 'PUT', '/api/settings/qbt', qbtPut, (a) => ({
      ...a,
      password: unmask(a.password),
    })),
    suwayomi: put(
      z.object(SuwayomiSettingsSchema.shape),
      'PUT',
      '/api/settings/suwayomi',
      suwayomiPut,
      (a) => ({ ...a, password: unmask(a.password) }),
    ),
    comicvine: put(
      z.object(ComicVinePutBody.shape),
      'PUT',
      '/api/settings/comicvine',
      comicvinePut,
      (a) => ({ apiKey: unmask(a.apiKey) }),
    ),
    googlebooks: put(
      z.object(GoogleBooksPutBody.shape),
      'PUT',
      '/api/settings/googlebooks',
      googlebooksPut,
      (a) => ({ apiKey: unmask(a.apiKey) }),
    ),
    nyt: put(z.object(NytPutBody.shape), 'PUT', '/api/settings/nyt', nytPut, (a) => ({
      apiKey: unmask(a.apiKey),
    })),
    mal: put(z.object(MalPutBody.shape), 'PUT', '/api/settings/mal', malPut, (a) => ({
      clientId: unmask(a.clientId),
    })),
    prowlarr: put(
      z.object(ProwlarrSettingsPutBody.shape),
      'PUT',
      '/api/settings/prowlarr',
      prowlarrPut,
      (a) => ({ ...a, apiKey: unmask(a.apiKey) }),
    ),
    flaresolverr: put(
      z.object(FlaresolverrSchema.shape),
      'PUT',
      '/api/settings/flaresolverr',
      flaresolverrPut,
    ),
    discover: put(z.object(DiscoverPutBody.shape), 'PUT', '/api/settings/discover', discoverPut),
    search_providers: put(
      z.object(SearchProvidersSchema.shape),
      'PUT',
      '/api/settings/search-providers',
      searchProvidersPut,
    ),
    storage: put(z.object(StoragePutBody.shape), 'PUT', '/api/settings/storage', storagePut),
    notifications: put(
      z.object(NotificationsPatchBody.shape),
      'PATCH',
      '/api/settings/notifications',
      notificationsPatch,
      (a) => ({
        ...a,
        discordWebhookUrl: unmask(a.discordWebhookUrl),
        appriseUrl: unmask(a.appriseUrl),
      }),
    ),
    calibre: put(
      z.object(CalibrePatchBody.shape),
      'PATCH',
      '/api/settings/library-sync/calibre',
      calibrePatch,
      (a) => ({ ...a, password: unmask(a.password) }),
    ),
    audiobookshelf: put(
      z.object(AudiobookshelfPatchBody.shape),
      'PATCH',
      '/api/settings/library-sync/audiobookshelf',
      audiobookshelfPatch,
      (a) => ({ ...a, apiToken: unmask(a.apiToken) }),
    ),
    auto_grab: put(
      z.object(AutoGrabPatchBody.shape),
      'PATCH',
      '/api/settings/auto-grab',
      autoGrabPatch,
    ),
    housekeeping_jobs: put(
      z.object(HousekeepingJobsPatchBody.shape),
      'PATCH',
      '/api/settings/housekeeping/jobs',
      housekeepingJobsPatch,
    ),
    housekeeping_backups: put(
      z.object(HousekeepingBackupsPatchBody.shape),
      'PATCH',
      '/api/settings/housekeeping/backups',
      housekeepingBackupsPatch,
    ),
    housekeeping_releases: put(
      z.object(HousekeepingReleasesPatchBody.shape),
      'PATCH',
      '/api/settings/housekeeping/releases',
      housekeepingReleasesPatch,
    ),
    housekeeping_visibility: put(
      z.object(HousekeepingVisibilityPatchBody.shape),
      'PATCH',
      '/api/settings/housekeeping/visibility',
      housekeepingVisibilityPatch,
    ),
    matcher_weights: put(
      z.object(MatcherWeightsPatchBody.shape),
      'PATCH',
      '/api/settings/matcher/weights',
      matcherWeightsPatch,
    ),
    matcher_adult_filter: put(
      z.object(MatcherAdultFilterPatchBody.shape),
      'PATCH',
      '/api/settings/matcher/adult-filter',
      matcherAdultFilterPatch,
    ),
    matcher_auto_replay: put(
      z.object(MatcherAutoReplayPatchBody.shape),
      'PATCH',
      '/api/settings/matcher/auto-replay',
      matcherAutoReplayPatch,
    ),
    updates: put(
      z.object(UpdatesPatchBody.shape),
      'PATCH',
      '/api/settings/updates',
      updatesSettingsPatch,
    ),
    public_url: put(
      z.object(PublicUrlPutBody.shape),
      'PUT',
      '/api/settings/public-url',
      publicUrlPut,
    ),
    deployment_mode: put(
      deploymentModeBody,
      'PATCH',
      '/api/settings/deployment-mode',
      deploymentModePatch,
    ),
  },
});

// ---------------------------------------------------------------------------
// test_settings (read-like POSTs)
// ---------------------------------------------------------------------------

function testOp<S extends z.ZodObject>(
  schema: S,
  path: string,
  handler: unknown,
  fix?: (a: z.infer<S>) => unknown,
  safe = true,
): Operation {
  return op({
    schema,
    ref: route('POST', path, handler, { safe }),
    toInput: (a) => ({ body: fix ? fix(a) : {} }),
  });
}

const torrentClientTestInput = z.object({
  kind: z.enum(['qbittorrent', 'rtorrent']).describe('Which client to probe.'),
  host: z.string().optional().describe('qbittorrent only.'),
  port: z.number().int().min(1).max(65535).optional().describe('qbittorrent only.'),
  useHttps: z.boolean().optional().describe('qbittorrent only.'),
  url: z.string().optional().describe('rtorrent only: the XML-RPC endpoint.'),
  username: z.string(),
  password: z
    .string()
    .optional()
    .describe('Blank or "****" reuses the stored password only for an unchanged endpoint.'),
});

const testSettingsBase = multiTool({
  name: 'test_settings',
  title: 'Test a connection',
  description:
    'Admin only. Check that a configured integration works, picked with `area`: torrent_client (kind qbittorrent with host, port, username, useHttps, or kind rtorrent with url, username; optional password; probes the submitted unsaved fields), torrent_client_path (path, optional pathMappings: shows how a client path maps to this server and whether it exists), qbt (alias: host, port, username, useHttps, optional password), comicvine (optional apiKey), flaresolverr (optional url), mal and nyt (test the stored key), suwayomi (all fields optional), prowlarr (optional url, apiKey), torznab_caps (url, apiKey or indexerId; lists a Torznab endpoint\'s categories). A blank or "****" password/key falls back to the stored secret, but only when the whole endpoint matches the stored one (qBittorrent host, port and useHttps; rTorrent or other service url): testing a different endpoint needs the credential supplied ("Supply the credential to test a different host"). Nothing is saved. Notification and library-sync tests have side effects: use run_integration_test.',
  selector: 'area',
  adminOnly: true,
  ops: {
    torrent_client: testOp(
      torrentClientTestInput,
      '/api/torrent-client/test',
      torrentClientTestPost,
      (a) => ({
        ...a,
        password: unmask(a.password),
      }),
    ),
    torrent_client_path: testOp(
      z.object(TorrentClientTestPathBody.shape),
      '/api/torrent-client/test-path',
      torrentClientTestPathPost,
      (a) => a,
    ),
    qbt: testOp(
      z.object({
        host: QbtTestConnectionBody.shape.host,
        port: QbtTestConnectionBody.shape.port,
        username: QbtTestConnectionBody.shape.username,
        useHttps: QbtTestConnectionBody.shape.useHttps,
        password: QbtTestConnectionBody.shape.password,
      }),
      '/api/qbt/test-connection',
      qbtTestPost,
      (a) => ({ ...a, password: unmask(a.password) }),
    ),
    comicvine: testOp(
      z.object({ apiKey: ComicVineTestConnectionBody.shape.apiKey }),
      '/api/comicvine/test-connection',
      comicvineTestPost,
      (a) => ({ apiKey: unmask(a.apiKey) }),
    ),
    flaresolverr: testOp(
      z.object({ url: FlaresolverrTestBody.shape.url }),
      '/api/settings/flaresolverr/test',
      flaresolverrTestPost,
      (a) => ({ url: a.url }),
    ),
    mal: testOp(noInput, '/api/settings/mal/test', malTestPost),
    nyt: testOp(noInput, '/api/settings/nyt/test', nytTestPost),
    suwayomi: testOp(
      z.object(SuwayomiTestBody.shape),
      '/api/settings/suwayomi/test',
      suwayomiTestPost,
      (a) => ({ ...a, password: unmask(a.password) }),
    ),
    prowlarr: testOp(
      z.object(ProwlarrTestBody.shape),
      '/api/indexers/prowlarr/test',
      prowlarrTestPost,
      (a) => ({ url: a.url, apiKey: unmask(a.apiKey) }),
    ),
    torznab_caps: testOp(
      z.object(TorznabCapsBody.shape),
      '/api/indexers/torznab/caps',
      torznabCapsPost,
      (a) => ({ ...a, apiKey: unmask(a.apiKey) }),
    ),
  },
});

const runIntegrationTest = multiTool({
  name: 'run_integration_test',
  title: 'Run an integration test with side effects',
  description:
    'Admin only. Run a test that acts on an external system, picked with `area`: notifications (sends a real test notification to the configured Discord/Apprise targets), calibre (triggers a library refresh on the configured Calibre server), audiobookshelf (triggers a library scan on the configured Audiobookshelf server). Uses the saved configuration; nothing is saved.',
  selector: 'area',
  adminOnly: true,
  ops: {
    notifications: testOp(
      noInput,
      '/api/settings/notifications/test',
      notificationsTestPost,
      undefined,
      false,
    ),
    calibre: testOp(
      noInput,
      '/api/settings/library-sync/calibre/test',
      calibreTestPost,
      undefined,
      false,
    ),
    audiobookshelf: testOp(
      noInput,
      '/api/settings/library-sync/audiobookshelf/test',
      audiobookshelfTestPost,
      undefined,
      false,
    ),
  },
});

const torrentClientSettingsRef = route('GET', '/api/settings/torrent-client', torrentClientGet, {
  safe: true,
});
const qbtSettingsRef = route('GET', '/api/settings/qbt', qbtGet, { safe: true });
const prowlarrSettingsRef = route('GET', '/api/settings/prowlarr', prowlarrGet, { safe: true });
const indexersListRef = route('GET', '/api/indexers', indexersGet, { safe: true });

const sameUrl = (a: string, b: string) =>
  a.trim().replace(/\/+$/, '').toLowerCase() === b.trim().replace(/\/+$/, '').toLowerCase();

const credentialNeeded = (): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: 'Supply the credential to test a different host' }],
});

async function readStored(call: ToolCall, ref: RouteRef): Promise<unknown | CallToolResult> {
  const res = await call(ref);
  if (res.isError === true) return res;
  const first = res.content[0];
  return first?.type === 'text' ? (JSON.parse(first.text) as unknown) : null;
}

const isToolError = (v: unknown): v is CallToolResult =>
  typeof v === 'object' && v !== null && 'content' in v && 'isError' in v;

const isBlank = (v: unknown) =>
  v === undefined || v === '' || (typeof v === 'string' && MASKS.has(v));

/** Full qBittorrent endpoint equality: host (case-insensitive), port and useHttps. */
function sameQbtEndpoint(a: Record<string, unknown>, s: Record<string, unknown>): boolean {
  return (
    typeof a.host === 'string' &&
    typeof s.host === 'string' &&
    a.host.trim().toLowerCase() === s.host.trim().toLowerCase() &&
    a.port === s.port &&
    a.useHttps === s.useHttps
  );
}

/**
 * Areas whose test route falls back to a STORED secret when none is supplied.
 * Without a supplied credential the target must equal the stored one, so an
 * agent can never aim a stored secret at another host.
 */
async function checkStoredSecretTarget(
  args: Record<string, unknown>,
  call: ToolCall,
): Promise<CallToolResult | null> {
  if (args.area === 'torrent_client' && isBlank(args.password)) {
    const stored = await readStored(call, torrentClientSettingsRef);
    if (isToolError(stored)) return stored;
    const all = (stored ?? {}) as {
      qbittorrent?: Record<string, unknown>;
      rtorrent?: Record<string, unknown>;
    };
    if (args.kind === 'rtorrent') {
      const storedUrl = all.rtorrent?.url;
      if (
        typeof args.url !== 'string' ||
        typeof storedUrl !== 'string' ||
        !sameUrl(args.url, storedUrl)
      ) {
        return credentialNeeded();
      }
    } else if (!sameQbtEndpoint(args, all.qbittorrent ?? {})) {
      return credentialNeeded();
    }
  }
  if (args.area === 'qbt' && isBlank(args.password)) {
    const stored = await readStored(call, qbtSettingsRef);
    if (isToolError(stored)) return stored;
    if (!sameQbtEndpoint(args, (stored ?? {}) as Record<string, unknown>))
      return credentialNeeded();
  }
  if (args.area === 'prowlarr' && isBlank(args.apiKey) && typeof args.url === 'string') {
    if (args.url.trim() !== '') {
      const stored = await readStored(call, prowlarrSettingsRef);
      if (isToolError(stored)) return stored;
      const storedUrl = (stored as { url?: unknown } | null)?.url;
      if (typeof storedUrl !== 'string' || !sameUrl(args.url, storedUrl)) return credentialNeeded();
    }
  }
  if (args.area === 'torznab_caps' && isBlank(args.apiKey) && typeof args.indexerId === 'number') {
    const listed = await readStored(call, indexersListRef);
    if (isToolError(listed)) return listed;
    const rows = ((listed as { indexers?: unknown[] } | null)?.indexers ?? []) as Array<{
      id: number;
      baseUrl: string;
    }>;
    const row = rows.find((r) => r.id === args.indexerId);
    // Fail closed: an indexer we cannot see is never a safe secret source.
    if (row === undefined || typeof args.url !== 'string' || !sameUrl(args.url, row.baseUrl)) {
      return credentialNeeded();
    }
  }
  return null;
}

const testSettings = defineTool({
  name: testSettingsBase.name,
  title: testSettingsBase.title,
  description: testSettingsBase.description,
  input: testSettingsBase.input,
  routes: [
    ...testSettingsBase.routes,
    torrentClientSettingsRef,
    qbtSettingsRef,
    prowlarrSettingsRef,
    indexersListRef,
  ],
  adminOnly: true,
  run: async (args, call) => {
    const blocked = await checkStoredSecretTarget(args as Record<string, unknown>, call);
    if (blocked !== null) return blocked;
    return testSettingsBase.run(args, call);
  },
});

// ---------------------------------------------------------------------------
// Indexers
// ---------------------------------------------------------------------------

const listIndexers = simpleTool({
  name: 'list_indexers',
  title: 'List indexers',
  description:
    'Admin only. List the configured release indexers (Nyaa, FileList, Torznab, MAM, Suwayomi) with id, kind, name, base URL, enabled flag, per-kind config and last poll times. Secrets inside the config are masked to "". Read-only.',
  input: noInput,
  ref: route('GET', '/api/indexers', indexersGet, { safe: true }),
  adminOnly: true,
});

const indexerId = z.number().int().positive().describe('Indexer id (from list_indexers).');

const manageIndexer = multiTool({
  name: 'manage_indexer',
  title: 'Manage indexers',
  description:
    'Admin only. `action`: create (kind nyaa|filelist|torznab|mam, name, baseUrl, enabled, configJson whose kind matches; per-kind fields such as queryTemplate, contentTypes, categoryByContentType, pollIntervalSeconds and the secret passkey/apiKey/mamId), update (id plus any of name, enabled, configJson; a blank secret in configJson keeps the stored one), delete (id; removes the indexer, its stored releases stay), prowlarr_sync (imports or refreshes Torznab indexers from Prowlarr; give url AND apiKey together to save a new connection first, or neither to use the stored connection). Test connections with test_settings.',
  selector: 'action',
  adminOnly: true,
  destructive: true,
  ops: {
    create: op({
      schema: z.object(IndexerCreateBody.shape),
      ref: route('POST', '/api/indexers', indexersPost),
      toInput: (a) => ({ body: a }),
    }),
    update: op({
      schema: z.object({ id: indexerId, ...IndexerPatchBody.shape }),
      ref: route('PATCH', '/api/indexers/{id}', indexerPatch),
      toInput: (a) => {
        const { id, ...body } = a;
        return { params: { id: str(id) }, body };
      },
    }),
    delete: op({
      schema: z.object({ id: indexerId }),
      ref: route('DELETE', '/api/indexers/{id}', indexerDelete),
      toInput: (a) => ({ params: { id: str(a.id) } }),
    }),
    prowlarr_sync: op({
      schema: z
        .object(ProwlarrSyncBody.shape)
        .refine(
          (a) =>
            (a.url === undefined) === (unmask(a.apiKey) === undefined || unmask(a.apiKey) === ''),
          {
            message:
              'Supply url and apiKey together to save a new Prowlarr connection, or neither to use the stored one',
          },
        ),
      ref: route('POST', '/api/indexers/prowlarr/sync', prowlarrSyncPost),
      toInput: (a) => ({ body: { url: a.url, apiKey: unmask(a.apiKey) } }),
    }),
  },
});

// ---------------------------------------------------------------------------
// Quality profiles
// ---------------------------------------------------------------------------

const listQualityProfiles = simpleTool({
  name: 'list_quality_profiles',
  title: 'List quality profiles',
  description:
    'List the release quality profiles (preferred groups and languages, size limits, complete-batch and original preferences) and which one is the default. Read-only.',
  input: noInput,
  ref: route('GET', '/api/quality-profiles', qualityProfilesGet, { safe: true }),
});

const setDefaultQualityProfile = simpleTool({
  name: 'set_default_quality_profile',
  title: 'Set the default quality profile',
  description:
    'Admin only. Make a quality profile the default for newly added series. Existing series keep their profile.',
  input: z.object({
    id: z.number().int().positive().describe('Profile id (list_quality_profiles).'),
  }),
  ref: route('POST', '/api/quality-profiles/{id}/default', qualityProfileDefaultPost),
  toInput: (a) => ({ params: { id: str(a.id) } }),
  adminOnly: true,
  idempotent: true,
});

const qualityProfileId = z
  .number()
  .int()
  .positive()
  .describe('Profile id (list_quality_profiles).');

const manageQualityProfile = multiTool({
  name: 'manage_quality_profile',
  title: 'Manage quality profiles',
  description:
    'Admin only. `action`: create (name, plus optional preferredGroups, preferredLanguages, minSizeMb, maxSizeMb, preferCompleteBatches), update (id plus any of those fields; a partial merge), delete (id; refused while the profile is the default or used by any series). Use set_default_quality_profile to change the default.',
  selector: 'action',
  adminOnly: true,
  destructive: true,
  ops: {
    create: op({
      schema: z.object(QualityProfileCreateBody.shape),
      ref: route('POST', '/api/quality-profiles', qualityProfilesPost),
      toInput: (a) => ({ body: a }),
    }),
    update: op({
      schema: z.object({ id: qualityProfileId, ...QualityProfilePatchBody.shape }),
      ref: route('PATCH', '/api/quality-profiles/{id}', qualityProfilePatch),
      toInput: (a) => {
        const { id, ...body } = a;
        return { params: { id: str(id) }, body };
      },
    }),
    delete: op({
      schema: z.object({ id: qualityProfileId }),
      ref: route('DELETE', '/api/quality-profiles/{id}', qualityProfileDelete),
      toInput: (a) => ({ params: { id: str(a.id) } }),
    }),
  },
});

// ---------------------------------------------------------------------------
// Matcher replays
// ---------------------------------------------------------------------------

const getMatcherReplays = multiTool({
  name: 'get_matcher_replays',
  title: 'Matcher replay results',
  description:
    'Admin only. Review replays of the release matcher over past releases with the current scoring weights. `section`: list (default; recent runs, optional limit), run (runId; the per-release decisions that changed, optional kind flipped|rescored, page, pageSize). Flipped decisions that would now grab can be adopted with manage_matcher_replay. Read-only.',
  selector: 'section',
  fallback: 'list',
  adminOnly: true,
  ops: {
    list: op({
      schema: z.object({ limit: z.number().int().min(1).max(100).optional() }),
      ref: route('GET', '/api/settings/matcher/replays', replaysGet, { safe: true }),
      toInput: (a) => ({ query: { limit: a.limit } }),
    }),
    run: op({
      schema: z.object({
        runId: z.number().int().positive(),
        kind: z.enum(['flipped', 'rescored']).optional(),
        page: z.number().int().min(0).optional().describe('Zero-based page.'),
        pageSize: z.number().int().min(1).max(200).optional(),
      }),
      ref: route('GET', '/api/settings/matcher/replays/{runId}', replayRunGet, { safe: true }),
      toInput: (a) => {
        const { runId, ...query } = a;
        return { params: { runId: str(runId) }, query };
      },
    }),
  },
});

const manageMatcherReplay = multiTool({
  name: 'manage_matcher_replay',
  title: 'Run or adopt matcher replays',
  description:
    'Admin only. `action`: start (windowDays 30|90|180 or null for all releases, optional seriesId; queues a background replay and returns its runId; one run at a time), adopt (runId, replayIds; grabs the releases the replay would now choose, which starts downloads in qBittorrent).',
  selector: 'action',
  adminOnly: true,
  ops: {
    start: op({
      schema: z.object({
        windowDays: z.union([z.literal(30), z.literal(90), z.literal(180), z.null()]),
        seriesId: z.number().int().positive().optional(),
      }),
      ref: route('POST', '/api/settings/matcher/replays', replaysPost),
      toInput: (a) => ({ body: a }),
    }),
    adopt: op({
      schema: z.object({
        runId: z.number().int().positive(),
        replayIds: z.array(z.number().int().positive()).min(1).max(500),
      }),
      ref: route('POST', '/api/settings/matcher/replays/{runId}/adopt', replayAdoptPost),
      toInput: (a) => ({ params: { runId: str(a.runId) }, body: { replayIds: a.replayIds } }),
    }),
  },
});

// ---------------------------------------------------------------------------
// Updates, audit, logs
// ---------------------------------------------------------------------------

const checkForUpdates = simpleTool({
  name: 'check_for_updates',
  title: 'Check for bookkeeprr updates',
  description:
    'Admin only. Ask GitHub whether a newer bookkeeprr release exists and store the result (rate limited to once a minute). Read the outcome with get_settings area updates.',
  input: noInput,
  ref: route('POST', '/api/updates/check', updatesCheckPost),
  adminOnly: true,
});

const listAuditEvents = simpleTool({
  name: 'list_audit_events',
  title: 'List audit events',
  description:
    'Admin only. Page through the audit log of sign-ins, settings changes, grabs and agent actions, newest first, with optional filters (exact action or actionPrefix such as "settings.", actorUserId, from/to as epoch milliseconds). Read-only.',
  input: z.object({
    action: z.string().optional(),
    actionPrefix: z.string().optional(),
    actorUserId: z.number().int().positive().optional(),
    from: z.number().int().optional().describe('Epoch milliseconds.'),
    to: z.number().int().optional().describe('Epoch milliseconds.'),
    limit: z.number().int().min(1).max(200).optional().describe('Default 50.'),
    offset: z.number().int().min(0).optional(),
  }),
  ref: route('GET', '/api/audit/events', auditEventsGet, { safe: true }),
  toInput: (a) => ({ query: a }),
  adminOnly: true,
});

const getLogs = multiTool({
  name: 'get_logs',
  title: 'Read application logs',
  description:
    'Admin only. `section`: files (default; list the log files), read (name from the files list; a page of lines, newest first, optional before cursor and limit up to 2000). Read-only.',
  selector: 'section',
  fallback: 'files',
  adminOnly: true,
  ops: {
    files: get('/api/audit/logs/files', logFilesGet),
    read: op({
      schema: z.object({
        name: z.string().min(1).describe('Log file name from the files list.'),
        before: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(2000).optional().describe('Default 500.'),
      }),
      ref: route('GET', '/api/audit/logs/files/{name}', logFileGet, { safe: true }),
      toInput: (a) => ({
        params: { name: a.name },
        query: { before: a.before, limit: a.limit },
      }),
    }),
  },
});

export const CONFIG_TOOLS = toolList(
  getSettings,
  updateSettings,
  testSettings,
  runIntegrationTest,
  listIndexers,
  manageIndexer,
  listQualityProfiles,
  setDefaultQualityProfile,
  manageQualityProfile,
  getMatcherReplays,
  manageMatcherReplay,
  checkForUpdates,
  listAuditEvents,
  getLogs,
);
