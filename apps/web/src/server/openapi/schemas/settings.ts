import { z } from 'zod';
import { ContentTypeEnum } from './series';

// ─────────────────────────────────────────────────────────────────────────────
// Settings family — request schemas are the single source of truth, used BOTH
// for runtime validation in the route handlers (app/api/settings/**, plus the
// qbt/comicvine connection tests) and for the generated OpenAPI spec. Some are
// also the persistence schemas: the DAL modules under src/server/db/settings/
// re-import them from here (qbt, flaresolverr, search-providers, library).
//
// Masked-secret idiom (per area — reality varies, see each field's describe()):
// - qBittorrent / ComicVine / Google Books / MAL / NYT / Prowlarr: GET masks
//   the secret to "****" ("" when unset); on PUT, "" (or the literal "****")
//   keeps the stored value. There is NO null-clear on these.
// - Notifications / Audiobookshelf / Calibre: GET masks to "••••••••" (null
//   when unset); on PATCH, "" keeps the stored value and null clears it.
//
// Library-sync (Audiobookshelf / Calibre) schemas live in
// ./settings-library-sync.ts.
// ─────────────────────────────────────────────────────────────────────────────

/** `{ ok: true }` — the shared settings-update success envelope. */
export const SettingsOkResponse = z.object({ ok: z.literal(true) });

/** PUT /api/settings/suwayomi 200: the shared envelope plus the queued proposal pass. */
export const SuwayomiSettingsSaveResponse = z.object({
  ok: z.literal(true),
  proposeJobId: z
    .number()
    .int()
    .nullable()
    .describe(
      'The queued link-proposal job (poll GET /api/jobs/{id}); null when this save queued none.',
    ),
});

/** Connection-test failure body (always paired with HTTP 502). */
export const ConnectionTestFailureResponse = z.object({
  ok: z.literal(false),
  error: z.string(),
});

/** True for "" (unset) or an http(s) URL with no embedded credentials. */
function isHttpUrlWithoutCredentials(v: string): boolean {
  if (v === '') return true;
  try {
    const u = new URL(v);
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') && u.username === '' && u.password === ''
    );
  } catch {
    return false;
  }
}

// ─── qBittorrent ─────────────────────────────────────────────────────────────

/** qBittorrent connection — persistence schema AND PUT /api/settings/qbt body. */
export const QbtConnectionSchema = z.object({
  host: z.string(),
  port: z.number().int().min(1).max(65535),
  username: z.string(),
  password: z
    .string()
    .describe(
      'Masked to "****" on GET ("" when unset). Send "" to keep the stored password while host, port and useHttps are unchanged (changing any of them without a new password clears it); send a real value to rotate. There is no null-clear.',
    ),
  useHttps: z.boolean(),
});

/** qBittorrent host as accepted on save/test: a bare host name or address, no userinfo. */
const QbtHostInput = z
  .string()
  .trim()
  .refine((v) => !v.includes('@'), {
    message: 'host must not contain credentials (use the username/password fields instead)',
  })
  .describe('Host name or address, e.g. "qbittorrent" or "10.0.0.5". No "user:pass@".');

/** PUT /api/settings/qbt body: the connection with a validated host. */
export const QbtConnectionPutBody = QbtConnectionSchema.extend({ host: QbtHostInput });

/** rTorrent XML-RPC connection. */
export const RtorrentConnectionSchema = z.object({
  url: z.string(),
  username: z.string(),
  password: z.string(),
});

export const TorrentClientKindSchema = z.enum(['qbittorrent', 'rtorrent']);

/** rTorrent XML-RPC URL as accepted on save/test: http(s), no embedded credentials, or "". */
const RtorrentUrlInput = z
  .string()
  .trim()
  .refine(isHttpUrlWithoutCredentials, {
    message:
      'url must be an http(s) URL without credentials (use the username/password fields instead)',
  })
  .describe('Full XML-RPC endpoint, e.g. "http://rtorrent:8000/RPC2". "" when unset.');

const AbsolutePathInput = z
  .string()
  .min(1)
  .refine((v) => v.startsWith('/'), { message: 'path mappings must use absolute paths' });

/** A path mapping as accepted on save/test: both sides absolute. */
const PathMappingInput = z.object({
  remote: AbsolutePathInput.describe('Path as the torrent client reports it.'),
  local: AbsolutePathInput.describe('The same path as bookkeeprr sees it.'),
});

