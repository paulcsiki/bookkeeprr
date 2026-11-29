import type { HttpMethod } from '@/server/mcp/route-ref';

export interface McpExclusion {
  /** Exact OpenAPI-style path, or a prefix glob ending in `/**`. */
  path: string;
  /** Only these methods are excluded; omitted means every method of matching paths. */
  methods?: HttpMethod[];
  /** Why no MCP tool covers this surface. */
  reason: string;
}

/** API surface deliberately not exposed as MCP tools. The drift test enforces this list. */
export const MCP_EXCLUDED: McpExclusion[] = [
  // File streaming and reader plumbing
  { path: '/api/img', reason: 'image proxy: binary streaming' },
  { path: '/api/suwayomi/thumbnail', reason: 'image proxy: binary streaming' },
  { path: '/api/series/{id}/suwayomi-cover', reason: 'image proxy: binary streaming' },
  {
    path: '/api/series/{id}/acquisition',
    reason:
      'high-frequency UI polling endpoint: agents get series state from the existing series tools',
  },
  { path: '/api/reader/audio/**', reason: 'file streaming / reader plumbing' },
  { path: '/api/reader/comics/**', reason: 'file streaming / reader plumbing' },
  { path: '/api/reader/ebook/**', reason: 'file streaming / reader plumbing' },
  { path: '/api/reader/epub/**', reason: 'file streaming / reader plumbing' },
  { path: '/api/reader/pdf/**', reason: 'file streaming / reader plumbing' },
  { path: '/api/reader/manifest', reason: 'file streaming / reader plumbing' },
  { path: '/api/reader/stats/heartbeat', reason: 'reader client telemetry' },
  {
    path: '/api/reader/bookmarks/**',
    reason: 'reader UI plumbing: saved places are set and jumped to from inside the reader',
  },
  {
    path: '/api/auth/me/notifications',
    reason:
      'deprecated per-user notification prefs, kept for older app builds and without effect (notifications are the admin-configured Discord / Apprise messages)',
  },
  // Client plumbing and credentials
  {
    path: '/api/mobile/**',
    reason: 'mobile app plumbing; includes pair-code, which mints credentials',
  },
  { path: '/api/oauth/**', reason: 'OAuth protocol endpoints for MCP/clients, not agent actions' },
  { path: '/api/mcp/**', reason: 'the MCP transport itself' },
  { path: '/api/readarr/**', reason: 'compatibility API for *arr clients' },
  { path: '/api/openapi.json', reason: 'API spec document, not an action' },
  { path: '/api/health', reason: 'liveness probe for the deploy health gate' },
  { path: '/api/first-run/**', reason: 'one-time human setup flow' },
  { path: '/api/updates/changelog-seen', reason: 'UI-only state' },
  {
    path: '/api/library/search',
    methods: ['GET'],
    reason:
      'search palette lookup; agents already search the same data via search_library, list_book_series and list_library_groups',
  },
  {
    path: '/api/library/destination',
    methods: ['GET'],
    reason:
      'add-sheet preview of the folder a new series will use; agents add series via add_series',
  },
  // Authentication flows that need the human
  { path: '/api/auth/login/**', reason: 'interactive sign-in flow' },
  { path: '/api/auth/logout', reason: 'session management; cookie-bound' },
  {
    path: '/api/auth/logout/all',
    reason: 'signs the user out of every device; only their own sign-in may ask',
  },
  {
    path: '/api/auth/change-password',
    reason: "credential change; only the user's own sign-in may ask",
  },
  {
    path: '/api/users/{id}/unlock-sign-in',
    reason:
      'lockout recovery while an account is under a guessing attack; a human admin decides it from Settings > Users',
  },
  {
    path: '/api/users/{id}/reset-two-factor',
    reason: 'removes a second factor; refused to delegated credentials, a human admin decides it',
  },
  {
    path: '/api/auth/devices/**',
    reason: 'paired phones are signed in and out by the human from Account > Devices',
  },
  { path: '/api/auth/register-first-admin', reason: 'one-time bootstrap; requires the human' },
  { path: '/api/auth/oidc/start', reason: 'browser redirect flow' },
  {
    path: '/api/auth/oidc/config',
    methods: ['PATCH'],
    reason:
      'decides who can sign in (SSO, SSO-only); refused to delegated credentials, read-only for agents',
  },
  {
    path: '/api/auth/forward-auth/config',
    methods: ['PATCH'],
    reason:
      'decides who can sign in via a proxy header; refused to delegated credentials, read-only for agents',
  },
  {
    path: '/api/auth/oidc/test',
    reason: 'probes an issuer with the stored client secret; refused to delegated credentials',
  },
  { path: '/api/auth/oidc/callback', reason: 'browser redirect flow' },
  {
    path: '/api/auth/me',
    methods: ['GET', 'DELETE'],
    reason: 'account deletion and the cookie-only identity probe',
  },
  { path: '/api/auth/me/avatar/**', reason: 'binary upload/stream' },
  { path: '/api/auth/me/totp/**', reason: '2FA enrolment needs the human authenticator' },
  // Credential minting / reveal (90-day rule)
  {
    path: '/api/calendar/feed',
    reason: 'iCal feed token reveal / rotation; the routes refuse agents (credential in a URL)',
  },
  {
    path: '/api/calendar/feed.ics',
    reason:
      'iCalendar body for calendar apps, authenticated by a feed token; the calendar tool covers the data',
  },
  {
    path: '/api/auth/me/api-keys',
    methods: ['POST'],
    reason: 'personal API key minting (90-day rule)',
  },
  {
    path: '/api/auth/me/agents/manual-token',
    reason: 'agent token minting; an agent could re-issue itself',
  },
  {
    path: '/api/settings/api-key',
    methods: ['GET', 'PATCH'],
    reason: 'system API key reveal/minting (90-day rule)',
  },
  {
    path: '/api/settings/api-key/test',
    reason: 'system API key validity oracle; would allow key guessing',
  },
  // Human decisions
  {
    path: '/api/settings/cloud/connect',
    methods: ['POST'],
    reason: 'accepts the cloud EULA and registers the server; a human decision',
  },
  {
    path: '/api/settings/cloud/disconnect',
    methods: ['POST'],
    reason: 'removes registered devices; a human decision',
  },
  // Duplicates
  {
    path: '/api/series/search',
    methods: ['POST'],
    reason: 'duplicate of GET /api/series/search (manga branch)',
  },
];

