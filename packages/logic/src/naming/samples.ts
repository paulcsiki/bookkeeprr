import type { NamingContext } from './engine';
import type { ContentType } from './defaults';

/**
 * The sample release each content type's naming preview renders, shared by
 * the web Naming settings and the mobile app so both previews match. Each
 * sample uses a file extension and metadata that fit its content type (a
 * manga archive, an EPUB, an M4B audiobook, ...). `groupPath` is the sample
 * library-group path; pass `ungrouped: true` for a series at the library root.
 */
const SAMPLES: Record<ContentType, NamingContext> = {
  manga: {
    series: {
      english: 'Chainsaw Man',
      romaji: 'Chainsaw Man',
      anilistId: 105778,
      year: 2018,
      publisher: 'VIZ Media',
      author: 'Tatsuki Fujimoto',
      groupPath: ['Engineering', 'Architecture'],
    },
    release: { group: 'LH', language: 'en' },
    target: { volume: 14, chapter: '142', chapterRange: '001-012' },
    source: { ext: 'cbz' },
  },
  comic: {
    series: {
      english: 'Saga',
      year: 2012,
      publisher: 'Image Comics',
      author: 'Brian K. Vaughan',
      groupPath: ['Engineering', 'Architecture'],
    },
    release: { group: 'Digital', language: 'en' },
    target: { volume: 1, chapter: '54', chapterRange: '001-012' },
    source: { ext: 'cbz' },
  },
  light_novel: {
    series: {
      english: 'Overlord',
      romaji: 'Overlord',
      year: 2012,
      publisher: 'Yen Press',
      author: 'Kugane Maruyama',
      groupPath: ['Engineering', 'Architecture'],
    },
    release: { group: 'Yen Press', language: 'en' },
    target: { volume: 14, chapter: '3', chapterRange: '001-012' },
    source: { ext: 'epub' },
  },
  ebook: {
    series: {
      english: 'Project Hail Mary',
      year: 2021,
      publisher: 'Ballantine Books',
      author: 'Andy Weir',
      groupPath: ['Engineering', 'Architecture'],
    },
    release: { group: null, language: 'en' },
    target: { volume: 1, chapter: '1', chapterRange: '001-012' },
    source: { ext: 'epub' },
  },
  audiobook: {
    series: {
      english: 'Project Hail Mary',
      year: 2021,
      publisher: 'Audible Studios',
      author: 'Andy Weir',
      groupPath: ['Engineering', 'Architecture'],
    },
    release: { group: null, language: 'en' },
    target: { volume: 1, chapter: '1', chapterRange: '001-012' },
    source: { ext: 'm4b' },
  },
};

/** The naming preview sample for a content type. */
export function namingSampleFor(
  contentType: ContentType,
  opts: { ungrouped?: boolean } = {},
): NamingContext {
  const s = SAMPLES[contentType];
  return opts.ungrouped ? { ...s, series: { ...s.series, groupPath: [] } } : s;
}