/** The single active torrent client plus per-client connection blocks. */
export const TorrentClientSettingsSchema = z.object({
  kind: TorrentClientKindSchema.nullable(),
  qbittorrent: QbtConnectionSchema,
  rtorrent: RtorrentConnectionSchema,
  downloadDir: z.string(),
  pathMappings: z.array(z.object({ remote: z.string().min(1), local: z.string().min(1) })),
});

/** GET /api/settings/torrent-client 200. */
export const TorrentClientSettingsResponse = TorrentClientSettingsSchema.extend({
  leftoverCount: z
    .number()
    .int()
    .describe('Imported torrents still held by the active client (removed on a confirmed switch).'),
});

/** PUT /api/settings/torrent-client body. Blank or "****" passwords keep the stored secret only while that client's endpoint (qBittorrent host, port and useHttps; rTorrent url) is unchanged; otherwise the secret is cleared. */
export const TorrentClientPutBody = TorrentClientSettingsSchema.extend({
  qbittorrent: QbtConnectionPutBody,
  rtorrent: RtorrentConnectionSchema.extend({ url: RtorrentUrlInput }),
  pathMappings: z.array(PathMappingInput),
  confirmClearOld: z.boolean().optional(),
  deleteOldData: z.boolean().optional(),
});

/** PUT /api/settings/torrent-client 200. */
export const TorrentClientPutResponse = z.object({
  ok: z.literal(true),
  cleared: z.number().int(),
  clearErrors: z.array(z.string()),
});

/** PUT /api/settings/torrent-client 409. */
export const TorrentClientConflictResponse = z.object({
  reason: z.enum(['active', 'leftovers']),
  count: z.number().int(),
  message: z.string(),
});

/** POST /api/torrent-client/test body: submitted (unsaved) fields for one client. */
export const TorrentClientTestBody = z.discriminatedUnion('kind', [
  QbtConnectionSchema.extend({
    kind: z.literal('qbittorrent'),
    host: QbtHostInput,
    password: z
      .string()
      .optional()
      .describe(
        'Blank/"****" falls back to the stored password only when host, port and useHttps all match the stored endpoint.',
      ),
  }),
  RtorrentConnectionSchema.extend({
    kind: z.literal('rtorrent'),
    url: RtorrentUrlInput,
    password: z
      .string()
      .optional()
      .describe(
        'Blank/"****" falls back to the stored password only when the url matches the stored endpoint.',
      ),
  }),
]);

/** POST /api/torrent-client/test 200. */
export const TorrentClientTestResponse = z.object({ ok: z.literal(true), version: z.string() });

/** POST /api/torrent-client/test-path body. */
export const TorrentClientTestPathBody = z.object({
  path: z.string().min(1),
  pathMappings: z
    .array(PathMappingInput)
    .optional()
    .describe('Defaults to the stored path mappings.'),
});

/** POST /api/torrent-client/test-path 200. */
export const TorrentClientTestPathResponse = z.object({
  mapped: z.string(),
  exists: z.boolean(),
});

/** GET /api/settings/qbt 200. */
export const QbtSettingsResponse = z.object({
  host: z.string(),
  port: z.number().int(),
  username: z.string(),
  password: z.string().describe('"****" when a password is stored, "" otherwise.'),
  useHttps: z.boolean(),
});

/** POST /api/qbt/test-connection body — password optional: blank falls back to
 *  the stored password only when host, port and useHttps all match the stored
 *  endpoint (the GET route masks it, so a Test without re-typing still works). */
export const QbtTestConnectionBody = QbtConnectionSchema.extend({
  host: QbtHostInput,
  password: z
    .string()
    .optional()
    .describe(
      'Blank/absent falls back to the stored password only when host, port and useHttps match the stored endpoint (400 otherwise).',
    ),
});

// ─── Suwayomi ────────────────────────────────────────────────────────────────

/** Suwayomi-Server auth mode. `simple_login` (cookie page) is not supported. */
export const SuwayomiAuthModeEnum = z.enum(['none', 'basic', 'ui_login']);

/** An http(s) URL with no embedded credentials, or "" (unset). */
const SuwayomiBaseUrl = z
  .string()
  .trim()
  .refine(isHttpUrlWithoutCredentials, {
    message: 'baseUrl must be an http(s) URL without credentials (use username/password instead)',
  })
  .describe('Suwayomi-Server root URL, e.g. "http://suwayomi:4567". "" when unset.');

