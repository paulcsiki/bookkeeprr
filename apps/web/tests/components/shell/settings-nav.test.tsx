/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  SETTINGS_HOME,
  SETTINGS_NAV,
  activeSettingsHref,
  filterSettingsNav,
  settingsGroupFor,
} from '@/components/shell/settings-nav';
import { SettingsNav } from '@/components/shell/SettingsNav';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
let pathname = '/settings/storage';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn() }),
}));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown): Response =>
  new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });

describe('settings nav config', () => {
  it('groups pages as Library, Downloads, Metadata, Alerts, Access, System', () => {
    expect(SETTINGS_NAV.map((g) => g.label)).toEqual([
      'Library',
      'Downloads',
      'Metadata',
      'Alerts',
      'Access',
      'System',
    ]);
    expect(SETTINGS_HOME).toBe('/settings/storage');
  });

  it.each([
    ['/settings/qbittorrent', '/settings/download-clients'],
    ['/settings/suwayomi', '/settings/download-clients'],
    ['/settings/suwayomi/links', '/settings/suwayomi/links'],
    ['/settings/matcher/replays/12', '/settings/matching'],
    ['/settings/auto-grab', '/settings/matching'],
    ['/settings/comicvine', '/settings/metadata'],
    ['/settings/indexers/new', '/settings/indexers'],
    ['/settings/library/scan', '/settings/library/scan'],
    ['/settings/nowhere', null],
  ])('%s is under %s', (path, href) => {
    expect(activeSettingsHref(path)).toBe(href);
  });

  it('knows the group of a page', () => {
    expect(settingsGroupFor('/settings/suwayomi/links')).toBe('Downloads');
    expect(settingsGroupFor('/settings/logs')).toBe('System');
  });

  it('filters on labels and keywords', () => {
    const hits = filterSettingsNav(SETTINGS_NAV, 'qbittorrent').flatMap((g) =>
      g.items.map((i) => i.label),
    );
    expect(hits).toEqual(['Storage', 'Download clients']);
    expect(filterSettingsNav(SETTINGS_NAV, 'zzz')).toEqual([]);
  });
});

describe('<SettingsNav>', () => {
  function wrap(ui: React.JSX.Element): void {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
  }

  beforeEach(() => {
    pathname = '/settings/storage';
    mockFetch.mockImplementation((url: string) => {
      if (url.startsWith('/api/suwayomi/links?status=proposed'))
        return Promise.resolve(json({ links: [{}, {}] }));
      if (url.startsWith('/api/suwayomi/links?status=broken'))
        return Promise.resolve(json({ links: [{}] }));
      if (url === '/api/updates') return Promise.resolve(json({ updateAvailable: true }));
      return Promise.resolve(json({}));
    });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('marks the active page and shows the review count and update dots for admins', async () => {
    pathname = '/settings/suwayomi/links';
    wrap(<SettingsNav isAdmin suwayomiConfigured />);
    const active = screen.getByRole('link', { current: 'page' });
    expect(active.textContent).toContain('Suwayomi links');
    expect(await screen.findByLabelText('3 to review')).toBeTruthy();
    expect(await screen.findByLabelText('Update available')).toBeTruthy();
  });

  it('hides admin-only pages and fetches no badges for other users', () => {
    wrap(<SettingsNav isAdmin={false} suwayomiConfigured={false} />);
    expect(screen.queryByRole('link', { name: /Suwayomi links/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Users/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Storage/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Housekeeping/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Release matching/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Sign-in/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Import from disk/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Naming/ })).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('filters with Find a setting', () => {
    wrap(<SettingsNav isAdmin suwayomiConfigured={false} />);
    fireEvent.change(screen.getByLabelText('Find a setting'), { target: { value: 'oidc' } });
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Sign-in']);
    fireEvent.change(screen.getByLabelText('Find a setting'), { target: { value: 'zzz' } });
    expect(screen.getByText(/Nothing matches/)).toBeTruthy();
  });
});
