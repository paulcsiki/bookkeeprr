/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ChapterRow, LibraryFileRow, SeriesRow, VolumeRow } from '@/server/db/schema';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/library/1',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock('@/components/shell/BreadcrumbLabels', () => ({ useBreadcrumbLabel: () => undefined }));
vi.mock('@/components/library/groups/useLibraryGroups', () => ({
  useLibraryGroups: () => ({ groups: [], loading: false }),
}));
let hydration: { running: boolean; kinds: string[] } = { running: false, kinds: [] };
// Admin actions that never settle, to observe the in-flight state.
let hang: string[] = [];
let toc: { fileId: number | null; entries: { title: string; loc: string }[] } = {
  fileId: null,
  entries: [],
};
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async (url: string) => {
    if (hang.some((h) => String(url).includes(h))) return new Promise<Response>(() => {});
    if (String(url).includes('hydration-status')) {
      return new Response(JSON.stringify(hydration), { status: 200 });
    }
    if (String(url).includes('/toc')) {
      return new Response(JSON.stringify(toc), { status: 200 });
    }
    if (String(url).includes('/acquisition')) {
      return new Response(
        JSON.stringify({
          seriesId: 1,
          unitTargeting: 'exact',
          jobs: { searching: false, importing: false, hydrating: false },
          units: [],
          counts: { owned: 0, total: 0, inFlight: 0 },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  }),
}));

import { SeriesDetail } from '@/app/(app)/library/[id]/SeriesDetail';

const series = (over: Partial<SeriesRow> = {}): SeriesRow =>
  ({
    id: 1,
    contentType: 'manga',
    granularity: 'volume',
    status: 'releasing',
    monitoring: 'all',
    titleEnglish: 'Chainsaw Man',
    titleRomaji: null,
    titleNative: null,
    author: 'Tatsuki Fujimoto',
    narrator: null,
    description: 'Denji.',
    coverUrl: null,
    totalVolumes: null,
    totalChapters: null,
    runtimeMinutes: null,
    pageCount: null,
    ownedThroughChapter: null,
    rootPath: '/media/manga/Chainsaw Man',
    qualityProfileId: 1,
    groupId: null,
    extraSearchTermsJson: '[]',
    addedAt: new Date('2025-01-04T00:00:00Z'),
    anilistId: 105778,
    ...over,
  }) as SeriesRow;
const vol = (id: number): VolumeRow =>
  ({
    id,
    seriesId: 1,
    number: id,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
  }) as VolumeRow;
const file = (id: number, volumeId: number | null, path = `/m/${id}.cbz`): LibraryFileRow =>
  ({
    id,
    seriesId: 1,
    volumeId,
    chapterId: null,
    path,
    sizeBytes: 1024,
    bundledChapterIdsJson: null,
  }) as LibraryFileRow;

const chapter = (id: number): ChapterRow =>
  ({
    id,
    seriesId: 1,
    volumeId: null,
    number: id,
    numberText: String(id),
    title: `Chapter ${id}`,
    releaseDate: null,
  }) as unknown as ChapterRow;

function mount(p: {
  s?: Partial<SeriesRow>;
  chapters?: ChapterRow[];
  volumes?: VolumeRow[];
  files?: LibraryFileRow[];
  isAdmin?: boolean;
  canManage?: boolean;
}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SeriesDetail
        series={series(p.s)}
        volumes={p.volumes ?? []}
        chapters={p.chapters ?? []}
        libraryFiles={p.files ?? []}
        qualityProfiles={[]}
        isAdmin={p.isAdmin}
        canManage={p.canManage}
      />
    </QueryClientProvider>,
  );
}

const hero = () => within(screen.getByTestId('series-hero'));

