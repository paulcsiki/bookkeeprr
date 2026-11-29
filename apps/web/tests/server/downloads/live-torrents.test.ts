import { describe, expect, it } from 'vitest';
import { fetchLiveTorrents } from '@/server/downloads/live-torrents';
import type { TorrentClient } from '@/server/torrent-clients';

function failingClient(message: string): TorrentClient {
  return {
    kind: 'rtorrent',
    listByHashes: async () => {
      throw new TypeError(message);
    },
  } as unknown as TorrentClient;
}

describe('fetchLiveTorrents', () => {
  it('redacts URL userinfo from the unreachable error', async () => {
    const { status } = await fetchLiveTorrents(
      failingClient(
        'Request cannot be constructed from a URL that includes credentials: http://admin:hunter2@rt:8000/RPC2',
      ),
      ['abc'],
    );
    expect(status.state).toBe('unreachable');
    expect(status.error).not.toContain('hunter2');
    expect(status.error).not.toContain('admin');
    expect(status.error).toContain('rt:8000/RPC2');
  });
});