/**
 * Non-GET routes that tools may mark `safe: true` (read-only agents may call
 * them). Widening read-only access means adding an entry here, a reviewed change.
 */
export const SAFE_NON_GET_ROUTES: Array<{ method: HttpMethod; path: string; reason: string }> = [
  {
    method: 'POST',
    path: '/api/book-series/match-candidates',
    reason: 'read-only candidate matching via POST body',
  },
  {
    method: 'POST',
    path: '/api/library/import/scan',
    reason: 'scans a folder and reports; changes nothing',
  },
  {
    method: 'POST',
    path: '/api/integrations/novelupdates/resolve',
    reason: 'resolves a URL to a series; changes nothing',
  },
  {
    method: 'POST',
    path: '/api/qbt/test-connection',
    reason:
      'safe only because test_settings never sends a stored secret to a host other than the saved one',
  },
  {
    method: 'POST',
    path: '/api/torrent-client/test',
    reason:
      'safe only because test_settings never sends a stored secret to an endpoint other than the saved one',
  },
  {
    method: 'POST',
    path: '/api/torrent-client/test-path',
    reason: 'maps a path and checks it exists; changes nothing',
  },
  {
    method: 'POST',
    path: '/api/comicvine/test-connection',
    reason: 'connection probe; changes nothing',
  },
  {
    method: 'POST',
    path: '/api/settings/flaresolverr/test',
    reason: 'connection probe; changes nothing',
  },
  {
    method: 'POST',
    path: '/api/settings/mal/test',
    reason:
      "test_settings sends no override, so the route's set-and-restore path is never taken via MCP",
  },
  {
    method: 'POST',
    path: '/api/settings/nyt/test',
    reason:
      "test_settings sends no override, so the route's set-and-restore path is never taken via MCP",
  },
  {
    method: 'POST',
    path: '/api/settings/suwayomi/test',
    reason: 'connection probe; changes nothing',
  },
  {
    method: 'POST',
    path: '/api/indexers/prowlarr/test',
    reason:
      'safe only because test_settings never sends a stored secret to a host other than the saved one',
  },
  {
    method: 'POST',
    path: '/api/indexers/torznab/caps',
    reason:
      'safe only because test_settings never sends a stored secret to a host other than the saved one',
  },
  {
    method: 'POST',
    path: '/api/auth/forward-auth/validate',
    reason: 'validates forward-auth settings; changes nothing',
  },
];
