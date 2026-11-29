import { basename, dirname, extname } from 'node:path';

/**
 * The track or part number a file name carries: leading digits ("01.mp3",
 * "12 - Chapter.mp3", "Track 02.mp3" via the trailing form) or a trailing
 * number after a separator ("Title - 03.mp3"). Null when the name has none
 * (a "Title (1).mp3" suffix is a collision counter, not a track).
 */
export function trackNumber(path: string): number | null {
  const stem = basename(path, extname(path)).trim();
  const lead = /^(\d+)(?:\D|$)/.exec(stem);
  if (lead) return Number(lead[1]);
  const trail = /(?:^|[\s._-])(\d+)$/.exec(stem);
  return trail ? Number(trail[1]) : null;
}

const natural = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });

/**
 * Playback order of an audiobook's files: directory (disc) first, then the
 * track number (an unnumbered name counts as track 0), else natural path order.
 */
export function compareTracks(a: { path: string }, b: { path: string }): number {
  const dir = natural(dirname(a.path), dirname(b.path));
  if (dir !== 0) return dir;
  const na = trackNumber(a.path);
  const nb = trackNumber(b.path);
  if (na !== null && nb !== null && na !== nb) return na - nb;
  // An unnumbered name ("Title.mp3") plays before numbered siblings, as track 0.
  if ((na === null) !== (nb === null)) return na === null ? -1 : 1;
  return natural(a.path, b.path);
}
