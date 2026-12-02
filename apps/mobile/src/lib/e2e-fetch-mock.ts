// Dependency-free in-app fetch interceptor for Maestro e2e runs.
//
// We can't use MSW v2 in React Native — it reaches for browser globals
// (MessageEvent, EventTarget, BroadcastChannel, …) that RN doesn't ship and
// even with polyfills the surface keeps expanding. The Jest test suite still
// uses MSW (Node has all those globals), so the data fixtures stay shared.
//
// This module monkey-patches `fetch` on first call, dispatching requests
// against the same fixtures `tests/mocks/handlers.ts` consumes. Env-flag
// overrides are honored.

import {
  fixtureSeries,
  fixtureDetail,
  fixtureReleases,
  fixtureLiveResults,
  fixtureDownloads,
  fixtureJobs,
  fixtureAuditEvents,
  fixtureUsers,
  fixtureAuthModes,
  fixtureContinueReading,
  fixtureComicsManifest,
  fixtureAudioManifest,
  fixtureMobiManifest,
  fixtureCalendarEntries,
  fixtureCalendarFeed,
  fixtureReplayRuns,
  fixtureReplayDiffs,
  fixtureUserProfile,
} from '@/../tests/mocks/fixtures';
import {
  changePasswordReply,
  checkPathsReply,
  handshakeReply,
  hostVariant,
  loginReply,
  oidcInfoReply,
  registerFirstAdminReply,
  suwayomiSettingsFixture,
  suwayomiTestFixture,
  totpReply,
  type MockReply,
} from '@/../tests/mocks/onboarding-fixtures';
import { fixtureDashboard, fixtureDashboardPrefs } from '@/../tests/mocks/dashboard-fixtures';

const BASE = 'https://srv';

