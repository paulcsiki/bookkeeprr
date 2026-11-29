import { describe, expect, it } from 'vitest';
import { mapClientPath } from '@/server/torrent-clients/path-mapping';

const m = [
  { remote: '/data/torrents', local: '/media/downloads' },
  { remote: '/data/torrents/manga', local: '/mnt/manga' },
];

describe('mapClientPath', () => {
  it('rewrites the longest matching prefix', () => {
    expect(mapClientPath('/data/torrents/manga/X/v01.cbz', m)).toBe('/mnt/manga/X/v01.cbz');
  });

  it('rewrites the exact prefix path itself', () => {
    expect(mapClientPath('/data/torrents', m)).toBe('/media/downloads');
  });

  it('only matches on segment boundaries', () => {
    expect(mapClientPath('/data/torrents2/a', m)).toBe('/data/torrents2/a');
  });

  it('normalises trailing slashes on both sides', () => {
    expect(
      mapClientPath('/data/torrents/a', [
        { remote: '/data/torrents/', local: '/media/downloads/' },
      ]),
    ).toBe('/media/downloads/a');
  });

  it('returns the path unchanged with no match or no mappings', () => {
    expect(mapClientPath('/other/a', m)).toBe('/other/a');
    expect(mapClientPath('/x', [])).toBe('/x');
  });
});
