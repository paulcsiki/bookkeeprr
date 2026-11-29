/** @vitest-environment jsdom */
// The re-route sheet searches the whole library (not the first 100 series) and
// offers only the unit kinds the target series can hold.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { RerouteSheet } from '@/app/(app)/library/[id]/RerouteSheet';
import { rerouteUnits, rerouteErrorMessage } from '@/app/(app)/library/[id]/reroute-units';
import { toast } from 'sonner';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

function mount(files = [{ id: 7, path: '/m/a/A v01.cbz' }]): void {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RerouteSheet
        seriesId={1}
        contentType="manga"
        files={files}
        onClose={() => undefined}
        onSuccess={() => undefined}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiFetch.mockReset();
  vi.mocked(toast.error).mockReset();
});
afterEach(cleanup);

describe('rerouteUnits', () => {
  it('follows the target content type', () => {
    expect(rerouteUnits('manga').map((u) => u.label)).toEqual(['Volume', 'Chapter']);
    expect(rerouteUnits('light_novel').map((u) => u.kind)).toEqual(['volume', 'chapter']);
    expect(rerouteUnits('comic').map((u) => u.label)).toEqual(['Trade', 'Issue']);
    expect(rerouteUnits('ebook').map((u) => u.label)).toEqual(['Book']);
    expect(rerouteUnits('audiobook').map((u) => u.label)).toEqual(['Part']);
  });
  it('maps codes to sentences', () => {
    expect(rerouteErrorMessage('destination-exists', 'x')).toBe('A file is already at that spot.');
    expect(rerouteErrorMessage('same-destination', 'x')).toBe('The file is already there.');
    expect(rerouteErrorMessage('unit-not-allowed', 'x')).toBe(
      'Books and audiobooks have no chapters.',
    );
    expect(rerouteErrorMessage(undefined, 'boom')).toBe('boom');
  });
});

describe('RerouteSheet', () => {
  it('searches the library endpoint and hides the kind control for an ebook target', async () => {
    apiFetch.mockImplementation((url: string) =>
      url.startsWith('/api/library/search')
        ? json({ series: [{ id: 9, title: 'Some Book', contentType: 'ebook' }] })
        : json({}),
    );
    mount();
    expect(screen.getByText('Target type')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Destination series'), { target: { value: 'Some' } });
    const hit = await screen.findByText('Some Book');
    expect(
      apiFetch.mock.calls.some((c) => String(c[0]).includes('/api/library/search?q=Some&limit=20')),
    ).toBe(true);
    expect(apiFetch.mock.calls.some((c) => String(c[0]).includes('/api/series?'))).toBe(false);
    fireEvent.click(hit);
    expect(screen.queryByText('Target type')).toBeNull();
    expect(screen.getByLabelText('Book number')).toBeTruthy();
  });

  it('shows Trade and Issue for a comic target', async () => {
    apiFetch.mockImplementation(() =>
      json({ series: [{ id: 5, title: 'A Comic', contentType: 'comic' }] }),
    );
    mount();
    fireEvent.change(screen.getByLabelText('Destination series'), { target: { value: 'Com' } });
    fireEvent.click(await screen.findByText('A Comic'));
    expect(screen.getByText('Trade')).toBeTruthy();
    expect(screen.getByText('Issue')).toBeTruthy();
  });

  it('turns a same-destination refusal into a sentence', async () => {
    apiFetch.mockImplementation(() =>
      json({ error: 'destination is the same as source', code: 'same-destination' }, 409),
    );
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The file is already there.'));
  });

  it('keeps going after a refused file, reports how many moved and refreshes the page', async () => {
    const calls: string[] = [];
    const onSuccess = vi.fn();
    apiFetch.mockImplementation((url: string) => {
      calls.push(url);
      return calls.length === 2
        ? json({ error: 'destination exists', code: 'destination-exists' }, 409)
        : json({ newPath: '/x', oldPath: '/y', libraryFileId: 1 });
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RerouteSheet
          seriesId={1}
          contentType="manga"
          files={[
            { id: 1, path: '/m/a.epub' },
            { id: 2, path: '/m/a.pdf' },
            { id: 3, path: '/m/a.mobi' },
          ]}
          onClose={() => undefined}
          onSuccess={onSuccess}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Moved 2 of 3. A file is already at that spot.'),
    );
    expect(calls).toEqual([
      '/api/library-files/1/reroute',
      '/api/library-files/2/reroute',
      '/api/library-files/3/reroute',
    ]);
    expect(onSuccess).toHaveBeenCalled();
  });

  it('counts a file that is already at the target as moved when the unit is re-run', async () => {
    apiFetch.mockImplementation((url: string) =>
      url.includes('/1/')
        ? json({ error: 'same', code: 'same-destination' }, 409)
        : json({ newPath: '/x', oldPath: '/y', libraryFileId: 2 }),
    );
    mount([
      { id: 1, path: '/m/a.mp3' },
      { id: 2, path: '/m/b.mp3' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
  });
});