/** One preferred source, in priority order. */
export const SuwayomiPreferredSource = z.object({
  id: z.string().min(1).describe('Suwayomi source id (a long integer as a string).'),
  name: z.string().describe('Display name, kept for the UI when the server is offline.'),
});

/** Suwayomi connection + behaviour: persistence schema AND PUT
 *  /api/settings/suwayomi body (full replace). */
export const SuwayomiSettingsSchema = z.object({
  enabled: z.boolean(),
  baseUrl: SuwayomiBaseUrl,
  authMode: SuwayomiAuthModeEnum,
  username: z.string(),
  password: z
    .string()
    .describe(
      'Masked to "****" on GET ("" when unset). Send "" (or "****") to keep the stored password; send a real value to rotate. There is no null-clear.',
    ),
  preferredSources: z
    .array(SuwayomiPreferredSource)
    .describe('Sources searched (in this order) when proposing series links.'),
  maxEnqueuePerSeriesPerCycle: z.number().int().min(1).max(100),
  maxConcurrentDownloads: z.number().int().min(1).max(50),
});

/** GET /api/settings/suwayomi 200. */
export const SuwayomiSettingsResponse = SuwayomiSettingsSchema.extend({
  baseUrl: z.string(),
  password: z.string().describe('"****" when a password is stored, "" otherwise.'),
});

/** POST /api/settings/suwayomi/test body. Every field is optional: an omitted
 *  field falls back to the stored value, so a Test works on unsaved form values
 *  or on the saved settings (empty body). */
export const SuwayomiTestBody = z.object({
  baseUrl: SuwayomiBaseUrl.optional(),
  authMode: SuwayomiAuthModeEnum.optional(),
  username: z.string().optional(),
  password: z
    .string()
    .optional()
    .describe(
      'Blank/absent (or "****") falls back to the stored password, but only when the tested URL has the same origin as the stored one.',
    ),
});

/** POST /api/settings/suwayomi/test 200. */
export const SuwayomiTestResponse = z.object({
  ok: z.literal(true),
  version: z.string().describe('Suwayomi-Server version, e.g. "v2.4.2366".'),
  sourceCount: z
    .number()
    .int()
    .describe('Installed sources that can download (the built-in Local source is not counted).'),
  downloadAsCbz: z.boolean().describe('Suwayomi\'s own "download as CBZ" server setting.'),
  warning: z
    .literal('enable-download-as-cbz')
    .optional()
    .describe('Present when bookkeeprr needs "download as CBZ" turned on in Suwayomi.'),
});

/** One installed Suwayomi source. */
export const SuwayomiSource = z.object({
  id: z.string(),
  displayName: z.string(),
  lang: z.string(),
  isNsfw: z.boolean(),
  supportsLatest: z
    .boolean()
    .describe('True when the source offers a Latest listing as well as Popular.'),
});

/** GET /api/settings/suwayomi/sources 200. */
export const SuwayomiSourcesResponse = z.object({
  sources: z
    .array(SuwayomiSource)
    .describe('Installed sources. The built-in Local source is never listed (it cannot download).'),
});

// ─── Naming templates ────────────────────────────────────────────────────────

/** GET|PUT /api/settings/naming query. */
export const NamingQuery = z.object({
  contentType: ContentTypeEnum.optional().describe('Defaults to "manga" (back-compat).'),
});

/** PUT /api/settings/naming body. Only the keys valid for the content type are
 *  applied (e.g. `chapter` only for manga/comic; `volume_subfolder` where the
 *  type uses volume subfolders — "" flattens). */
export const NamingPutBody = z.object({
  templates: z.object({
    series_folder: z.string().optional(),
    volume: z.string().optional(),
    chapter: z.string().optional(),
    batch: z.string().optional(),
    volume_subfolder: z.string().optional(),
  }),
});

/** GET /api/settings/naming 200 — only the keys valid for the content type
 *  are present. */
export const NamingGetResponse = z.object({
  contentType: ContentTypeEnum,
  templates: z.object({
    series_folder: z.string().optional(),
    volume: z.string().optional(),
    chapter: z.string().optional(),
    batch: z.string().optional(),
    volume_subfolder: z.string().optional(),
  }),
});

