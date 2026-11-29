/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Settings pages members may open but not change: reads are allowed for every
// signed-in user, writes are requireAdmin. Members get the page read-only
// (disabled controls and a note) instead of saves that always fail.
// Metadata sources and Notifications are admin-only pages instead: members are
// sent to their settings home and never see them.

const actor = vi.hoisted(() => ({ current: null as { userId: number; role: string } | null }));
vi.mock('@/server/auth/get-actor', () => ({ getActor: async () => actor.current }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings',
}));
const apiFetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: (url: string, init?: RequestInit) => apiFetch(url, init),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

vi.mock('@/server/db/settings/naming', async () => {
  const { NAMING_DEFAULTS_BY_TYPE } = await import('@/server/naming/defaults');
  return { getAllNamingTemplates: async () => ({ ...NAMING_DEFAULTS_BY_TYPE.manga }) };
});
vi.mock('@/server/content-type/paths', () => ({ getLibraryDir: async () => '/media/manga' }));
vi.mock('@/server/db/settings/torrent-client', () => ({
  torrentClientSetting: {
    get: async () => ({
      kind: 'qbittorrent',
      qbittorrent: {
        host: 'qbt.local',
        port: 8080,
        username: 'admin',
        password: 'pw',
        useHttps: false,
      },
      rtorrent: { url: '', username: '', password: '' },
      downloadDir: '',
      pathMappings: [],
    }),
  },
}));
vi.mock('@/server/db/settings/suwayomi', () => ({
  suwayomiSetting: {
    get: async () => ({
      enabled: false,
      baseUrl: '',
      username: '',
      password: '',
      preferredSources: [],
    }),
  },
}));
vi.mock('@/server/db/settings/search-providers', () => ({
  searchProvidersSetting: {
    get: async () => ({
      anilist: true,
      mal: true,
      mangadex: true,
      comicvine: true,
      openlibrary: true,
      audnex: true,
      novelupdates: true,
    }),
  },
}));
vi.mock('@/server/db/settings/comicvine', () => ({
  comicVineApiKeySetting: { get: async () => '' },
}));
vi.mock('@/server/db/settings/googlebooks', () => ({
  googleBooksApiKeySetting: { get: async () => '' },
}));
vi.mock('@/server/db/settings/mal', () => ({
  malClientIdSetting: { get: async () => '' },
  isMalConfigured: () => false,
}));
vi.mock('@/server/db/settings/nyt', () => ({ nytApiKeySetting: { get: async () => '' } }));
vi.mock('@/server/db/settings/flaresolverr', () => ({
  flaresolverrSetting: { get: async () => ({ url: '' }) },
}));
vi.mock('@/server/db/settings/discover', () => ({
  discoverTrendingSourceSetting: { get: async () => 'anilist' },
}));

import NamingSettingsPage from '@/app/(app)/settings/naming/page';
import LibrarySyncSettingsPage from '@/app/(app)/settings/library-sync/page';
import DownloadClientsPage from '@/app/(app)/settings/download-clients/page';
import MetadataSourcesPage from '@/app/(app)/settings/metadata/page';
import NotificationsSettingsPage from '@/app/(app)/settings/notifications/page';
import MovedComicVinePage from '@/app/(app)/settings/comicvine/page';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** Disabled directly or by a disabled fieldset around it. */
function isDisabled(el: HTMLElement): boolean {
  return el.matches(':disabled');
}

const NOTE = 'Only admins can change this.';

function show(ui: React.ReactNode): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string) => {
    if (url === '/api/settings/notifications') {
      return json({
        discordWebhookUrl: '••••••••',
        discordWebhookConfigured: true,
        discordUsername: 'bookkeeprr',
        discordAvatarUrl: null,
        appriseUrl: null,
        appriseConfigured: false,
        eventGrabSuccess: true,
        eventImportSuccess: true,
        eventFailure: true,
      });
    }
    if (url === '/api/settings/library-sync/audiobookshelf') {
      return json({
        baseUrl: null,
        apiToken: null,
        libraryId: null,
        contentTypes: [],
        enabled: false,
        configured: false,
      });
    }
    if (url === '/api/settings/library-sync/calibre') {
      return json({
        baseUrl: null,
        username: null,
        password: null,
        libraryId: '',
        contentTypes: [],
        enabled: false,
        configured: false,
      });
    }
    return json({ ok: true });
  });
});

