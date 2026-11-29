/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { apiFetch, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
vi.mock('sonner', () => ({ toast }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/download-clients',
}));

import {
  TorrentClientForm,
  type TorrentClientConfig,
} from '@/app/(app)/settings/download-clients/TorrentClientForm';

const config = (over: Partial<TorrentClientConfig> = {}): TorrentClientConfig => ({
  kind: 'qbittorrent',
  qbittorrent: { host: 'qbt', port: 8080, username: 'admin', password: '****', useHttps: false },
  rtorrent: { url: '', username: '', password: '' },
  downloadDir: '/downloads',
  pathMappings: [],
  ...over,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Queue responses for every call except the connection check (always OK). */
function respond(...queue: Response[]): void {
  apiFetch.mockImplementation(async (url: string) =>
    url === '/api/torrent-client/test' ? json({ ok: true, version: 'v5' }) : queue.shift()!,
  );
}

function saveCalls() {
  return apiFetch.mock.calls.filter(([u]) => u === '/api/settings/torrent-client');
}

describe('Settings > Download clients: torrent client card', () => {
  beforeEach(() => vi.clearAllMocks());

  it('switches to rTorrent; a leftovers 409 asks first, then confirms with the flags', async () => {
    respond(
      json(
        {
          reason: 'leftovers',
          count: 3,
          message: 'Switching removes the 3 torrents bookkeeprr added to qBittorrent',
        },
        409,
      ),
      json({ ok: true, cleared: 3, clearErrors: [] }),
    );
    render(<TorrentClientForm initial={config()} canEdit />);
    fireEvent.click(screen.getByRole('radio', { name: 'rTorrent' }));
    fireEvent.change(screen.getByLabelText('XML-RPC URL'), {
      target: { value: 'http://rt:8000/RPC2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alertdialog', { name: 'Confirm switch' })).toBeTruthy();
    const first = JSON.parse(saveCalls()[0]![1].body);
    expect(first).toMatchObject({ kind: 'rtorrent', rtorrent: { url: 'http://rt:8000/RPC2' } });
    expect(first).not.toHaveProperty('confirmClearOld');

    fireEvent.click(screen.getByLabelText('Also delete their downloaded data'));
    fireEvent.click(screen.getByRole('button', { name: 'Switch and remove 3' }));
    await waitFor(() => expect(saveCalls()).toHaveLength(2));
    expect(JSON.parse(saveCalls()[1]![1].body)).toMatchObject({
      confirmClearOld: true,
      deleteOldData: true,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('an active 409 blocks the switch with the reason', async () => {
    respond(
      json(
        { reason: 'active', count: 2, message: '2 torrents still downloading in qBittorrent' },
        409,
      ),
    );
    render(<TorrentClientForm initial={config()} canEdit />);
    fireEvent.click(screen.getByRole('radio', { name: 'rTorrent' }));
    fireEvent.change(screen.getByLabelText('XML-RPC URL'), {
      target: { value: 'http://rt:8000/RPC2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toContain('still downloading');
  });

  it('adds a path mapping and tests a path with the draft mappings', async () => {
    respond(json({ mapped: '/media/downloads/X', exists: true }));
    render(<TorrentClientForm initial={config()} canEdit />);
    fireEvent.change(screen.getByLabelText('Client path'), { target: { value: '/downloads' } });
    fireEvent.change(screen.getByLabelText('bookkeeprr path'), {
      target: { value: '/media/downloads' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add/ }));
    expect(screen.getByText(/\/downloads/, { selector: 'li span' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Path to test'), { target: { value: '/downloads/X' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test path' }));
    const pathCalls = () =>
      apiFetch.mock.calls.filter(([u]) => u === '/api/torrent-client/test-path');
    await waitFor(() => expect(pathCalls()).toHaveLength(1));
    expect(JSON.parse(pathCalls()[0]![1].body)).toEqual({
      path: '/downloads/X',
      pathMappings: [{ remote: '/downloads', local: '/media/downloads' }],
    });
    expect((await screen.findByText('exists')).textContent).toBe('exists');
  });

  it('members get no test controls', () => {
    render(<TorrentClientForm initial={config()} canEdit={false} />);
    expect(screen.queryByRole('button', { name: 'Test connection' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test path' })).toBeNull();
  });
});
