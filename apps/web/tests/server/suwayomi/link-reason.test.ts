import { describe, expect, it } from 'vitest';
import { linkMatchReason } from '@/server/suwayomi/link-reason';

const series = {
  titleEnglish: 'One Piece',
  titleRomaji: 'ONE PIECE',
  titleNative: null,
  totalChapters: 1132,
};

function link(over: Partial<Parameters<typeof linkMatchReason>[0]> = {}) {
  return {
    status: 'proposed' as const,
    mangaTitle: 'ONE PIECE',
    chapterCount: 1132,
    brokenReason: null,
    ...over,
  };
}

describe('linkMatchReason', () => {
  it('same title (ignoring case and punctuation) and matching chapter count', () => {
    expect(linkMatchReason(link(), series)).toBe('Same title, chapter count lines up');
  });

  it('names a differing title and the chapter gap', () => {
    expect(
      linkMatchReason(
        link({ mangaTitle: 'One Piece (Official Colored)', chapterCount: 97 }),
        series,
      ),
    ).toBe('Title differs: "One Piece (Official Colored)", 97 chapters vs 1132 expected');
  });

  it('says when the series has no chapter total', () => {
    expect(linkMatchReason(link(), { ...series, totalChapters: null })).toBe(
      'Same title, 1132 chapters on the source (total unknown)',
    );
  });

  it('a broken link gives its broken reason; confirmed and rejected give null', () => {
    expect(linkMatchReason(link({ status: 'broken', brokenReason: 'Manga removed' }), series)).toBe(
      'Manga removed',
    );
    expect(linkMatchReason(link({ status: 'confirmed' }), series)).toBeNull();
    expect(linkMatchReason(link({ status: 'rejected' }), series)).toBeNull();
  });
});
