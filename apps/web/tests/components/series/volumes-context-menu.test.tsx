/** @vitest-environment jsdom */
// Right-clicking a volume card opens the same actions as its ellipsis button,
// built from one item list, and selecting one runs the same handler.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { LibraryFileRow, VolumeRow } from '@/server/db/schema';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/(app)/library/[id]/RerouteSheet', () => ({
  RerouteSheet: ({ files }: { files: { id: number }[] }) => (
    <div data-testid="reroute-sheet">{files.map((f) => f.id).join(',')}</div>
  ),
}));

import { VolumesTab } from '@/app/(app)/library/[id]/tabs/VolumesTab';
import { buildVolumeTiles } from '@/app/(app)/library/[id]/view-model';

beforeEach(() => apiFetch.mockReset());
afterEach(cleanup);

const owned = { id: 1, seriesId: 1, number: 1, title: null, releaseDate: null } as VolumeRow;
const missing = { id: 2, seriesId: 1, number: 2, title: null, releaseDate: null } as VolumeRow;
const file = {
  id: 10,
  seriesId: 1,
  volumeId: 1,
  chapterId: null,
  path: '/x/10.cbz',
  sizeBytes: 1,
} as LibraryFileRow;

function renderTab(isAdmin: boolean): void {
  render(
    <VolumesTab
      seriesId={1}
      contentType="manga"
      tiles={buildVolumeTiles({ contentType: 'manga', volumes: [owned, missing], files: [file] })}
      libraryFiles={[file]}
      onFind={() => undefined}
      isAdmin={isAdmin}
    />,
  );
}

function labels(menu: HTMLElement): string[] {
  return within(menu)
    .getAllByRole('menuitem')
    .map((el) => el.textContent ?? '');
}

function buttonMenuLabels(): string[] {
  fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
  const menu = screen.getByRole('menu');
  const out = labels(menu);
  fireEvent.keyDown(document, { key: 'Escape' });
  return out;
}

describe('Volume card context menu', () => {
  it('right-click opens the same items as the ellipsis button (admin)', async () => {
    renderTab(true);
    const fromButton = buttonMenuLabels();
    expect(fromButton).toEqual(['Read', 'Mark as read', 'Re-route file']);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    fireEvent.contextMenu(screen.getByTestId('volume-1'));
    const menu = await screen.findByRole('menu');
    expect(labels(menu)).toEqual(fromButton);
    expect(within(menu).getByRole('menuitem', { name: 'Read' }).getAttribute('href')).toBe(
      '/read/v/1',
    );
  });

  it('hides admin-only items for members on both surfaces', async () => {
    renderTab(false);
    const fromButton = buttonMenuLabels();
    expect(fromButton).toEqual(['Read', 'Mark as read']);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    fireEvent.contextMenu(screen.getByTestId('volume-1'));
    expect(labels(await screen.findByRole('menu'))).toEqual(fromButton);
  });

  it('selecting an item runs the same handler', async () => {
    apiFetch.mockResolvedValue(new Response(null, { status: 204 }));
    renderTab(true);
    fireEvent.contextMenu(screen.getByTestId('volume-1'));
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mark as read' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(apiFetch.mock.calls[0]![0]).toBe('/api/reader/progress/page%3Afile%3A10');
    expect((apiFetch.mock.calls[0]![1] as RequestInit).method).toBe('PUT');

    fireEvent.contextMenu(screen.getByTestId('volume-1'));
    fireEvent.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Re-route file' }),
    );
    expect((await screen.findByTestId('reroute-sheet')).textContent).toBe('10');
  });

  it('cards without an actions button get no context menu', () => {
    renderTab(true);
    const card = screen.getByTestId('volume-2');
    expect(within(card).queryByRole('button', { name: /^Actions for/ })).toBeNull();
    fireEvent.contextMenu(card);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