// ─── ComicVine ───────────────────────────────────────────────────────────────

/** PUT /api/settings/comicvine body. */
export const ComicVinePutBody = z.object({
  apiKey: z
    .string()
    .describe(
      'Masked to "****" on GET ("" when unset). Send "" to keep the stored key; send a real value to rotate. There is no null-clear.',
    ),
});

/** GET /api/settings/comicvine 200. */
export const ComicVineSettingsResponse = z.object({
  apiKey: z.string().describe('"****" when a key is stored, "" otherwise.'),
});

/** POST /api/comicvine/test-connection body — blank/absent key falls back to
 *  the stored key. */
export const ComicVineTestConnectionBody = z.object({
  apiKey: z.string().optional().describe('Blank/absent falls back to the stored key.'),
});

// ─── Prowlarr connection ─────────────────────────────────────────────────────

/** PUT /api/settings/prowlarr body. */
export const ProwlarrSettingsPutBody = z.object({
  url: z.string(),
  apiKey: z
    .string()
    .describe(
      'Masked to "****" on GET ("" when unset). Send "" or "****" to keep the stored key; send a real value to rotate. There is no null-clear.',
    ),
});

/** GET /api/settings/prowlarr 200. */
export const ProwlarrSettingsResponse = z.object({
  url: z.string(),
  apiKey: z.string().describe('"****" when a key is stored, "" otherwise.'),
});

// ─── Google Books ────────────────────────────────────────────────────────────

/** PUT /api/settings/googlebooks body. */
export const GoogleBooksPutBody = z.object({
  apiKey: z
    .string()
    .describe(
      'Masked to "****" on GET ("" when unset). Send "" to keep the stored key; send a real value to rotate. There is no null-clear.',
    ),
});

/** GET /api/settings/googlebooks 200. */
export const GoogleBooksSettingsResponse = z.object({
  apiKey: z.string().describe('"****" when a key is stored, "" otherwise.'),
});

// ─── MyAnimeList ─────────────────────────────────────────────────────────────

/** PUT /api/settings/mal body. */
export const MalPutBody = z.object({
  clientId: z
    .string()
    .describe(
      'Masked to "****" on GET ("" when unset). Send "" or "****" to keep the stored Client ID; send a real value to rotate. There is no null-clear.',
    ),
});

/** GET /api/settings/mal 200. */
export const MalSettingsResponse = z.object({
  clientId: z.string().describe('"****" when a Client ID is stored, "" otherwise.'),
});

/** POST /api/settings/mal/test body — omit `clientId` to test the stored one. */
export const MalTestBody = z.object({
  clientId: z.string().min(1).optional().describe('Omit to test the stored Client ID.'),
});

// ─── NYT Books API ───────────────────────────────────────────────────────────

/** PUT /api/settings/nyt body. */
export const NytPutBody = z.object({
  apiKey: z
    .string()
    .describe(
      'Masked to "****" on GET ("" when unset). Send "" or "****" to keep the stored key; send a real value to rotate. There is no null-clear.',
    ),
});

/** GET /api/settings/nyt 200. */
export const NytSettingsResponse = z.object({
  apiKey: z.string().describe('"****" when a key is stored, "" otherwise.'),
});

/** POST /api/settings/nyt/test body — omit `apiKey` to test the stored one. */
export const NytTestBody = z.object({
  apiKey: z.string().min(1).optional().describe('Omit to test the stored API key.'),
});

// ─── FlareSolverr ────────────────────────────────────────────────────────────

/** FlareSolverr endpoint — persistence schema AND PUT /api/settings/flaresolverr
 *  body. Not a secret: the URL round-trips unmasked. "" disables. */
export const FlaresolverrSchema = z.object({
  url: z.string(),
});

/** POST /api/settings/flaresolverr/test body — omit `url` to test the stored one. */
export const FlaresolverrTestBody = z.object({
  url: z.string().min(1).optional().describe('Omit to test the stored URL.'),
});

// ─── Discover ────────────────────────────────────────────────────────────────

/** PUT /api/settings/discover body. */
export const DiscoverPutBody = z.object({
  trendingSource: z.enum(['anilist', 'mal']),
});

/** GET /api/settings/discover 200. */
export const DiscoverSettingsResponse = z.object({
  trendingSource: z.enum(['anilist', 'mal']),
});