describe('SeriesDetail hero', () => {
  beforeEach(() => {
    hydration = { running: false, kinds: [] };
    toc = { fileId: null, entries: [] };
    hang = [];
  });
  afterEach(cleanup);

  it('complete series: Read is primary and no find/search action is offered', () => {
    mount({ volumes: [vol(1), vol(2)], files: [file(10, 1), file(11, 2)] });
    const read = screen.getByTestId('hero-read');
    expect(read.getAttribute('href')).toBe('/read/v/1');
    expect(read.textContent).toContain('Read');
    expect(hero().queryByRole('button', { name: /Find missing/ })).toBeNull();
    expect(hero().queryByRole('button', { name: /Search releases/ })).toBeNull();
    expect(hero().getByText('2 of 2').parentElement!.textContent).toBe('2 of 2 volumes on disk');
  });

  it('gaps: Find missing shows the count', () => {
    mount({ volumes: [vol(1), vol(2), vol(3)], files: [file(10, 1)] });
    expect(hero().getByRole('button', { name: 'Find missing (2)' })).toBeTruthy();
  });

  it('nothing on disk: no Read button, a hint and Search releases', () => {
    mount({ volumes: [vol(1)], files: [] });
    expect(screen.queryByTestId('hero-read')).toBeNull();
    expect(hero().getByText(/Nothing on disk yet/)).toBeTruthy();
    expect(hero().getByRole('button', { name: 'Search releases' })).toBeTruthy();
  });

  it('audiobook: Listen, no Volumes tab', () => {
    mount({
      s: { contentType: 'audiobook', runtimeMinutes: 784, titleEnglish: 'Abhorsen' },
      volumes: [vol(1)],
      files: [file(10, 1, '/a/Abhorsen.m4b')],
    });
    expect(screen.getByTestId('hero-read').textContent).toContain('Listen');
    expect(screen.queryByRole('tab', { name: /Volumes/ })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeTruthy();
  });

  it('comics list issues (stored as chapters) under Issues and trades under Trades', () => {
    mount({
      s: { contentType: 'comic', titleEnglish: 'Saga', granularity: 'chapter' },
      volumes: [vol(1)],
      files: [file(10, 1)],
      chapters: [chapter(1), chapter(2)],
    });
    expect(screen.getByRole('tab', { name: /^Issues/ })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /^Chapters/ })).toBeNull();
  });

  it('More menu renders in a portal and hides admin actions from non-admins', () => {
    const { container } = mount({ volumes: [vol(1)], files: [file(10, 1)] });
    fireEvent.click(hero().getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu', { name: 'Series actions' });
    expect(container.contains(menu)).toBe(false);
    expect(within(menu).getByRole('menuitem', { name: 'Search releases' })).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', { name: 'Refresh metadata' })).toBeNull();
  });

  it('the member who added the series can refresh, delete and edit settings', () => {
    mount({ volumes: [vol(1)], files: [file(10, 1)], isAdmin: false, canManage: true });
    fireEvent.click(hero().getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu', { name: 'Series actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Refresh metadata' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Delete series' })).toBeTruthy();
    // Admin-only tools stay hidden.
    expect(within(menu).queryByRole('menuitem', { name: 'Replay matcher' })).toBeNull();
  });

  it('admins get Refresh metadata and Replay matcher', () => {
    mount({ volumes: [vol(1)], files: [file(10, 1)], isAdmin: true });
    fireEvent.click(hero().getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu', { name: 'Series actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Refresh metadata' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Replay matcher' })).toBeTruthy();
  });

  it('members get no Delete series or Organize files (admin-only routes)', () => {
    mount({ volumes: [vol(1)], files: [file(10, 1)] });
    fireEvent.click(hero().getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu', { name: 'Series actions' });
    expect(within(menu).queryByRole('menuitem', { name: 'Delete series' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Organize files' })).toBeNull();
    // A free-form magnet or .torrent is admin-only; searching releases is not.
    expect(within(menu).queryByRole('menuitem', { name: 'Add a download manually' })).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Search releases' })).toBeTruthy();
  });

  it('admins get Delete series and Organize files', () => {
    mount({ volumes: [vol(1)], files: [file(10, 1)], isAdmin: true });
    fireEvent.click(hero().getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu', { name: 'Series actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Delete series' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Organize files' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Add a download manually' })).toBeTruthy();
  });

  it('members see Settings read-only: controls disabled, no Danger zone', () => {
    mount({ volumes: [vol(1)], files: [file(10, 1)] });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(
      screen.getByText(/Only admins and the person who added this series can change/i),
    ).toBeTruthy();
    const folder = screen.getByLabelText('Folder') as HTMLInputElement;
    expect(folder.closest('fieldset')?.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Delete series/ })).toBeNull();
  });

  it('admins can edit Settings and see the Danger zone', () => {
    mount({ volumes: [vol(1)], files: [file(10, 1)], isAdmin: true });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(
      screen.queryByText(/Only admins and the person who added this series can change/i),
    ).toBeNull();
    const folder = screen.getByLabelText('Folder') as HTMLInputElement;
    expect(folder.closest('fieldset')?.disabled ?? false).toBe(false);
    expect(screen.getByRole('button', { name: /Delete series/ })).toBeTruthy();
  });

  it('the metadata pill appears inside the fixed-height type row', async () => {
    hydration = { running: true, kinds: ['metadata_hydrate'] };
    mount({ volumes: [vol(1)], files: [file(10, 1)] });
    const pill = await screen.findByRole('status');
    expect(pill.textContent).toContain('Fetching metadata');
    expect(pill.parentElement!.className).toContain('h-6');
  });

  it('single item with chapter rows keeps its Chapters tab', () => {
    mount({
      s: { contentType: 'ebook', totalVolumes: 1, titleEnglish: 'Piranesi' },
      volumes: [vol(1)],
      files: [file(10, 1, '/e/Piranesi.epub')],
      chapters: [chapter(1), chapter(2)],
    });
    expect(screen.getByRole('tab', { name: /Chapters/ })).toBeTruthy();
  });

  it('comic: Track by labels issues as the chapter option', () => {
    mount({
      s: { contentType: 'comic', titleEnglish: 'Saga', granularity: 'chapter' },
      volumes: [],
      files: [],
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    const group = screen.getAllByRole('radiogroup', { name: 'Track by' })[0]!;
    const checked = within(group).getByRole('radio', { checked: true });
    expect(checked.textContent).toBe('Issues');
    expect(within(group).getByRole('radio', { name: 'Volumes (trades)' })).toBeTruthy();
  });

  it('explains an automatic switch from Future only to None', () => {
    mount({
      s: {
        contentType: 'manga',
        titleEnglish: 'Done',
        status: 'finished',
        monitoring: 'none',
        monitoringAutoDisabledAt: new Date('2026-03-11T12:00:00Z'),
      },
      volumes: [vol(1)],
      files: [],
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    const note = screen.getAllByTestId('monitoring-auto-disabled')[0]!;
    expect(note.textContent).toContain('Switched from Future only to None automatically');
    expect(note.textContent).toContain('is finished');
  });

  it('single item: Settings offers only All / None monitoring', () => {
    mount({
      s: { contentType: 'ebook', titleEnglish: 'Piranesi', monitoring: 'all' },
      volumes: [vol(1)],
      files: [],
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    const group = screen.getAllByRole('radiogroup', { name: 'Monitoring' })[0]!;
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => r.getAttribute('aria-label')),
    ).toEqual(['All', 'None']);
  });

  it('single item: Settings still offers Track by', () => {
    mount({
      s: { contentType: 'audiobook', titleEnglish: 'Abhorsen' },
      volumes: [vol(1)],
      files: [file(10, 1, '/a/Abhorsen.m4b')],
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getAllByText('Track by').length).toBeGreaterThan(0);
  });

  it('an ebook with a readable file shows its in-book contents', async () => {
    toc = { fileId: 10, entries: [{ title: 'Prologue', loc: 'spine:0' }] };
    mount({
      s: { contentType: 'ebook', totalVolumes: 1 },
      volumes: [vol(1)],
      files: [file(10, 1, '/m/1.epub')],
    });
    const link = await screen.findByRole('link', { name: /Prologue/ });
    expect(link.getAttribute('href')).toBe('/read/f/10?loc=spine%3A0');
  });

  it("a manga series never shows Vol. 1's contents as the series'", async () => {
    toc = { fileId: 10, entries: [{ title: 'Prologue', loc: 'spine:0' }] };
    mount({ volumes: [vol(1)], files: [file(10, 1, '/m/1.epub')] });
    await screen.findByTestId('series-hero');
    expect(screen.queryByRole('link', { name: /Prologue/ })).toBeNull();
  });

  it.each([
    ['Refresh metadata', 'refresh-metadata'],
    ['Replay matcher', 'matcher/replays'],
  ])('%s is disabled while it runs', async (label, path) => {
    hang = [path];
    mount({ volumes: [vol(1)], files: [file(10, 1)], isAdmin: true });
    const openMenu = () => {
      fireEvent.click(hero().getByRole('button', { name: 'More actions' }));
      return screen.getByRole('menu', { name: 'Series actions' });
    };
    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: label }));
    const menu = screen.queryByRole('menu', { name: 'Series actions' }) ?? openMenu();
    const item = within(menu).getByRole('menuitem', { name: label }) as HTMLButtonElement;
    expect(item.disabled).toBe(true);
  });
});
