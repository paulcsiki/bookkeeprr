import { describe, expect, it } from 'vitest';
import { addedDescription } from '@/components/add/add-toast-copy';

describe('addedDescription', () => {
  it('quick add on manga, comic and light novel explains future monitoring', () => {
    expect(addedDescription('manga', 'future')).toBe(
      'Watching for new volumes. Earlier volumes are not monitored.',
    );
    expect(addedDescription('comic', 'future')).toBe(
      'Watching for new issues. Earlier issues are not monitored.',
    );
    expect(addedDescription('light_novel', 'future')).toBe(
      'Watching for new volumes. Earlier volumes are not monitored.',
    );
  });

  it('ebook and audiobook always say it is searching', () => {
    expect(addedDescription('ebook', 'future')).toBe('Searching for it now.');
    expect(addedDescription('audiobook', 'all')).toBe('Searching for it now.');
  });

  it('explicit all or missing searches now; none adds no description', () => {
    expect(addedDescription('manga', 'all')).toBe('Searching for releases now.');
    expect(addedDescription('comic', 'missing')).toBe('Searching for releases now.');
    expect(addedDescription('manga', 'none')).toBeUndefined();
  });
});
