/**
 * Count labels shared by web and mobile so a number and its noun always agree
 * ("1 folder", "2 folders", "1 book series").
 */

/** Nouns whose plural is not "+s". "series" is the same in both numbers. */
const IRREGULAR: Record<string, string> = {
  series: 'series',
  'book series': 'book series',
};

/** `count(1, 'folder')` -> "1 folder", `count(2, 'folder')` -> "2 folders". */
export function count(n: number, singular: string, pluralForm?: string): string {
  if (n === 1) return `${n} ${singular}`;
  const lower = singular.toLowerCase();
  const plural =
    pluralForm ??
    (IRREGULAR[lower] !== undefined
      ? singular
      : singular === singular.toUpperCase() && /[A-Z]/.test(singular)
        ? `${singular}S`
        : `${singular}s`);
  return `${n} ${plural}`;
}

export interface LibraryContentCounts {
  /** Distinct book series that at least one of the titles belongs to. */
  bookSeries: number;
  /** Titles that are not part of any book series. */
  series: number;
}

/**
 * Count library titles the way the library grid shows them: every title that
 * belongs to a book series collapses into that one book series, so a group
 * holding a single book series reads "1 book series", never "1 series" next to
 * an empty series section.
 */
export function libraryContentCounts(
  seriesIds: Iterable<number>,
  bookSeriesOf: (seriesId: number) => number | undefined,
): LibraryContentCounts {
  const bookSeries = new Set<number>();
  let series = 0;
  for (const id of seriesIds) {
    const bs = bookSeriesOf(id);
    if (bs === undefined) series += 1;
    else bookSeries.add(bs);
  }
  return { bookSeries: bookSeries.size, series };
}

/**
 * "2 folders · 1 book series · 3 series". Zero parts are dropped; when
 * everything is zero the result is "0 series" so the line is never blank.
 * Pass `upper` for the mono uppercase eyebrows.
 */
export function formatLibraryCounts(
  parts: { folders?: number } & LibraryContentCounts,
  opts: { upper?: boolean } = {},
): string {
  const out: string[] = [];
  if (parts.folders) out.push(count(parts.folders, 'folder'));
  if (parts.bookSeries) out.push(count(parts.bookSeries, 'book series'));
  if (parts.series || out.length === 0) out.push(count(parts.series, 'series'));
  const s = out.join(' · ');
  return opts.upper ? s.toUpperCase() : s;
}
