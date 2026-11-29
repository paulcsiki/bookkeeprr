import type { SuwayomiLinkStatus } from '@/server/db/schema';

type LinkLike = {
  status: SuwayomiLinkStatus;
  mangaTitle: string;
  chapterCount: number | null;
  brokenReason: string | null;
};

type SeriesLike = {
  titleEnglish: string | null;
  titleRomaji: string | null;
  titleNative: string | null;
  totalChapters: number | null;
};

/** Case- and punctuation-insensitive title key. */
function key(t: string): string {
  return t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Chapter counts this close (as a share of the larger) read as "lines up". */
const LINES_UP = 0.05;

/**
 * A short, human reason for a link's state, shown next to the match score:
 * title equality and chapter-count closeness for a proposal, the broken
 * reason for a broken link, null otherwise.
 */
export function linkMatchReason(link: LinkLike, series: SeriesLike): string | null {
  if (link.status === 'broken') return link.brokenReason;
  if (link.status !== 'proposed') return null;

  const titles = [series.titleEnglish, series.titleRomaji, series.titleNative]
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .map(key);
  const parts = [
    titles.includes(key(link.mangaTitle)) ? 'Same title' : `Title differs: "${link.mangaTitle}"`,
  ];

  const total = series.totalChapters;
  const count = link.chapterCount;
  if (count !== null) {
    if (total === null || total <= 0) {
      parts.push(`${count} chapters on the source (total unknown)`);
    } else if (Math.abs(count - total) / Math.max(count, total) <= LINES_UP) {
      parts.push('chapter count lines up');
    } else {
      parts.push(`${count} chapters vs ${total} expected`);
    }
  }
  return parts.join(', ');
}
