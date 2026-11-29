/** @vitest-environment jsdom */
// Re-routing a file moves it on disk, and the route is admin-only: members
// never see the action on the Volumes or Chapters tabs.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { LibraryFileRow, VolumeRow } from '@/server/db/schema';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/(app)/library/[id]/RerouteSheet', () => ({ RerouteSheet: () => null }));

import { ChaptersTab } from '@/app/(app)/library/[id]/tabs/ChaptersTab';
import { VolumesTab } from '@/app/(app)/library/[id]/tabs/VolumesTab';
import { buildVolumeTiles, type ChapterItem } from '@/app/(app)/library/[id]/view-model';

afterEach(cleanup);

const vol = { id: 1, seriesId: 1, number: 1, title: null, releaseDate: null } as VolumeRow;
const file = {
  id: 10,
  seriesId: 1,
  volumeId: 1,
  chapterId: null,
  path: '/x/10.cbz',
  sizeBytes: 1,
} as LibraryFileRow;

function volumes(isAdmin?: boolean): void {
  render(
    <VolumesTab
      seriesId={1}
      contentType="manga"
      tiles={buildVolumeTiles({ contentType: 'manga', volumes: [vol], files: [file] })}
      libraryFiles={[file]}
      onFind={() => undefined}
      {...(isAdmin === undefined ? {} : { isAdmin })}
    />,
  );
  fireEvent.click(screen.getAllByRole('button', { name: /^Actions for/ })[0]!);
}

const chapter: ChapterItem = {
  id: 1,
  numberText: '1',
  numberSort: 1,
  title: 'Chapter 1',
  released: null,
  volumeNumber: null,
  present: true,
  downloading: false,
  readHref: '/read/f/10',
  file: { id: 10, path: '/x/10.cbz' },
  volumeFileId: null,
};

describe('Re-route file is admin-only', () => {
  it('volume menu offers it to admins', () => {
    volumes(true);
    expect(screen.getByText('Re-route file')).toBeTruthy();
  });

  it('volume menu hides it from members (and by default)', () => {
    volumes();
    expect(screen.getByText('Mark as read')).toBeTruthy();
    expect(screen.queryByText('Re-route file')).toBeNull();
  });

  it('chapter rows show the button to admins only', () => {
    render(
      <ChaptersTab seriesId={1} contentType="manga" items={[chapter]} onFind={() => {}} isAdmin />,
    );
    expect(screen.getByRole('button', { name: 'Re-route chapter 1' })).toBeTruthy();
    cleanup();
    render(<ChaptersTab seriesId={1} contentType="manga" items={[chapter]} onFind={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Re-route chapter 1' })).toBeNull();
  });
});