// ─── Search providers ────────────────────────────────────────────────────────

/** Discovery search-provider toggles — persistence schema AND (strict) the
 *  PUT /api/settings/search-providers body. The PUT requires the full shape. */
export const SearchProvidersSchema = z.object({
  anilist: z.boolean(),
  mal: z.boolean(),
  mangadex: z.boolean(),
  comicvine: z.boolean(),
  openlibrary: z.boolean(),
  audnex: z.boolean(),
  novelupdates: z.boolean(),
});

// ─── Storage ─────────────────────────────────────────────────────────────────

const ContentTypePathEntry = z
  .object({
    libraryRoot: z.string(),
    qbtCategory: z.string().describe('Torrent client category (qBittorrent) or label (rTorrent)'),
  })
  .strict();

// Built from ContentTypeEnum so a new content type cannot drift out of sync.
const contentTypePathsShape = Object.fromEntries(
  ContentTypeEnum.options.map((t) => [t, ContentTypePathEntry]),
) as Record<z.infer<typeof ContentTypeEnum>, typeof ContentTypePathEntry>;

/** Per-content-type library root + qBittorrent category overrides ("" → fallback). */
export const ContentTypePathsSchema = z.object(contentTypePathsShape).strict();

/** Opt-in torrent removal policy. */
export const TorrentCleanupSchema = z
  .object({
    mode: z.enum(['never', 'after_import', 'after_ratio', 'after_seed_time']),
    ratio: z.number().positive().optional(),
    seedMinutes: z.number().int().positive().optional(),
    deleteFiles: z.boolean(),
  })
  .strict();

/** Opt-in server-side cover cache. */
export const ImageCacheSchema = z
  .object({
    enabled: z.boolean(),
    dir: z.string().describe('"" uses the default `<config dir>/cache/images`.'),
  })
  .strict();

/** PUT /api/settings/storage body. */
export const StoragePutBody = z.object({
  contentTypePaths: ContentTypePathsSchema,
  torrentCleanup: TorrentCleanupSchema,
  // Optional so older clients that don't send it keep working.
  imageCache: ImageCacheSchema.optional(),
});

/** GET /api/settings/storage 200. */
export const StorageSettingsResponse = z.object({
  contentTypePaths: ContentTypePathsSchema,
  torrentCleanup: TorrentCleanupSchema,
  imageCache: ImageCacheSchema,
});

// ─── Notifications ───────────────────────────────────────────────────────────

/** PATCH /api/settings/notifications body. Webhook fields: "" keeps the stored
 *  value, null clears it, a real value replaces it. */
export const NotificationsPatchBody = z.object({
  discordWebhookUrl: z
    .string()
    .nullable()
    .describe('Masked to "••••••••" on GET. "" keeps the stored URL; null clears it.'),
  discordUsername: z.string(),
  discordAvatarUrl: z.string().nullable().describe('"" keeps the stored URL; null clears it.'),
  appriseUrl: z
    .string()
    .nullable()
    .describe('Masked to "••••••••" on GET. "" keeps the stored URL; null clears it.'),
  eventGrabSuccess: z.boolean(),
  eventImportSuccess: z.boolean(),
  eventFailure: z.boolean(),
  eventUpdateAvailable: z.boolean().optional(),
});

/** Per-target delivery outcome. */
const NotificationTargetStatus = z.object({
  lastSuccessAt: z.string().nullable(),
  lastErrorAt: z.string().nullable(),
  lastError: z.string().nullable(),
});

/** GET /api/settings/notifications 200. */
export const NotificationsGetResponse = z.object({
  discordWebhookUrl: z
    .string()
    .nullable()
    .describe('"••••••••" when configured, null otherwise (never the real URL).'),
  discordWebhookConfigured: z.boolean(),
  discordUsername: z.string(),
  discordAvatarUrl: z.string().nullable(),
  appriseUrl: z
    .string()
    .nullable()
    .describe('"••••••••" when configured, null otherwise (never the real URL).'),
  appriseConfigured: z.boolean(),
  eventGrabSuccess: z.boolean(),
  eventImportSuccess: z.boolean(),
  eventFailure: z.boolean(),
  eventUpdateAvailable: z.boolean(),
  deliveryStatus: z
    .object({
      discord: NotificationTargetStatus,
      apprise: NotificationTargetStatus,
    })
    .describe(
      'Last delivery outcome per target (ISO timestamps). A send is retried 3 times; ' +
        '`lastError` is the final error of the latest failed delivery.',
    ),
});

