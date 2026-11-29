import { describe, expect, it } from 'vitest';
import { isQbtPausedState, mapQbtState } from '@/server/torrent-clients/qbittorrent';

describe('qBittorrent state mapping', () => {
  it('treats the 4.x and 5.x paused/stopped download states as paused', () => {
    expect(isQbtPausedState('pausedDL')).toBe(true);
    expect(isQbtPausedState('stoppedDL')).toBe(true);
    expect(isQbtPausedState('downloading')).toBe(false);
    expect(isQbtPausedState('stalledDL')).toBe(false);
  });

  it('a paused download is still downloading, never failed', () => {
    expect(mapQbtState('pausedDL', 0.3)).toBe('downloading');
    expect(mapQbtState('stoppedDL', 0.3)).toBe('downloading');
  });

  it('maps the 5.x stoppedUP (finished, stopped) like 4.x pausedUP', () => {
    expect(mapQbtState('pausedUP', 0.99)).toBe('completed');
    expect(mapQbtState('stoppedUP', 0.99)).toBe('completed');
  });
});
