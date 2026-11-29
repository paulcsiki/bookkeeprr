/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ChapterRow, LibraryFileRow, VolumeRow } from '@/server/db/schema';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/(app)/library/[id]/tabs/TabEmptyState', () => ({
  VolumesEmptyState: () => <div>empty-state</div>,
}));
vi.mock('@/app/(app)/library/[id]/RerouteSheet', () => ({ RerouteSheet: () => null }));

import { VolumesTab } from '@/app/(app)/library/[id]/tabs/VolumesTab';
import { buildVolumeTiles } from '@/app/(app)/library/[id]/view-model';

/** Old-style props: builds the tiles the page would pass. */
function Tab(p: {
  seriesId: number;
  volumes: VolumeRow[];
  contentType: 'manga';
  libraryFiles: LibraryFileRow[];
  chapters: ChapterRow[];
}): React.JSX.Element {
  return (
    <VolumesTab
      seriesId={p.seriesId}
      contentType={p.contentType}
      tiles={buildVolumeTiles({
        contentType: p.contentType,
        volumes: p.volumes,
        files: p.libraryFiles,
      })}
      libraryFiles={p.libraryFiles}
      chapters={p.chapters}
      onFind={() => undefined}
    />
  );
}

const vol = (id: number): VolumeRow =>
  ({
    id,
    seriesId: 1,
    number: id,
    title: null,
    releaseDate: null,
    metadataJson: '{}',
  }) as unknown as VolumeRow;
const file = (id: number, volumeId: number | null, chapterId: number | null): LibraryFileRow =>
  ({ id, seriesId: 1, volumeId, chapterId, path: `/x/${id}.cbz`, sizeBytes: 1 }) as LibraryFileRow;
const chap = (id: number, n: number, volumeId: number | null, title: string | null): ChapterRow =>
  ({
    id,
    seriesId: 1,
    volumeId,
    numberText: String(n),
    numberSort: n,
    title,
  }) as ChapterRow;

function readLinks(): HTMLElement[] {
  return screen.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/read/f/'));
}

describe('VolumesTab not-yet-in-a-volume group', () => {
  const volumes = [vol(1), vol(2), vol(3)];

  it('lists loose chapter files sorted by chapter number with reader links', () => {
    render(
      <Tab
        seriesId={1}
        volumes={volumes}
        contentType="manga"
        libraryFiles={[file(10, 1, null), file(11, 2, null), file(21, null, 201), file(15, 3, 115)]}
        chapters={[chap(201, 21, null, 'Twenty-one'), chap(115, 15, 3, 'Fifteen')]}
      />,
    );
    expect(screen.getByText('Not in a volume yet')).toBeTruthy();
    const links = readLinks();
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/read/f/15', '/read/f/21']);
    expect(links[0]!.closest('li')!.textContent).toContain('Ch. 15');
    expect(links[0]!.closest('li')!.textContent).toContain('Fifteen');
    expect(links[1]!.closest('li')!.textContent).toContain('Ch. 21');
    // Volume 3 has only a chapter file, so it is not on disk (a Missing placeholder).
    const states = [1, 2, 3].map((n) =>
      screen.getByTestId(`volume-${n}`).getAttribute('data-state'),
    );
    expect(states).toEqual(['owned', 'owned', 'missing']);
    expect(screen.getAllByText('Missing')).toHaveLength(1);
  });

  it('shows the group under the empty state when there are no volumes', () => {
    render(
      <Tab
        seriesId={1}
        volumes={[]}
        contentType="manga"
        libraryFiles={[file(21, null, 201)]}
        chapters={[chap(201, 21, null, 'Twenty-one')]}
      />,
    );
    expect(screen.getByText('empty-state')).toBeTruthy();
    expect(screen.getByText('Not in a volume yet')).toBeTruthy();
    expect(readLinks().map((a) => a.getAttribute('href'))).toEqual(['/read/f/21']);
  });

  it('hides the heading when there are no chapter files', () => {
    render(
      <Tab
        seriesId={1}
        volumes={volumes}
        contentType="manga"
        libraryFiles={[file(10, 1, null)]}
        chapters={[chap(201, 21, null, null)]}
      />,
    );
    expect(screen.queryByText('Not in a volume yet')).toBeNull();
  });

  it('omits chapter files whose volume has a volume file', () => {
    render(
      <Tab
        seriesId={1}
        volumes={volumes}
        contentType="manga"
        libraryFiles={[file(10, 1, null), file(30, null, 301)]}
        chapters={[chap(301, 3, 1, null)]}
      />,
    );
    expect(screen.queryByText('Not in a volume yet')).toBeNull();
  });

  describe('Suwayomi bundles list exactly which chapters they hold', () => {
    const bundle = (id: number, volumeId: number, json: string | null): LibraryFileRow =>
      ({ ...file(id, volumeId, null), bundledChapterIdsJson: json }) as LibraryFileRow;
    // Volume 1 bundle holds chapters 21-23 (ids 121-123); 23.5 was mapped later.
    const chapters = [
      chap(122, 22, 1, null),
      { ...chap(135, 23.5, 1, null), numberText: '23.5' } as ChapterRow,
    ];

    it('shows a chapter mapped to the volume after the bundle was built', () => {
      render(
        <Tab
          seriesId={1}
          volumes={volumes}
          contentType="manga"
          libraryFiles={[bundle(10, 1, '[121,122,123]'), file(40, null, 135)]}
          chapters={chapters}
        />,
      );
      expect(readLinks().map((a) => a.getAttribute('href'))).toEqual(['/read/f/40']);
    });

    it('hides a loose chapter the bundle does hold', () => {
      render(
        <Tab
          seriesId={1}
          volumes={volumes}
          contentType="manga"
          libraryFiles={[bundle(10, 1, '[121,122,123]'), file(41, null, 122)]}
          chapters={chapters}
        />,
      );
      expect(screen.queryByText('Not in a volume yet')).toBeNull();
    });

    it('an ordinary volume file (null list) still covers every chapter of the volume', () => {
      render(
        <Tab
          seriesId={1}
          volumes={volumes}
          contentType="manga"
          libraryFiles={[bundle(10, 1, null), file(40, null, 135)]}
          chapters={chapters}
        />,
      );
      expect(screen.queryByText('Not in a volume yet')).toBeNull();
    });

    it('unparseable JSON is treated as an ordinary volume file', () => {
      render(
        <Tab
          seriesId={1}
          volumes={volumes}
          contentType="manga"
          libraryFiles={[bundle(10, 1, 'not json'), file(40, null, 135)]}
          chapters={chapters}
        />,
      );
      expect(screen.queryByText('Not in a volume yet')).toBeNull();
    });
  });
});