/** Per-transport result inside the notifications-test response. */
const TransportResult = z.union([
  z.enum(['ok', 'not-configured']),
  z.object({ error: z.string() }),
]);

/** POST /api/settings/notifications/test 200 — always 200; failures are
 *  reported per transport. */
export const NotificationsTestResponse = z.object({
  discord: TransportResult,
  apprise: TransportResult,
});

// ─── API key ─────────────────────────────────────────────────────────────────

/** PATCH /api/settings/api-key body. */
export const ApiKeyPatchBody = z.object({
  action: z.enum(['generate', 'disable']),
});

/** GET /api/settings/api-key 200 — note the key is returned in PLAINTEXT (the
 *  admin UI shows it for copy/paste); it is NOT masked like other secrets. */
export const ApiKeyGetResponse = z.object({
  enabled: z.boolean(),
  key: z.string().describe('The actual key (plaintext) when enabled, "" when disabled.'),
  createdAt: z.string().nullable(),
});

/** PATCH /api/settings/api-key 200 — `generate` returns the new plaintext key;
 *  `disable` returns `{ enabled: false, key: "", createdAt: null }`. */
export const ApiKeyPatchResponse = z.object({
  enabled: z.boolean(),
  key: z.string(),
  createdAt: z.string().nullable(),
});

/** POST /api/settings/api-key/test 200 - the X-Api-Key header matches the stored key. */
export const ApiKeyTestResponse = z.object({
  ok: z.literal(true),
});

// ─── Auto-grab ───────────────────────────────────────────────────────────────

/** PATCH /api/settings/auto-grab body. */
export const AutoGrabPatchBody = z
  .object({
    dryRun: z.boolean().optional(),
    /** Torrent stall timeout in minutes (5-1440, default 30). */
    stallTimeoutMinutes: z.number().int().min(5).max(1440).optional(),
  })
  .strict();

/** The auto-grab config blob (GET 200 returns it bare). */
export const AutoGrabConfigResponse = z.object({
  dryRun: z.boolean(),
  stallTimeoutMinutes: z.number().int(),
});

/** PATCH /api/settings/auto-grab 200. */
export const AutoGrabPatchResponse = z.object({
  config: AutoGrabConfigResponse,
});

// ─── Housekeeping ────────────────────────────────────────────────────────────

const JobRetention = z.object({
  terminalDays: z.number().int(),
  errorDays: z.number().int(),
});

const BackupRetention = z.object({
  daily: z.number().int(),
  monthlyDay1: z.number().int(),
});

const VisibilityRetention = z.object({
  auditRetentionDays: z.number().int(),
  logRetentionDays: z.number().int(),
});

const ReleaseRetention = z.object({
  keepPerSeries: z.number().int(),
  olderThanDays: z.number().int(),
});

/** GET /api/settings/housekeeping 200. */
export const HousekeepingGetResponse = z.object({
  jobs: JobRetention,
  backups: BackupRetention,
  visibility: VisibilityRetention,
  releases: ReleaseRetention,
});

/** PATCH /api/settings/housekeeping/jobs body. */
export const HousekeepingJobsPatchBody = z
  .object({
    terminalDays: z.number().int().min(1).max(3650).optional(),
    errorDays: z.number().int().min(1).max(3650).optional(),
  })
  .strict();

/** PATCH /api/settings/housekeeping/backups body. */
export const HousekeepingBackupsPatchBody = z
  .object({
    daily: z.number().int().min(0).max(365).optional(),
    monthlyDay1: z.number().int().min(0).max(365).optional(),
  })
  .strict();

/** PATCH /api/settings/housekeeping/releases body. */
export const HousekeepingReleasesPatchBody = z
  .object({
    keepPerSeries: z.number().int().min(0).max(10000).optional(),
    olderThanDays: z.number().int().min(1).max(3650).optional(),
  })
  .strict();

