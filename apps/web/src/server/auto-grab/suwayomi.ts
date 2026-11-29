import type { SeriesRow, ReleaseRow } from '@/server/db/schema';

export type SuwayomiTargetChapter = {
  numberSort: number;
  volumeId: number | null;
  volumeNumber: number | null;
};

export type SuwayomiTargetsInput = {
  series: SeriesRow;
  chapters: SuwayomiTargetChapter[];
  ownedVolumeNumbers: Set<number>;
  ownedChapterNumbers: Set<number>;
  /** Volumes an eligible non-suwayomi release covers this cycle. */
  torrentCoveredVolumes: Set<number>;
  /** Chapter numbers an eligible non-suwayomi release covers this cycle. */
  torrentCoveredChapters: Set<number>;
  /** Chapter numbers with an active download (any client). */
  activeChapterNumbers: Set<number>;
  /**
   * `future` monitoring floor; defaults to `series.futureFloor`. A chapter
   * number on chapter series, a volume number on volume series.
   */
  futureFloor?: number | null;
};

/**
 * Chapter numbers (`numberSort`) the Suwayomi pass should fetch this cycle,
 * ascending. Torrents come first: anything an eligible torrent release covers
 * is left to the torrent path.
 *
 * - Chapter series: known chapters not owned, not torrent-covered, not active.
 * - Volume series: nothing when no chapter is mapped to a volume (the link was
 *   confirmed without switching to chapters). Otherwise (a) the chapters of
 *   unowned volumes no torrent covers, and (b) unmapped chapters numbered above
 *   the highest mapped chapter (not yet in a volume), both minus owned/active/
 *   torrent-covered chapters.
 * - `future` monitoring (a null floor yields nothing): chapter series keep
 *   chapters numbered above the floor. Volume series keep mapped chapters whose
 *   volume number is above the floor, and unmapped tail chapters only when the
 *   highest mapped volume is at or above the floor.
 */
export function suwayomiChapterTargets(input: SuwayomiTargetsInput): number[] {
  const {
    series,
    chapters,
    ownedVolumeNumbers,
    ownedChapterNumbers,
    torrentCoveredVolumes,
    torrentCoveredChapters,
    activeChapterNumbers,
  } = input;

  const skip = (n: number): boolean =>
    ownedChapterNumbers.has(n) || torrentCoveredChapters.has(n) || activeChapterNumbers.has(n);

  const mapped = chapters.filter((c) => c.volumeId !== null);
  let floor = -Infinity;
  if (series.monitoring === 'future') {
    const f = input.futureFloor !== undefined ? input.futureFloor : series.futureFloor;
    if (f === null || f === undefined) return [];
    floor = f;
  }

  const out = new Set<number>();
  if (series.granularity === 'chapter') {
    for (const c of chapters) {
      if (!skip(c.numberSort) && c.numberSort > floor) out.add(c.numberSort);
    }
    return [...out].sort((a, b) => a - b);
  }

  if (mapped.length === 0) return [];
  const maxMapped = Math.max(...mapped.map((c) => c.numberSort));
  // The floor of a volume series is a volume number, so it is compared with the
  // chapter's volume, never with its chapter number. Unmapped tail chapters are
  // new only when they sit beyond every known volume, i.e. the highest mapped
  // volume already reaches the floor.
  const mappedVolumeNumbers = mapped
    .map((c) => c.volumeNumber)
    .filter((v): v is number => v !== null);
  const maxMappedVolume = mappedVolumeNumbers.length ? Math.max(...mappedVolumeNumbers) : null;
  const tailAllowed = floor === -Infinity || (maxMappedVolume !== null && maxMappedVolume >= floor);

  for (const c of chapters) {
    const n = c.numberSort;
    if (skip(n)) continue;
    if (c.volumeId === null) {
      if (tailAllowed && n > maxMapped) out.add(n); // (b) not yet in a volume
      continue;
    }
    // (a) a chapter of an unowned volume no torrent covers. A mapped chapter
    // with no resolvable volume number can't be checked, so it is skipped.
    if (c.volumeNumber === null) continue;
    if (c.volumeNumber <= floor) continue;
    if (ownedVolumeNumbers.has(c.volumeNumber)) continue;
    if (torrentCoveredVolumes.has(c.volumeNumber)) continue;
    out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * The best-scored release per target chapter (newest upload breaks ties), at
 * most `limit` of them, lowest chapter numbers first. Targets with no release
 * are skipped.
 */
export function pickSuwayomiReleases(
  targets: number[],
  releases: ReleaseRow[],
  limit: number,
): ReleaseRow[] {
  if (limit <= 0) return [];
  const best = new Map<number, ReleaseRow>();
  for (const r of releases) {
    if (r.targetLow === null) continue;
    const cur = best.get(r.targetLow);
    if (
      !cur ||
      (r.score ?? 0) > (cur.score ?? 0) ||
      ((r.score ?? 0) === (cur.score ?? 0) && r.publishedAt.getTime() > cur.publishedAt.getTime())
    ) {
      best.set(r.targetLow, r);
    }
  }
  const picks: ReleaseRow[] = [];
  for (const n of [...targets].sort((a, b) => a - b)) {
    if (picks.length >= limit) break;
    const r = best.get(n);
    if (r) picks.push(r);
  }
  return picks;
}