type Case = {
  name: string;
  page: () => Promise<React.JSX.Element> | React.JSX.Element;
  /** A control members must not be able to use. */
  control: () => Promise<HTMLElement>;
};

const CASES: Case[] = [
  {
    name: 'Naming',
    page: () => NamingSettingsPage({ searchParams: Promise.resolve({}) }),
    control: async () => screen.getByLabelText('Series folder'),
  },
  {
    name: 'Library sync',
    page: () => LibrarySyncSettingsPage(),
    control: () => screen.findByRole('switch', { name: 'Enable Audiobookshelf' }),
  },
  {
    name: 'Download clients',
    page: () => DownloadClientsPage(),
    control: async () => screen.getByLabelText('Host'),
  },
];

const ADMIN_ONLY_CASES: Case[] = [
  {
    name: 'Metadata sources',
    page: () => MetadataSourcesPage(),
    control: async () => screen.getByRole('radio', { name: /AniList trending/ }),
  },
  {
    name: 'Notifications',
    page: () => NotificationsSettingsPage(),
    control: () => screen.findByLabelText('Username'),
  },
];

describe.each(CASES)('$name settings page', ({ page, control }) => {
  it('is read-only for members: controls disabled and a note says why', async () => {
    actor.current = { userId: 2, role: 'user' };
    show(await page());
    const el = await control();
    expect(isDisabled(el)).toBe(true);
    expect(el.closest('fieldset')?.disabled).toBe(true);
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('stays editable for admins', async () => {
    actor.current = { userId: 1, role: 'admin' };
    show(await page());
    const el = await control();
    expect(isDisabled(el)).toBe(false);
    expect(el.closest('fieldset[disabled]')).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});

describe('Naming for members', () => {
  it('still lets members switch content types to read each template set', async () => {
    actor.current = { userId: 2, role: 'user' };
    show(await NamingSettingsPage({ searchParams: Promise.resolve({}) }));
    expect(isDisabled(screen.getByRole('radio', { name: /Comic/ }))).toBe(false);
    expect(isDisabled(screen.getByRole('button', { name: /Reset to defaults/ }))).toBe(true);
  });
});

describe('Download clients connection check', () => {
  const probes = (): string[] =>
    apiFetch.mock.calls.map(([url]) => url).filter((u) => u === '/api/torrent-client/test');

  it('does not probe the torrent client for members (the test is admin-only)', async () => {
    actor.current = { userId: 2, role: 'user' };
    show(await DownloadClientsPage());
    expect(await screen.findByText('Not checked')).toBeTruthy();
    expect(probes()).toEqual([]);
  });

  it('checks the saved connection for admins', async () => {
    actor.current = { userId: 1, role: 'admin' };
    show(await DownloadClientsPage());
    await waitFor(() => expect(probes()).toHaveLength(1));
  });
});

describe.each(ADMIN_ONLY_CASES)('$name settings page (admin-only)', ({ page, control }) => {
  it('sends members to their settings home, never back to /settings', async () => {
    actor.current = { userId: 2, role: 'user' };
    await expect(Promise.resolve().then(page)).rejects.toThrow(
      `REDIRECT:${NON_ADMIN_SETTINGS_HOME}`,
    );
    expect(NON_ADMIN_SETTINGS_HOME).not.toBe('/settings');
  });

  it('is fully editable for admins, with no read-only note', async () => {
    actor.current = { userId: 1, role: 'admin' };
    show(await page());
    const el = await control();
    expect(isDisabled(el)).toBe(false);
    expect(el.closest('fieldset[disabled]')).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});

describe('Notifications test message', () => {
  it('admins can send a test message', async () => {
    actor.current = { userId: 1, role: 'admin' };
    show(await NotificationsSettingsPage());
    const button = await screen.findByRole('button', { name: /Send test message/ });
    expect(isDisabled(button)).toBe(false);
  });
});

describe('moved metadata pages', () => {
  it('forward to Metadata sources, which does the member check', () => {
    expect(() => MovedComicVinePage()).toThrow('REDIRECT:/settings/metadata#comicvine');
  });
});

describe('signed-out viewers', () => {
  it.each([...CASES, ...ADMIN_ONLY_CASES])('$name sends them to sign in', async ({ page }) => {
    actor.current = null;
    await expect(Promise.resolve().then(page)).rejects.toThrow(/REDIRECT:\/login/);
  });
});
