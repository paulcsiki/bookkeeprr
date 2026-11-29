import { describe, it, expect } from 'vitest';
import { getDownloadClient } from '@/server/download-clients';

describe('download client registry', () => {
  it('returns the qbittorrent client', () => {
    expect(getDownloadClient('qbittorrent').kind).toBe('qbittorrent');
  });
  it('returns the suwayomi client', () => {
    expect(getDownloadClient('suwayomi').kind).toBe('suwayomi');
  });
});