/** PATCH /api/settings/housekeeping/visibility body. */
export const HousekeepingVisibilityPatchBody = z
  .object({
    auditRetentionDays: z.number().int().min(1).max(3650).optional(),
    logRetentionDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();

export const HousekeepingJobsPatchResponse = z.object({ config: JobRetention });
export const HousekeepingBackupsPatchResponse = z.object({ config: BackupRetention });
export const HousekeepingReleasesPatchResponse = z.object({ config: ReleaseRetention });
export const HousekeepingVisibilityPatchResponse = z.object({ config: VisibilityRetention });

// ─── Updates ─────────────────────────────────────────────────────────────────

/** PATCH /api/settings/updates body. */
export const UpdatesPatchBody = z
  .object({
    frequency: z.enum(['hourly', 'daily', 'weekly', 'off']).optional(),
    behavior: z.enum(['notify', 'auto-download', 'auto-install']).optional(),
    notifyOnIntegrations: z.boolean().optional(),
    showChangelogOnFirstLaunch: z.boolean().optional(),
  })
  .strict();

/** PATCH /api/settings/updates 200. */
export const UpdatesPatchResponse = z.object({
  config: z.object({
    frequency: z.enum(['hourly', 'daily', 'weekly', 'off']),
    behavior: z.enum(['notify', 'auto-download', 'auto-install']),
    notifyOnIntegrations: z.boolean(),
    showChangelogOnFirstLaunch: z.boolean(),
  }),
});

// ─── Matcher ─────────────────────────────────────────────────────────────────

const ScoringWeights = z.object({
  groupTopWeight: z.number().int(),
  groupStepDown: z.number().int(),
  batchBonus: z.number().int(),
  seederMultiplier: z.number().int(),
  trustedBonus: z.number().int(),
  remakePenalty: z.number().int(),
  minSeeders: z.number().int(),
});

const AdultFilter = z.object({
  enabled: z.boolean(),
  blockedCategories: z.array(z.string()),
});

/** GET /api/settings/matcher 200. */
export const MatcherGetResponse = z.object({
  weights: ScoringWeights,
  adultFilter: AdultFilter,
  autoReplay: z
    .boolean()
    .describe('"Replay after saving": a replay is enqueued when the weights or filter change.'),
});

/** PATCH /api/settings/matcher/weights body. */
export const MatcherWeightsPatchBody = z
  .object({
    groupTopWeight: z.number().int().min(0).max(1000).optional(),
    groupStepDown: z.number().int().min(0).max(100).optional(),
    batchBonus: z.number().int().min(0).max(1000).optional(),
    seederMultiplier: z.number().int().min(0).max(100).optional(),
    trustedBonus: z.number().int().min(0).max(1000).optional(),
    remakePenalty: z.number().int().min(-1000).max(0).optional(),
    minSeeders: z.number().int().min(0).max(10000).optional(),
  })
  .strict();

/** PATCH /api/settings/matcher/adult-filter body. */
export const MatcherAdultFilterPatchBody = z
  .object({
    enabled: z.boolean().optional(),
    blockedCategories: z.array(z.string().max(32)).optional(),
  })
  .strict();

/** PATCH /api/settings/matcher/auto-replay body. */
export const MatcherAutoReplayPatchBody = z.object({ enabled: z.boolean() }).strict();

/** Present only when "auto-replay on save" is enabled and a replay was
 *  (or failed to be) enqueued. */
const AutoReplayEnqueued = z.union([
  z.object({ runId: z.number().int() }),
  z.object({ error: z.string() }),
]);

/** PATCH /api/settings/matcher/weights 200. */
export const MatcherWeightsPatchResponse = z.object({
  config: ScoringWeights,
  autoReplayEnqueued: AutoReplayEnqueued.optional(),
});

/** PATCH /api/settings/matcher/adult-filter 200. */
export const MatcherAdultFilterPatchResponse = z.object({
  config: AdultFilter,
  autoReplayEnqueued: AutoReplayEnqueued.optional(),
});

/** PATCH /api/settings/matcher/auto-replay 200. */
export const MatcherAutoReplayPatchResponse = z.object({ enabled: z.boolean() });

// ─── Public URL ──────────────────────────────────────────────────────────────

/** PUT /api/settings/public-url body: an http(s) origin, or null to clear. */
export const PublicUrlPutBody = z.object({ url: z.string().url().nullable() }).strict();

/** GET/PUT /api/settings/public-url 200. */
export const PublicUrlResponse = z.object({
  url: z.string().nullable(),
  effective: z.string(),
});