function json(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

type Match = {
  method: string;
  path: RegExp;
  handle: (req: Request, m: RegExpMatchArray) => Promise<Response> | Response;
};

const routes: Match[] = [];

function on(method: string, path: RegExp, handle: Match['handle']): void {
  routes.push({ method, path, handle });
}

// --- Auth handshake (overridable) ---

on('GET', /^\/api\/mobile\/handshake$/, (req) => {
  if (process.env.EXPO_PUBLIC_MOBILE_E2E_SSL_FAIL === '1') {
    return Promise.reject(new Error('self-signed certificate detected'));
  }
  // Onboarding variants are picked by host (https://srv-sso, https://srv-new,
  // ...; see tests/mocks/onboarding-fixtures.ts) so their flows need no extra
  // build flags. Plain https://srv keeps the env-flag overrides.
  if (hostVariant(req.url) !== 'srv') {
    const r = handshakeReply(req.url);
    if (r === 'tls') return Promise.reject(new Error('self-signed certificate detected'));
    if (r.body === null) {
      return new Response('<html>not bookkeeprr</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }
    return json(r.body, { status: r.status });
  }
  const modes = process.env.EXPO_PUBLIC_MOBILE_E2E_AUTH_MODE === 'oidc' ? ['oidc'] : ['password'];
  const pushEnabled = process.env.EXPO_PUBLIC_MOBILE_E2E_PUSH_ENABLED === '1';
  return json({
    server_version: '0.1.0',
    supported_auth_modes: modes,
    brand: 'bookkeeprr',
    push_enabled: pushEnabled,
    setup_required: false,
    admin_exists: true,
  });
});

// --- Native sign-in + first-run setup (tests/mocks/onboarding-fixtures.ts) ---

async function bodyOf<T>(req: Request): Promise<T> {
  return (await req
    .clone()
    .json()
    .catch(() => ({}))) as T;
}
function mediaRootParam(url: string): string | null {
  const m = /[?&]mediaRoot=([^&#]*)/.exec(url);
  return m ? decodeURIComponent(m[1]!) : null;
}
function reply(r: MockReply): Response {
  return json(r.body, { status: r.status });
}

on('GET', /^\/api\/auth\/oidc\/info$/, (req) => reply(oidcInfoReply(req.url)));
on('POST', /^\/api\/mobile\/auth\/login$/, async (req) =>
  reply(loginReply(req.url, await bodyOf(req))),
);
on('POST', /^\/api\/mobile\/auth\/login\/totp$/, async (req) =>
  reply(totpReply(await bodyOf(req))),
);
on('POST', /^\/api\/mobile\/auth\/change-password$/, async (req) =>
  reply(changePasswordReply(await bodyOf(req))),
);
on('POST', /^\/api\/mobile\/auth\/register-first-admin$/, (req) =>
  reply(registerFirstAdminReply(req.url)),
);
on('GET', /^\/api\/first-run\/check-paths/, (req) =>
  // Regex, not URL.searchParams: RN's URL polyfill is incomplete.
  reply(checkPathsReply(mediaRootParam(req.url))),
);
on('POST', /^\/api\/first-run\/media-root$/, () => json({ status: 'writable' }));
on('POST', /^\/api\/first-run\/complete$/, () => json({ ok: true }));
on('GET', /^\/api\/settings\/suwayomi$/, () => json(suwayomiSettingsFixture));
on('POST', /^\/api\/settings\/suwayomi\/test$/, () => json(suwayomiTestFixture));
on('PUT', /^\/api\/settings\/suwayomi$/, () => json({ ok: true }));

on('POST', /^\/api\/mobile\/push\/register$/, () =>
  json(
    {
      id: 'e2e-device-00000000-0000-0000-0000-000000000001',
      registered_at: new Date().toISOString(),
    },
    { status: 201 },
  ),
);

on('GET', /^\/api\/mobile\/version$/, () => {
  if (process.env.EXPO_PUBLIC_MOBILE_E2E_UPDATE_AVAILABLE === '1') {
    // A newer build is in the stores (the server's own version is not compared).
    return json({
      current: '0.1.0',
      min_supported: '0.1.0',
      app_latest: '99.0.0',
      app_store_url: 'https://apps.apple.com/ie/app/bookkeeprr/id6773873313',
      play_store_url: 'https://play.google.com/store/apps/details?id=com.bookkeeprr.app',
    });
  }
  return json({ current: '0.1.0', min_supported: '0.1.0', app_latest: null });
});

// Token refresh (P-12): a fresh pair each time, 90 days out.
let refreshSeq = 0;
on('POST', /^\/api\/mobile\/auth\/refresh$/, () => {
  refreshSeq += 1;
  return json({
    token: `tok-test-r${refreshSeq}`,
    refreshToken: `ref-test-r${refreshSeq}`,
    expiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString(),
  });
});

on('POST', /^\/api\/mobile\/exchange$/, () =>
  json({ token: 'tok-test', refresh_token: 'ref-test', expires_at: '2026-08-25T00:00:00Z' }),
);

// Sign in another device: each mint returns a fresh fake code that lives the
// real five minutes, so the screen renders its QR and countdown.
let pairCodeSeq = 0;
on('POST', /^\/api\/mobile\/pair-code$/, () => {
  pairCodeSeq += 1;
  return json({
    code: `e2e-pair-${pairCodeSeq}`,
    expires_at: new Date(Date.now() + 300_000).toISOString(),
  });
});

// Pairing code status: odd codes wait (QR on screen), even ones (after one
// Regenerate) read as signed in on an "iPad", so the done card can be checked.
on('POST', /^\/api\/mobile\/pair-code\/status$/, async (req) => {
  const body = (await req
    .clone()
    .json()
    .catch(() => ({}))) as { code?: string };
  const n = Number(/(\d+)$/.exec(body.code ?? '')?.[1] ?? '1');
  return json(
    n % 2 === 0 ? { status: 'done', device: 'iPad' } : { status: 'pending', device: null },
  );
});
on('POST', /^\/api\/mobile\/pair-code\/revoke$/, () => json({ ok: true }));

on('POST', /^\/api\/mobile\/changelog-seen$/, async (req) => {
  const body = (await req
    .clone()
    .json()
    .catch(() => ({}))) as { version?: string };
  if (!body.version) return new Response(null, { status: 400 });
  return json({ ok: true });
});

// --- Library groups (stateful) ---
//
// The groups flows (tests/e2e/library/groups-*.yaml) create, move into,
// rename, and delete groups, and the library list must REFLECT those writes —
// so unlike the rest of the mock this section keeps in-memory state. Module
// scope is enough: every Maestro flow relaunches with `clearState: true`,
// resetting the JS world per flow (same pattern as deletedProgressKeys below).
//
// Initial fixture: one root group 'Shonen' (id 1) containing Chainsaw Man
// (series 7). New groups get DETERMINISTIC ids starting at 100 so flows can
// assert `group-row-100` after a create.

type MockGroup = { id: number; name: string; parentId: number | null };

const groupsState: MockGroup[] = [{ id: 1, name: 'Shonen', parentId: null }];
let nextGroupId = 100;
// seriesId → groupId override. Fixture rows all carry groupId null; this map
// is the single source of truth for membership (initial + PATCH moves).
const seriesGroupIds = new Map<number, number | null>([[7, 1]]);
// Series removed by a recursive group delete (library rows only).
const removedSeriesIds = new Set<number>();

function groupPathOf(id: number | null): string {
  const parts: string[] = [];
  let cursor: number | null = id;
  while (cursor !== null) {
    const g = groupsState.find((x) => x.id === cursor);
    if (!g) break;
    parts.unshift(g.name);
    cursor = g.parentId;
  }
  return parts.join(' / ');
}

/** `id` plus all recursive subgroup ids. */
function descendantGroupIds(id: number): Set<number> {
  const out = new Set<number>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of groupsState) {
      if (g.parentId !== null && out.has(g.parentId) && !out.has(g.id)) {
        out.add(g.id);
        grew = true;
      }
    }
  }
  return out;
}

/** The live series list: fixtures minus deleted rows, with group state applied. */
// Series added this session (POST /api/series): the library list must hold
// them, or a refetch after the add drops Discover's "In library" marks.
const addedSeries: (typeof fixtureSeries)[number][] = [];
let nextAddedSeriesId = 999;

/** Detail for a series added this session: a bare copy of series 1's shape. */
function addedDetail(id: number) {
  const row = addedSeries.find((s) => s.id === id);
  const base = fixtureDetail(1);
  if (!row || !base) return undefined;
  return { ...base, ...row, volumesList: [], description: `Long synopsis of ${row.title}.` };
}

function liveSeries() {
  return [...fixtureSeries, ...addedSeries]
    .filter((s) => !removedSeriesIds.has(s.id))
    .map((s) => {
      const groupId = seriesGroupIds.get(s.id) ?? null;
      return { ...s, groupId, groupPath: groupPathOf(groupId) };
    });
}

function siblingNameTaken(name: string, parentId: number | null, excludeId?: number): boolean {
  return groupsState.some(
    (g) =>
      g.id !== excludeId && g.parentId === parentId && g.name.toLowerCase() === name.toLowerCase(),
  );
}

/** Full LibraryGroup wire row (path + RECURSIVE seriesCount + direct subgroupCount). */
function groupWireRow(g: MockGroup) {
  const ids = descendantGroupIds(g.id);
  return {
    id: g.id,
    name: g.name,
    parentId: g.parentId,
    path: groupPathOf(g.id),
    seriesCount: liveSeries().filter((s) => s.groupId !== null && ids.has(s.groupId)).length,
    subgroupCount: groupsState.filter((x) => x.parentId === g.id).length,
  };
}

on('GET', /^\/api\/library\/groups$/, () => json({ groups: groupsState.map(groupWireRow) }));

on('POST', /^\/api\/library\/groups$/, async (req) => {
  const body = (await req
    .clone()
    .json()
    .catch(() => ({}))) as { name?: string; parentId?: number };
  const name = (body.name ?? '').trim();
  if (name.length === 0) return json({ error: 'Name is required' }, { status: 400 });
  const parentId = body.parentId ?? null;
  if (parentId !== null && !groupsState.some((g) => g.id === parentId)) {
    return json({ error: `Parent group ${parentId} does not exist` }, { status: 422 });
  }
  if (siblingNameTaken(name, parentId)) {
    return json({ error: `A group named "${name}" already exists here` }, { status: 409 });
  }
  const group: MockGroup = { id: nextGroupId++, name, parentId };
  groupsState.push(group);
  return json(groupWireRow(group), { status: 201 });
});

on('PATCH', /^\/api\/library\/groups\/(\d+)$/, async (req, m) => {
  const group = groupsState.find((g) => g.id === Number(m[1]));
  if (!group) return json({ error: 'not found' }, { status: 404 });
  const body = (await req
    .clone()
    .json()
    .catch(() => ({}))) as { name?: string };
  const name = (body.name ?? '').trim();
  if (name.length === 0) return json({ error: 'Name is required' }, { status: 400 });
  if (siblingNameTaken(name, group.parentId, group.id)) {
    return json({ error: `A group named "${name}" already exists here` }, { status: 409 });
  }
  group.name = name;
  return json(groupWireRow(group));
});

on('DELETE', /^\/api\/library\/groups\/(\d+)$/, (_req, m) => {
  const id = Number(m[1]);
  if (!groupsState.some((g) => g.id === id)) {
    return json({ error: 'not found' }, { status: 404 });
  }
  const ids = descendantGroupIds(id);
  const memberIds = liveSeries()
    .filter((s) => s.groupId !== null && ids.has(s.groupId))
    .map((s) => s.id);
  for (const sid of memberIds) removedSeriesIds.add(sid);
  for (const gid of ids) {
    const i = groupsState.findIndex((g) => g.id === gid);
    if (i !== -1) groupsState.splice(i, 1);
  }
  return json({ deletedGroups: ids.size, deletedSeries: memberIds.length });
});

// Move a series to a group (or back to the root with groupId null). The web
// route is a general series PATCH; the mock only honors the groupId field.
on('PATCH', /^\/api\/series\/(\d+)$/, async (req, m) => {
  const body = (await req
    .clone()
    .json()
    .catch(() => ({}))) as { groupId?: number | null };
  if ('groupId' in body) {
    const groupId = body.groupId ?? null;
    if (groupId !== null && !groupsState.some((g) => g.id === groupId)) {
      return json({ error: `Group ${groupId} does not exist` }, { status: 422 });
    }
    seriesGroupIds.set(Number(m[1]), groupId);
  }
  return json({ ok: true });
});

// --- Library ---

on('GET', /^\/api\/library\/summary$/, () => {
  const rows = liveSeries();
  const monitored = rows.filter((s) => s.monitored).length;
  const missing = rows.filter((s) => s.downloaded < s.volumes).length;
  return json({ total: rows.length, monitored, missing });
});

on('GET', /^\/api\/series(?:\?(.*))?$/, (req) => {
  const url = new URL(req.url);
  const page = Number(url.searchParams.get('page') ?? 1);
  const limit = Number(url.searchParams.get('limit') ?? 20);
  const start = (page - 1) * limit;
  const rows = liveSeries();
  return json({
    rows: rows.slice(start, start + limit),
    total: rows.length,
    page,
    limit,
  });
});

// Series 12 (One Piece) is served as a chapter-based series so the
// Chapters tab of the series detail screen has something to show.
const CHAPTER_SERIES_ID = 12;

on('GET', /^\/api\/series\/(\d+)$/, (_req, m) => {
  const id = Number(m[1]);
  const detail = fixtureDetail(id) ?? addedDetail(id);
  if (!detail) return new Response('not found', { status: 404 });
  const base = {
    ...detail,
    monitoring: detail.monitored ? 'all' : 'none',
    rootPath: `/media/library/${detail.title}`,
    currentDir: `/media/library/${detail.title}`,
    qualityProfileId: 1,
    extraSearchTermsJson: '[]',
    files: { count: detail.downloaded, sizeBytes: detail.downloaded * 180_000_000, format: 'CBZ' },
    suwayomiConfigured: false,
  };
  if (id === CHAPTER_SERIES_ID) return json({ ...base, granularity: 'chapter', totalChapters: 12 });
  return json(base);
});

on('GET', /^\/api\/series\/(\d+)\/chapters$/, (_req, m) => {
  if (Number(m[1]) !== CHAPTER_SERIES_ID) return json({ chapters: [] });
  return json({
    chapters: Array.from({ length: 12 }, (_, i) => {
      const n = i + 1;
      const present = n <= 9;
      return {
        id: 700 + n,
        number: String(n),
        numberSort: n,
        title: `Chapter ${n}`,
        released: `2024-0${1 + Math.floor(i / 4)}-1${i % 4}`,
        volumeNumber: n <= 8 ? Math.ceil(n / 4) : null,
        present,
        downloading: n === 10,
        loose: n === 9,
        read: n <= 3,
        fileId: present ? 1000 + n : null,
      };
    }),
  });
});

// Stored releases (what automatic searches saw) for the Search releases sheet.
on('GET', /^\/api\/series\/(\d+)\/releases$/, (_req, m) =>
  json({
    releases: fixtureReleases.map((r, i) => ({
      id: r.releaseId,
      seriesId: Number(m[1]),
      title: r.title,
      targetKind: 'volume',
      targetLow: 23 + (i % 3),
      targetHigh: 23 + (i % 3),
      sizeBytes: r.sizeBytes,
      seeders: r.seeders,
      publishedAt: r.publishedAt,
      score: 95 - i * 6,
      // Stored releases all matched; one was given up on after stalling twice.
      rejectedAt: r.accepted ? null : '2026-05-26T00:00:00Z',
      rejectionReason: r.accepted ? null : 'stalled 2 times',
      ownership: 'none',
      indexerName: r.indexer,
      indexerKind: 'torznab',
      suwayomiStale: false,
    })),
  }),
);

on('GET', /^\/api\/series\/(\d+)\/toc$/, () => json({ fileId: null, entries: [] }));

on('GET', /^\/api\/series\/(\d+)\/rename$/, (_req, m) =>
  json({
    seriesId: Number(m[1]),
    folder: {
      current: '/media/library/Vinland',
      proposed: '/media/library/Vinland Saga',
      changed: true,
    },
    files: [
      {
        libraryFileId: 1000,
        currentPath: '/media/library/Vinland/Vinland 01.cbz',
        proposedPath: '/media/library/Vinland Saga/Vinland Saga v01.cbz',
      },
    ],
  }),
);

on('POST', /^\/api\/series$/, async (req) => {
  const body = (await req
    .clone()
    .json()
    .catch(() => ({}))) as Record<string, unknown>;
  const id = nextAddedSeriesId++;
  const title = [body.titleEnglish, body.title, body.titleRomaji].find(
    (t): t is string => typeof t === 'string' && t.length > 0,
  );
  addedSeries.push({
    ...fixtureSeries[0]!,
    id,
    title: title ?? `Series ${id}`,
    contentType: (typeof body.contentType === 'string'
      ? body.contentType
      : 'manga') as (typeof fixtureSeries)[number]['contentType'],
    coverUrl: null,
    volumes: 0,
    downloaded: 0,
    readState: null,
    health: null,
    newestReleaseAt: null,
    newestLabel: null,
    lastFileAt: null,
    groupId: null,
    groupPath: '',
  });
  if (typeof body.groupId === 'number') seriesGroupIds.set(id, body.groupId);
  return json(
    {
      ...body,
      id,
      ...(body.suwayomiLink
        ? { suwayomiLink: { ok: true, pollJobId: null, needsGranularityChoice: false } }
        : {}),
    },
    { status: 201 },
  );
});

on('POST', /^\/api\/search\/interactive$/, () =>
  json({ results: fixtureLiveResults(), errors: [] }),
);

on('POST', /^\/api\/releases\/(\d+)\/grab$/, (_req, m) =>
  json(
    { downloadId: Number(m[1]) + 100, qbtHash: 'abc123def456', status: 'queued' },
    { status: 201 },
  ),
);

// Grab a live search result (not stored yet) from the Search releases sheet.
on('POST', /^\/api\/search\/interactive\/grab$/, () =>
  json({ downloadId: 501, qbtHash: 'abc123def456', status: 'queued' }, { status: 201 }),
);

on('GET', /^\/api\/quality-profiles$/, () =>
  json([
    { id: 1, name: 'Default', isDefault: true },
    { id: 2, name: 'Digital only' },
  ]),
);

// Manual magnet grab (paste-your-own-magnet on Interactive search).
on('POST', /^\/api\/series\/(\d+)\/manual-grab$/, () =>
  json({ releaseId: 999, downloadId: 999 }, { status: 201 }),
);

// --- Reader ---

// Readable keys whose progress was DELETEd in this app session. The
// continue-reading list filters these out so the rail's "remove" flow can
// observe the card disappearing after the delete + query invalidation.
// Module-level state is enough: every Maestro flow relaunches the app with
// `clearState: true`, which resets the JS world (and this Set) per flow.
const deletedProgressKeys = new Set<string>();

// The Continue-Reading list that backs the dashboard rail.
on('GET', /^\/api\/reader\/progress$/, () =>
  json({ items: fixtureContinueReading.filter((i) => !deletedProgressKeys.has(i.readableKey)) }),
);

// Manifest resolution: `volumeId` → the audiobook, `fileId=77` → the MOBI
// ebook (foliate text reader), any other `fileId` → the comic.
on('GET', /^\/api\/reader\/manifest(?:\?(.*))?$/, (req) => {
  const url = new URL(req.url);
  if (url.searchParams.get('volumeId')) return json(fixtureAudioManifest);
  if (url.searchParams.get('fileId') === '77') return json(fixtureMobiManifest);
  return json(fixtureComicsManifest);
});

// Whole-file ebook download (mobi/azw3) for the foliate WebView. The real bytes
// need a genuine .mobi on a device (Maestro, out of scope); here we return a
// tiny stub so the WebView document + chrome render. Accepts the scoped
// `?token=` exactly like the EPUB resource route.
on(
  'GET',
  /^\/api\/reader\/ebook\/\d+\/download(?:\?(.*))?$/,
  () =>
    new Response(new Uint8Array([0x00]), {
      status: 200,
      headers: { 'Content-Type': 'application/octet-stream' },
    }),
);

// Persisting reading progress (the reader PUTs on every turn/scrub).
on('PUT', /^\/api\/reader\/progress\/.+$/, () => json({ ok: true }));

// Resetting reading progress (the rail's long-press → "Remove & reset").
// Records the key so subsequent GET /api/reader/progress responses drop it.
on('DELETE', /^\/api\/reader\/progress\/([^/]+)$/, (_req, m) => {
  deletedProgressKeys.add(decodeURIComponent(m[1] ?? ''));
  return json({});
});

// Comic page bytes — a 1x1 transparent PNG so the pager has something to draw.
const TRANSPARENT_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
on(
  'GET',
  /^\/api\/reader\/comics\/\d+\/page\/\d+$/,
  () =>
    new Response(TRANSPARENT_PNG, {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    }),
);

// --- Calendar ---

// Release calendar. Mirrors the web route's [from, to) filtering so months
// without fixture entries (prev/next navigation) come back empty.
on('GET', /^\/api\/calendar(?:\?(.*))?$/, (req) => {
  const url = new URL(req.url);
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  const entries = fixtureCalendarEntries().filter((e) => e.date >= from && e.date < to);
  return json({ entries });
});
on('GET', /^\/api\/calendar\/feed$/, () => json(fixtureCalendarFeed()));
on('POST', /^\/api\/calendar\/feed$/, () => json(fixtureCalendarFeed(true)));

// --- Home dashboard ---

// Widget prefs and goals are kept per app session (Maestro relaunches with
// clearState per flow, which resets them) so Customize / Goals saves stick.
let dashboardPrefs: unknown = fixtureDashboardPrefs;
let readingGoals = { ...fixtureDashboard.goals.goals };
on('GET', /^\/api\/dashboard(?:\?(.*))?$/, (req) => {
  const range = new URL(req.url).searchParams.get('range') ?? 'week';
  return json({
    ...fixtureDashboard,
    period: range,
    goals: { ...fixtureDashboard.goals, goals: readingGoals },
  });
});
on('GET', /^\/api\/dashboard\/prefs$/, () => json(dashboardPrefs));
on('PUT', /^\/api\/dashboard\/prefs$/, async (req) => {
  dashboardPrefs = await bodyOf(req);
  return json(dashboardPrefs);
});
on('PUT', /^\/api\/reader\/goals$/, async (req) => {
  readingGoals = { ...readingGoals, ...(await bodyOf<typeof readingGoals>(req)) };
  return json(readingGoals);
});

// --- System ---

// The AUTOAUTH session is an admin — admin-gated settings rows (Matcher,
// Audit, Users, …) need this to be visible in the settings list at all.
on('GET', /^\/api\/mobile\/me$/, () =>
  json({ id: 1, username: 'admin', email: null, displayName: null, role: 'admin' }),
);

// --- Settings > You: account, devices, API keys, AI agents, notifications ---
//
// The seeded session is the admin "admin" who signs in with a password, so the
// Account page shows details, password, two-factor and delete (the only admin,
// so delete is blocked). Keys and sessions are stateful so create / revoke
// flows round-trip.

const accountState = { displayName: null as string | null };
on('GET', /^\/api\/auth\/me$/, () =>
  json({
    user: {
      id: 1,
      username: 'admin@example.com',
      email: 'admin@example.com',
      displayName: accountState.displayName,
      role: 'admin',
      mustChangePassword: false,
      avatarUrl: null,
      authSource: 'local',
      totpEnabledAt: null,
      soleAdmin: true,
    },
  }),
);
on('PATCH', /^\/api\/auth\/me\/profile$/, async (req) => {
  const body = await bodyOf<{ displayName?: string }>(req);
  accountState.displayName = body.displayName ? body.displayName : null;
  return json({
    user: {
      id: 1,
      username: 'admin@example.com',
      displayName: accountState.displayName,
      email: 'admin@example.com',
      role: 'admin',
    },
  });
});
on('POST', /^\/api\/auth\/change-password$/, () => json({ ok: true }));

let browserSessions = [
  {
    id: 'aaaaaaaaaaaa',
    createdAt: '2026-11-20T10:00:00.000Z',
    lastSeenAt: '2026-11-23T09:00:00.000Z',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
    ipAddress: '10.0.0.47',
    current: false,
  },
  {
    id: 'bbbbbbbbbbbb',
    createdAt: '2026-11-02T10:00:00.000Z',
    lastSeenAt: '2026-11-02T10:00:00.000Z',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    ipAddress: null,
    current: false,
  },
];
on('GET', /^\/api\/auth\/sessions$/, () => json({ sessions: browserSessions }));
on('DELETE', /^\/api\/auth\/sessions\/([^/]+)$/, (_req, m) => {
  browserSessions = browserSessions.filter((x) => x.id !== m[1]);
  return json({ ok: true });
});

let personalKeys: {
  id: number;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}[] = [
  {
    id: 1,
    name: 'Home Assistant',
    keyPrefix: 'bkr_7Hq2',
    createdAt: '2026-11-01T10:00:00.000Z',
    lastUsedAt: '2026-11-23T08:00:00.000Z',
  },
];
let nextKeyId = 2;
on('GET', /^\/api\/auth\/me\/api-keys$/, () => json({ keys: personalKeys }));
on('POST', /^\/api\/auth\/me\/api-keys$/, async (req) => {
  const body = await bodyOf<{ name?: string }>(req);
  const id = nextKeyId++;
  const key = {
    id,
    name: body.name ?? 'Key',
    keyPrefix: 'bkr_e2e0',
    createdAt: '2026-11-23T10:00:00.000Z',
    lastUsedAt: null,
  };
  personalKeys = [...personalKeys, key];
  return json({ ...key, plaintext: 'bkr_e2e0_not_a_real_key' }, { status: 201 });
});
on('DELETE', /^\/api\/auth\/me\/api-keys\/(\d+)$/, (_req, m) => {
  personalKeys = personalKeys.filter((x) => String(x.id) !== m[1]);
  return json({ ok: true });
});

let agentGrants = [
  {
    id: 1,
    name: 'Claude',
    isManual: false,
    access: 'full',
    createdAt: '2026-11-10T10:00:00.000Z',
    expiresAt: '2027-02-10T10:00:00.000Z',
    lastUsedAt: '2026-11-23T08:00:00.000Z',
  },
];
on('GET', /^\/api\/auth\/me\/agents$/, () => json({ agents: agentGrants }));
on('DELETE', /^\/api\/auth\/me\/agents\/(\d+)$/, (_req, m) => {
  agentGrants = agentGrants.filter((x) => String(x.id) !== m[1]);
  return json({ ok: true });
});
on('GET', /^\/api\/mcp\/setup-info$/, () => json({ mcpUrl: 'https://srv/mcp', clients: [] }));

let notificationPrefs = {
  userId: 1,
  eventGrabSuccess: true,
  eventImportSuccess: true,
  eventFailure: true,
  eventUpdateAvailable: false,
  channel: 'email',
};
on('GET', /^\/api\/auth\/me\/notifications$/, () => json({ prefs: notificationPrefs }));
on('PATCH', /^\/api\/auth\/me\/notifications$/, async (req) => {
  notificationPrefs = { ...notificationPrefs, ...(await bodyOf<object>(req)) };
  return json({ prefs: notificationPrefs });
});

// Matcher settings overview (weights + adult filter) so the admin view renders.
on('GET', /^\/api\/settings\/matcher$/, () =>
  json({
    weights: {
      groupTopWeight: 100,
      groupStepDown: 10,
      batchBonus: 50,
      seederMultiplier: 5,
      trustedBonus: 25,
      remakePenalty: -30,
      minSeeders: 1,
    },
    adultFilter: { enabled: false, blockedCategories: [] },
    autoReplay: false,
  }),
);

// Matcher replay history — list + run detail, sharing the Jest fixtures.
on('GET', /^\/api\/settings\/matcher\/replays(?:\?(.*))?$/, () =>
  json({ runs: fixtureReplayRuns }),
);

on('GET', /^\/api\/settings\/matcher\/replays\/(\d+)(?:\?(.*))?$/, (_req, m) => {
  const run = fixtureReplayRuns.find((r) => r.id === Number(m[1]));
  if (!run) return new Response('not found', { status: 404 });
  const rows = fixtureReplayDiffs.filter((d) => d.replayRunId === run.id);
  return json({ run, rows, total: rows.length });
});

// Matcher actions: run a replay, replay after saving, adopt flipped decisions.
on('POST', /^\/api\/settings\/matcher\/replays$/, () => json({ runId: 13 }));
on('PATCH', /^\/api\/settings\/matcher\/auto-replay$/, async (req) =>
  json({ enabled: (await bodyOf<{ enabled: boolean }>(req)).enabled }),
);
on('PATCH', /^\/api\/settings\/matcher\/(?:weights|adult-filter)$/, async (req) =>
  json({ config: await bodyOf<object>(req) }),
);
on('POST', /^\/api\/settings\/matcher\/replays\/(\d+)\/adopt$/, async (req) =>
  json({ adopted: (await bodyOf<{ replayIds: number[] }>(req)).replayIds.length, failed: [] }),
);
on('GET', /^\/api\/settings\/auto-grab$/, () => json({ dryRun: false, stallTimeoutMinutes: 30 }));
on('PATCH', /^\/api\/settings\/auto-grab$/, async (req) =>
  json({ config: await bodyOf<object>(req) }),
);

// Library and downloads settings (Storage, Naming, Library sync, Housekeeping,
// Import from disk, Download clients). Per-session copies so a save shows on
// the next read.
let mockStorage = {
  contentTypePaths: {
    manga: { libraryRoot: '', qbtCategory: '' },
    comic: { libraryRoot: '', qbtCategory: '' },
    light_novel: { libraryRoot: '', qbtCategory: '' },
    ebook: { libraryRoot: '', qbtCategory: '' },
    audiobook: { libraryRoot: '', qbtCategory: '' },
  },
  torrentCleanup: { mode: 'never', deleteFiles: false },
  imageCache: { enabled: true, dir: '' },
};
on('GET', /^\/api\/settings\/storage$/, () => json(mockStorage));
on('PUT', /^\/api\/settings\/storage$/, async (req) => {
  mockStorage = await bodyOf<typeof mockStorage>(req);
  return json({ ok: true });
});

const MOCK_NAMING = {
  series_folder: '{group_path}/{series_title}',
  volume: '{series_title} - v{volume:00} [{group}].{ext}',
  chapter: '{series_title} - c{chapter:000} [{group}].{ext}',
  batch: '{series_title} - c{chapter_range} [{group}].{ext}',
  volume_subfolder: '',
};
on('GET', /^\/api\/settings\/naming(?:\?contentType=([a-z_]+))?$/, (_req, m) =>
  json({ contentType: m[1] ?? 'manga', templates: MOCK_NAMING }),
);
on('PUT', /^\/api\/settings\/naming(?:\?.*)?$/, () => json({ ok: true }));

on('GET', /^\/api\/settings\/housekeeping$/, () =>
  json({
    jobs: { terminalDays: 30, errorDays: 90 },
    backups: { daily: 14, monthlyDay1: 12 },
    visibility: { auditRetentionDays: 30, logRetentionDays: 7 },
    releases: { keepPerSeries: 30, olderThanDays: 90 },
  }),
);
on('PATCH', /^\/api\/settings\/housekeeping\/(?:jobs|backups|visibility|releases)$/, async (req) =>
  json({ config: await bodyOf<object>(req) }),
);

on('GET', /^\/api\/settings\/library-sync\/audiobookshelf$/, () =>
  json({
    baseUrl: 'http://audiobookshelf.local:13378',
    apiToken: '••••••••',
    libraryId: 'lib1',
    contentTypes: ['audiobook'],
    enabled: true,
    configured: true,
  }),
);
on('GET', /^\/api\/settings\/library-sync\/audiobookshelf\/libraries$/, () =>
  json({
    libraries: [
      { id: 'lib1', name: 'Audiobooks', mediaType: 'book' },
      { id: 'lib2', name: 'Podcasts', mediaType: 'podcast' },
    ],
  }),
);
on('GET', /^\/api\/settings\/library-sync\/calibre$/, () =>
  json({
    baseUrl: null,
    username: null,
    password: null,
    libraryId: '',
    contentTypes: ['ebook'],
    enabled: false,
    configured: false,
  }),
);
on('PATCH', /^\/api\/settings\/library-sync\/(?:audiobookshelf|calibre)$/, () =>
  json({ ok: true }),
);
on('POST', /^\/api\/settings\/library-sync\/(?:audiobookshelf|calibre)\/test$/, () =>
  json({ ok: true }, { status: 202 }),
);

// Import from disk: a scan finds three untracked items; Import adopts the checked ones.
const mockImportItem = (
  n: number,
  title: string,
  contentType: string,
  extra: Record<string, unknown> = {},
) => ({
  path: `/media/comics/backlog/${title}`,
  detectedTitle: title,
  contentType,
  files: Array.from({ length: n }, (_, i) => `/media/comics/backlog/${title}/v${i + 1}.cbz`),
  sizeBytes: n * 40 * 1024 * 1024,
  best: null,
  alternatives: [],
  existingSeries: null,
  ...extra,
});
const mockImportCand = (title: string, source: string, id: string) => ({
  sourceId: id,
  title,
  author: null,
  year: 2018,
  isbn: null,
  coverUrl: null,
  source,
});
let mockImportItems = [
  mockImportItem(17, 'Chainsaw Man', 'manga', {
    best: mockImportCand('Chainsaw Man', 'anilist', '105778'),
  }),
  mockImportItem(54, 'Monstress (2015)', 'comic', {
    best: null,
    alternatives: [mockImportCand('Monstress', 'comicvine', '70000')],
  }),
  mockImportItem(6, 'misc scans 2', 'manga'),
];
on('POST', /^\/api\/library\/import\/scan$/, () => json({ items: mockImportItems }));
on('POST', /^\/api\/library\/import$/, async (req) => {
  const body = (await req.json().catch(() => null)) as {
    rows?: { item: { path: string } }[];
  } | null;
  const rows = (body?.rows ?? []).map((r) => r.item.path);
  mockImportItems = mockImportItems.filter((i) => !rows.includes(i.path));
  return json({ imported: rows.length, seriesIds: rows.map((_, i) => i + 1), skipped: [] });
});

// Download clients: the torrent client (qBittorrent or rTorrent) and its path mappings.
let mockTorrentClient = {
  kind: 'qbittorrent',
  qbittorrent: {
    host: 'qbittorrent',
    port: 8080,
    username: 'admin',
    password: '****',
    useHttps: false,
  },
  rtorrent: { url: '', username: '', password: '' },
  downloadDir: '',
  pathMappings: [{ remote: '/data/torrents', local: '/media/downloads' }],
  leftoverCount: 0,
};
on('GET', /^\/api\/settings\/torrent-client$/, () => json(mockTorrentClient));
on('PUT', /^\/api\/settings\/torrent-client$/, async (req) => {
  const body = await bodyOf<typeof mockTorrentClient>(req);
  mockTorrentClient = { ...body, leftoverCount: 0 };
  return json({ ok: true, cleared: 0, clearErrors: [] });
});
on('POST', /^\/api\/torrent-client\/test$/, async (req) =>
  json({
    ok: true,
    version:
      (await bodyOf<{ kind: string }>(req)).kind === 'rtorrent'
        ? 'rTorrent 0.9.8'
        : 'qBittorrent v5.0.2',
  }),
);
on('POST', /^\/api\/torrent-client\/test-path$/, async (req) =>
  json({
    mapped: (await bodyOf<{ path: string }>(req)).path.replace(
      '/data/torrents',
      '/media/downloads',
    ),
    exists: true,
  }),
);

// Activity: a per-session copy so pause / remove / clear show up on the next poll.
let mockDownloads = fixtureDownloads.map((d) => ({ ...d }));
const byRef = (ref: string) => decodeURIComponent(ref);
on('GET', /^\/api\/downloads$/, () =>
  json({
    downloads: mockDownloads,
    clients: { torrent: { client: 'qbittorrent', state: 'ok', error: null } },
  }),
);
on('POST', /^\/api\/downloads\/([^/]+)\/(pause|resume)$/, (_req, m) => {
  const ref = byRef(m[1]!);
  const row = mockDownloads.find((d) => d.qbtHash === ref);
  if (row && 'client' in row && row.client === 'suwayomi') {
    return json(
      { error: 'Suwayomi downloads cannot be paused or resumed', code: 'not-supported' },
      { status: 409 },
    );
  }
  mockDownloads = mockDownloads.map((d) =>
    d.qbtHash === ref ? { ...d, paused: m[2] === 'pause' } : d,
  );
  return json({ ok: true });
});
on('POST', /^\/api\/downloads\/pause-all$/, () => {
  mockDownloads = mockDownloads.map((d) =>
    'client' in d && d.client === 'suwayomi'
      ? d
      : { ...d, paused: d.status === 'downloading' ? true : d.paused },
  );
  return json({ ok: true });
});
on('DELETE', /^\/api\/downloads\/history$/, () => {
  const before = mockDownloads.length;
  mockDownloads = mockDownloads.filter(
    (d) => !['completed', 'imported', 'failed'].includes(d.status),
  );
  return json({ ok: true, deleted: before - mockDownloads.length });
});
on('DELETE', /^\/api\/downloads\/([^/?]+)(?:\?.*)?$/, (_req, m) => {
  const ref = byRef(m[1]!);
  mockDownloads = mockDownloads.filter((d) => d.qbtHash !== ref);
  return json({ ok: true });
});
on('POST', /^\/api\/downloads\/([^/]+)\/retry$/, (_req, m) => {
  const ref = byRef(m[1]!);
  mockDownloads = mockDownloads.map((d) =>
    d.qbtHash === ref ? { ...d, status: 'superseded' } : d,
  );
  return json({ queued: true, rejected: true });
});
on('POST', /^\/api\/downloads\/retry-failed$/, () => {
  const n = mockDownloads.filter((d) => d.status === 'failed').length;
  mockDownloads = mockDownloads.map((d) =>
    d.status === 'failed' ? { ...d, status: 'superseded' } : d,
  );
  return json({ retried: n, searches: n });
});
on('GET', /^\/api\/jobs$/, () => json({ jobs: fixtureJobs }));
on('POST', /^\/api\/jobs\/run$/, () => json({ ok: true, kind: 'import', ran: 1 }));
// Activity tab badge counts: one active and one recent failure, so the badge
// renders (failures take priority) in device flows.
on('GET', /^\/api\/downloads\/counts$/, () => json({ active: 1, failed: 1, failedRecent: 1 }));

// The mobile audit screen hits /api/mobile/audit/events (useAuditEvents); the
// optional `mobile/` segment keeps the legacy web-shaped path matching too.
on('GET', /^\/api\/(?:mobile\/)?audit\/events(?:\?(.*))?$/, (req) => {
  const url = new URL(req.url);
  const filter = url.searchParams.get('filter') ?? 'all';
  const rows =
    filter === 'all'
      ? fixtureAuditEvents
      : filter === 'writes'
        ? fixtureAuditEvents.filter((e) => e.verb !== 'login')
        : filter === 'logins'
          ? fixtureAuditEvents.filter((e) => e.verb === 'login')
          : fixtureAuditEvents.filter(
              (e) => e.diff.includes('rate-limited') || e.verb === 'delete',
            );
  // Like the server: every filter runs before paging, so `total` counts matches.
  return json({ rows, total: rows.length });
});

// The real route (and the UsersResponse schema) wrap the list as `{ users }`.
on('GET', /^\/api\/users$/, () => json({ users: fixtureUsers }));

// Server and access pages (Updates, Sign-in, API access): quiet, valid defaults.
on('GET', /^\/api\/updates$/, () =>
  json({
    buildInfo: {
      version: '1.2.4',
      commit: 'a1b2c3d4e5f6',
      builtAt: '2026-11-12T00:00:00Z',
      channel: 'stable',
      runtime: 'Node 24 · Next 16 · React 19',
      uptime: 9 * 86400,
    },
    state: {
      latestVersion: null,
      latestReleaseUrl: null,
      latestReleaseBody: null,
      latestPublishedAt: null,
      fetchedAt: '2026-11-23T10:00:00Z',
      fetchError: null,
    },
    config: {
      frequency: 'daily',
      behavior: 'notify',
      notifyOnIntegrations: false,
      showChangelogOnFirstLaunch: true,
    },
    deploymentMode: 'docker',
    updateAvailable: false,
    lastSeenVersion: null,
  }),
);
on('GET', /^\/api\/settings\/public-url$/, () => json({ url: null, effective: 'https://srv' }));
on('GET', /^\/api\/auth\/oidc\/config$/, () =>
  json({
    config: {
      enabled: false,
      issuer: '',
      clientId: '',
      clientSecret: '',
      scopes: ['openid', 'profile', 'email'],
      buttonLabel: 'Sign in with SSO',
      usernameClaim: 'preferred_username',
      emailClaim: 'email',
      groupsClaim: 'groups',
      allowedGroups: [],
      adminGroups: [],
      autoCreateUsers: true,
      localLoginDisabled: false,
    },
  }),
);
on('GET', /^\/api\/auth\/forward-auth\/config$/, () =>
  json({
    config: {
      enabled: false,
      trustedProxies: [],
      userHeader: 'Remote-User',
      emailHeader: 'Remote-Email',
      groupsHeader: 'Remote-Groups',
      autoCreateUsers: false,
      allowedGroups: [],
      adminGroups: [],
    },
  }),
);
on('GET', /^\/api\/settings\/api-key$/, () =>
  json({
    enabled: true,
    key: 'bkk_7f3a9c21d84e4b6f9a01c5e2d7b38f40',
    createdAt: '2026-08-01T00:00:00Z',
  }),
);

// Member profile dossier (lifetime stats + shelves + activity).
on('GET', /^\/api\/profile\/(\d+)$/, (_req, m) => {
  const profile = fixtureUserProfile(Number(m[1]));
  if (!profile) return new Response('not found', { status: 404 });
  return json(profile);
});

// Log files list + tail pages (Logs screen auto-selects the newest file and
// immediately fetches its tail). Bodies mirror tests/mocks/handlers.ts.
on('GET', /^\/api\/audit\/logs\/files$/, () =>
  json({
    files: [
      { name: 'bookkeeprr.log', sizeBytes: 4096, mtime: 1717900000000 },
      { name: 'worker.log', sizeBytes: 2048, mtime: 1717800000000 },
    ],
  }),
);

on('GET', /^\/api\/audit\/logs\/files\/([^/?]+)(?:\?(.*))?$/, () =>
  json({
    lines: ['2026-06-09T00:00:00Z INFO server started', '2026-06-09T00:00:01Z INFO ready'],
    totalBytes: 4096,
    hasMore: false,
    nextBefore: 0,
  }),
);

// Cloud connection overview (disconnected default, mirrors handlers.ts).
on('GET', /^\/api\/settings\/cloud$/, () =>
  json({
    config: {
      enabled: false,
      cloudBaseUrl: 'https://cloud.bookkeeprr.app',
      tenantId: null,
      installUuid: '00000000-0000-0000-0000-000000000000',
      acceptedEulaVersion: null,
      acceptedPrivacyVersion: null,
      acceptedAt: null,
      lastRegisterError: null,
    },
  }),
);

on('GET', /^\/api\/settings\/notifications$/, () =>
  json({
    discordWebhookUrl: '••••••••',
    discordWebhookConfigured: true,
    discordUsername: 'bookkeeprr',
    discordAvatarUrl: null,
    appriseUrl: '••••••••',
    appriseConfigured: true,
    eventGrabSuccess: true,
    eventImportSuccess: true,
    eventFailure: true,
    eventUpdateAvailable: true,
  }),
);

on('GET', /^\/api\/auth\/config$/, () => json({ modes: fixtureAuthModes }));

// --- Sources settings ---
// Single-secret metadata providers (ComicVine / Google Books / MAL / NYT):
// each GET returns its `{ apiKey }` / `{ clientId }` object directly, masked
// to '****' when set and '' when unset. Bodies mirror tests/mocks/handlers.ts.

on('GET', /^\/api\/settings\/comicvine$/, () => json({ apiKey: '****' }));
on('GET', /^\/api\/settings\/googlebooks$/, () => json({ apiKey: '' }));
on('GET', /^\/api\/settings\/mal$/, () => json({ clientId: '****' }));
on('GET', /^\/api\/settings\/nyt$/, () => json({ apiKey: '****' }));

on('GET', /^\/api\/settings\/search-providers$/, () =>
  json({
    anilist: true,
    mal: true,
    mangadex: true,
    comicvine: true,
    openlibrary: true,
    audnex: true,
    novelupdates: true,
  }),
);

on('GET', /^\/api\/settings\/flaresolverr$/, () => json({ url: '' }));
on('GET', /^\/api\/settings\/discover$/, () => json({ trendingSource: 'anilist' }));

on('GET', /^\/api\/indexers$/, () =>
  json({
    indexers: [
      {
        id: 1,
        kind: 'nyaa',
        name: 'Nyaa',
        baseUrl: 'https://nyaa.si',
        enabled: true,
        configJson: JSON.stringify({
          kind: 'nyaa',
          queryTemplate: '{title} {extra}',
          contentTypes: ['manga', 'comic'],
          categoryByContentType: { manga: '3_1', comic: '3_1' },
          pollIntervalSeconds: 900,
        }),
        lastRssAt: new Date(Date.now() - 4 * 60_000).toISOString(),
        lastSearchAt: null,
      },
      {
        id: 2,
        kind: 'torznab',
        name: 'AnimeTosho',
        baseUrl: 'http://prowlarr:9696/3/api',
        enabled: true,
        secretStored: true,
        configJson: JSON.stringify({
          kind: 'torznab',
          queryTemplate: '{title}',
          contentTypes: ['manga'],
          categoryByContentType: { manga: '7030' },
          apiKey: '',
          prowlarrIndexerId: 3,
          pollIntervalSeconds: 900,
        }),
        lastRssAt: null,
        lastSearchAt: null,
      },
    ],
  }),
);
on('GET', /^\/api\/settings\/prowlarr$/, () => json({ url: '', apiKey: '' }));

// --- Discover ---
//
// The Discover flows (tests/e2e/discover/*) walk every design state from these
// fixtures: manga has a healthy shelf (one title already in the library), a
// shelf whose provider failed (empty items + `providerErrors`) and a third
// shelf; ComicVine is not configured (the "needs ComicVine" card); MyAnimeList
// needs a key and MangaDex is turned off (sources sheet + provider filter).

on('GET', /^\/api\/discover\/sources$/, () =>
  json({
    sources: [
      {
        id: 'anilist',
        label: 'AniList',
        configured: true,
        enabled: true,
        contentTypes: ['manga', 'light_novel'],
      },
      {
        id: 'mal',
        label: 'MyAnimeList',
        configured: false,
        enabled: true,
        contentTypes: ['manga'],
      },
      {
        id: 'mangadex',
        label: 'MangaDex',
        configured: true,
        enabled: false,
        contentTypes: ['manga'],
      },
      {
        id: 'comicvine',
        label: 'ComicVine',
        configured: false,
        enabled: true,
        contentTypes: ['comic'],
      },
      {
        id: 'openlibrary',
        label: 'OpenLibrary',
        configured: true,
        enabled: true,
        contentTypes: ['ebook'],
      },
      {
        id: 'audnex',
        label: 'Audnex',
        configured: true,
        enabled: true,
        contentTypes: ['audiobook'],
      },
      {
        id: 'novelupdates',
        label: 'NovelUpdates',
        configured: true,
        enabled: true,
        contentTypes: ['light_novel'],
      },
    ],
    // The e2e user is an admin on a server with Suwayomi (tests/e2e/discover/discover-suwayomi.yaml).
    suwayomi: { sources: E2E_SW_SOURCES },
  }),
);

// ---- Suwayomi in Discover: two installed sources (one preferred), a Popular
// and Latest shelf, paged search on one source, the manga detail, and match
// candidates (the first is new, the second is already in the library).
const E2E_SW_SOURCES = [
  {
    id: '2499283573021220255',
    displayName: 'MangaDex',
    lang: 'en',
    isNsfw: false,
    supportsLatest: true,
    preferredRank: 0,
  },
  {
    id: '77',
    displayName: 'Comick',
    lang: 'en',
    isNsfw: true,
    supportsLatest: false,
    preferredRank: null,
  },
];
function swItem(sourceId: string, mangaId: number, title: string) {
  const src = E2E_SW_SOURCES.find((s) => s.id === sourceId) ?? E2E_SW_SOURCES[0]!;
  return {
    contentType: 'manga',
    sourceId: `suwayomi:${src.id}:${mangaId}`,
    title,
    author: 'Kanehito Yamada',
    description: 'An elf mage outlives her party.',
    coverUrl: `/api/v1/manga/${mangaId}/thumbnail`,
    source: 'suwayomi',
    detail: `${src.displayName} · ${src.lang.toUpperCase()}`,
    inLib: false,
    inLibSeriesId: null,
    suwayomi: {
      sourceId: src.id,
      sourceName: src.displayName,
      lang: src.lang,
      mangaId,
      url: `/title/${mangaId}`,
      realUrl: null,
      genres: ['Adventure', 'Fantasy'],
      status: 'ONGOING',
    },
  };
}
function swRows(sourceId: string) {
  const src = E2E_SW_SOURCES.find((s) => s.id === sourceId) ?? E2E_SW_SOURCES[0]!;
  const meta = `${src.displayName} · ${src.lang.toUpperCase()}`;
  const popular = [
    swItem(src.id, 9001, 'Frieren'),
    swItem(src.id, 9002, 'Dungeon Meshi'),
    swItem(src.id, 9003, 'Blue Period'),
  ];
  return [
    { id: 'suwayomi-popular', label: 'Popular', meta, items: popular },
    ...(src.supportsLatest
      ? [{ id: 'suwayomi-latest', label: 'Latest', meta, items: popular.slice().reverse() }]
      : []),
  ];
}
on('GET', /^\/api\/suwayomi\/manga\/(\d+)$/, (_req, m) =>
  json({
    mangaId: Number(m[1]),
    title: 'Frieren',
    url: `/title/${m[1]}`,
    realUrl: null,
    thumbnailUrl: `/api/v1/manga/${m[1]}/thumbnail`,
    author: 'Kanehito Yamada',
    artist: 'Tsukasa Abe',
    description: 'An elf mage outlives her party and sets out to understand people.',
    genres: ['Adventure', 'Fantasy'],
    status: 'ONGOING',
    sourceId: E2E_SW_SOURCES[0]!.id,
    sourceName: 'MangaDex',
    chapterCount: 120,
  }),
);
on('GET', /^\/api\/suwayomi\/match$/, () =>
  json({
    candidates: [
      {
        result: {
          contentType: 'manga',
          sourceId: '154587',
          title: 'Frieren: Beyond Journey’s End',
          year: 2020,
          author: 'Kanehito Yamada',
          coverUrl: null,
          source: 'anilist',
          detail: '2020 · RELEASING',
          inLib: false,
          sources: { anilist: 154587 },
          status: 'releasing',
        },
        library: null,
      },
      {
        result: {
          contentType: 'manga',
          sourceId: '101517',
          title: 'Frieren (library copy)',
          year: 2020,
          author: 'Kanehito Yamada',
          coverUrl: null,
          source: 'anilist',
          detail: '2020',
          inLib: true,
          sources: { anilist: 101517 },
          status: 'releasing',
        },
        library: { seriesId: 1, title: 'Frieren (library copy)', kind: 'id' },
      },
    ],
    linkedSeries: null,
  }),
);
on('PUT', /^\/api\/series\/(\d+)\/suwayomi\/link$/, () =>
  json({ needsGranularityChoice: false, pollJobId: null }),
);

type DiscoverFixture = {
  contentType: string;
  sourceId: string;
  title: string;
  year: number;
  author: string;
  detail: string;
  source: string;
  inLib?: boolean;
  inLibSeriesId?: number;
};

function discoverItem(f: DiscoverFixture) {
  return {
    isbn: null,
    coverUrl: null,
    inLib: false,
    inLibSeriesId: null,
    ...f,
  };
}

const DISCOVER_MANGA = [
  {
    sourceId: '105778',
    title: 'Chainsaw Man',
    year: 2018,
    author: 'Tatsuki Fujimoto',
    detail: '19 vols',
    inLib: true,
    inLibSeriesId: 7,
  },
  {
    sourceId: '101517',
    title: 'Jujutsu Kaisen',
    year: 2018,
    author: 'Gege Akutami',
    detail: '30 vols',
  },
  {
    sourceId: '108556',
    title: 'Spy x Family',
    year: 2019,
    author: 'Tatsuya Endo',
    detail: '15 vols',
  },
  {
    sourceId: '98536',
    title: 'Witch Hat Atelier',
    year: 2016,
    author: 'Kamome Shirahama',
    detail: '13 vols',
  },
  { sourceId: '30021', title: 'Death Note', year: 2003, author: 'Tsugumi Ohba', detail: '12 vols' },
].map((m) => discoverItem({ contentType: 'manga', source: 'anilist', ...m }));

const DISCOVER_NOVELS = [
  {
    sourceId: '85737',
    title: 'Re:Zero',
    year: 2014,
    author: 'Tappei Nagatsuki',
    detail: '39 vols',
  },
  {
    sourceId: 'nu:spice-and-wolf',
    title: 'Spice & Wolf',
    year: 2006,
    author: 'Isuna Hasekura',
    detail: '24 vols',
    source: 'novelupdates',
  },
].map((n) => discoverItem({ contentType: 'light_novel', source: 'anilist', ...n }));

const DISCOVER_EBOOKS = [
  {
    sourceId: 'OL27375816W',
    title: 'Babel',
    year: 2022,
    author: 'R. F. Kuang',
    detail: '545 pages',
  },
  {
    sourceId: 'OL893415W',
    title: 'Dune',
    year: 1965,
    author: 'Frank Herbert',
    detail: '617 pages',
  },
].map((e) => discoverItem({ contentType: 'ebook', source: 'openlibrary', ...e }));

const DISCOVER_AUDIO = [
  {
    sourceId: 'itunes:1',
    title: 'Project Hail Mary',
    year: 2021,
    author: 'Andy Weir',
    detail: '16h 10m',
  },
  {
    sourceId: 'itunes:2',
    title: 'The Three-Body Problem',
    year: 2014,
    author: 'Cixin Liu',
    detail: '13h 32m',
  },
].map((a) => discoverItem({ contentType: 'audiobook', source: 'itunes', ...a }));

function discoverRows(contentType: string) {
  switch (contentType) {
    case 'light_novel':
      return {
        rows: [
          {
            id: 'novel-trending',
            label: 'Trending now',
            meta: 'AniList · trending',
            items: DISCOVER_NOVELS,
          },
          {
            id: 'novel-fresh',
            label: 'New this week',
            meta: 'Recent entries',
            items: [...DISCOVER_NOVELS].reverse(),
          },
        ],
        providerErrors: [],
      };
    case 'ebook':
      return {
        rows: [
          {
            id: 'ebook-trending',
            label: 'Trending now',
            meta: 'Open Library · daily',
            items: DISCOVER_EBOOKS,
          },
        ],
        providerErrors: [
          { provider: 'googlebooks', contentType: 'ebook', message: '429 Too Many Requests' },
        ],
      };
    case 'audiobook':
      return {
        rows: [
          {
            id: 'audio-itunes-top',
            label: 'Popular audiobooks',
            meta: 'Apple Books',
            items: DISCOVER_AUDIO,
          },
        ],
        providerErrors: [],
      };
    case 'comic':
      return { rows: [], providerErrors: [] };
    default:
      return {
        rows: [
          {
            id: 'trending',
            label: 'Trending now',
            meta: 'AniList · trending',
            items: DISCOVER_MANGA,
          },
          { id: 'popular', label: 'Popular', meta: 'AniList · popular', items: [] },
          {
            id: 'fresh',
            label: 'New this week',
            meta: 'MyAnimeList · recent',
            items: [...DISCOVER_MANGA].reverse(),
          },
        ],
        providerErrors: [
          {
            provider: 'anilist',
            contentType: 'manga',
            message: '429 Too Many Requests, try again in 30s',
          },
        ],
      };
  }
}

on('GET', /^\/api\/discover\/browse$/, (req) => {
  const url = new URL(req.url);
  const out = discoverRows(url.searchParams.get('contentType') ?? 'manga');
  const provider = url.searchParams.get('provider');
  if (provider === 'suwayomi') {
    return json({ rows: swRows(url.searchParams.get('sourceId') ?? ''), providerErrors: [] });
  }
  if (provider && provider !== 'all') {
    return json({
      rows: out.rows.filter((r) => r.items.length > 0).slice(0, 1),
      providerErrors: [],
    });
  }
  return json(out);
});

on('GET', /^\/api\/discover\/category$/, (req) => {
  const url = new URL(req.url);
  const sw = url.searchParams.get('sourceId');
  const { rows } = sw
    ? { rows: swRows(sw) }
    : discoverRows(url.searchParams.get('contentType') ?? 'manga');
  const row = rows.find((r) => r.id === url.searchParams.get('row')) ?? rows[0];
  const items = row
    ? [...row.items, ...row.items.map((i) => ({ ...i, sourceId: `${i.sourceId}-2` }))]
    : [];
  return json({ items, hasMore: false });
});

on('GET', /^\/api\/discover\/detail$/, () =>
  json({
    description:
      'A sweeping story about ambition, loss and the strange families people build along the way. Fans call it one of the defining works of its genre.',
    totalVolumes: 30,
    totalChapters: 271,
    status: 'finished',
    genres: ['Action', 'Supernatural', 'School'],
  }),
);

on('GET', /^\/api\/discover\/search(?:\?(.*))?$/, (req) => {
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') ?? '').toLowerCase();
  if (url.searchParams.get('provider') === 'suwayomi') {
    const src = url.searchParams.get('sourceId');
    const page = Number(url.searchParams.get('page') ?? '1');
    const items = [1, 2, 3].map((i) =>
      swItem(src ?? E2E_SW_SOURCES[0]!.id, 9100 + page * 10 + i, `${q || 'Result'} ${page}-${i}`),
    );
    return json({
      results: items,
      tookMs: 640,
      providerErrors: [],
      ...(src ? { hasNextPage: page < 2 } : {}),
    });
  }
  const results = q.includes('classroom')
    ? Array.from({ length: 7 }, (_, i) => ({
        contentType: 'light_novel' as const,
        sourceId: `anilist:classroom-${i + 1}`,
        title: `Classroom of the Elite, Vol. ${i + 1}`,
        year: 2015 + i,
        author: 'Shōgo Kinugasa',
        isbn: null,
        coverUrl: null,
        source: 'anilist',
        detail: 'Year 1',
        inLib: false,
      }))
    : [];
  return json({ results, tookMs: 412 });
});

let installed = false;

export function installFetchMock(): void {
  if (installed) return;
  installed = true;
  const realFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input.toString(), init);
    const url = new URL(req.url);
    // The SSL-warning flow inputs `https://self-signed.example`; when SSL_FAIL=1
    // is baked, reject every handshake so the ServerUrl screen surfaces the
    // self-signed certificate branch regardless of the host.
    if (
      process.env.EXPO_PUBLIC_MOBILE_E2E_SSL_FAIL === '1' &&
      url.pathname === '/api/mobile/handshake'
    ) {
      return Promise.reject(new Error('self-signed certificate detected'));
    }
    if (!req.url.startsWith(BASE)) return realFetch(input as RequestInfo, init);

    for (const route of routes) {
      if (route.method !== req.method) continue;
      const fullPath = url.pathname + (url.search || '');
      const matchTarget = route.path.source.includes('\\?') ? fullPath : url.pathname;
      const m = matchTarget.match(route.path);
      if (m) return route.handle(req, m);
    }
    return new Response('mock unmatched: ' + req.method + ' ' + url.pathname, { status: 404 });
  };
}
