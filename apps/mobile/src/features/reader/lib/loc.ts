/**
 * Pure locator helpers: reopen a manifest at a 0..1 position (handoff Jump,
 * Start over) and read the EPUB resume seed safely. No React. The position
 * mapping mirrors the web reader's `manifestAtPosition` (`lib/loc.ts`).
 */
import type { ReaderLocator, ReaderManifest, ReaderProgress } from '@/api/schemas';
import { audioSec, positionToPage } from './position';

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
}

/** A copy of `manifest` whose progress seeds the player at `position`. */
export function manifestAtPosition(manifest: ReaderManifest, position: number): ReaderManifest {
  const p = clamp01(position);
  let locator: ReaderLocator;
  if (manifest.reader === 'audio') {
    locator = { sec: audioSec(p, manifest.totalSec ?? 0) };
  } else if (manifest.format === 'mobi' || manifest.format === 'azw3') {
    locator = { frac: p };
  } else if (manifest.reader === 'text' && manifest.format !== 'pdf') {
    const count = Math.max(1, manifest.spine?.length ?? 1);
    locator = { spineIdx: Math.min(count - 1, Math.floor(p * count)), pageInItem: 0 };
  } else {
    locator = { page: positionToPage(p, Math.max(1, manifest.pageCount ?? 1)) };
  }
  return {
    ...manifest,
    progress: {
      ...manifest.progress,
      position: p,
      locator,
      finished: false,
      restartedFromFinish: false,
    },
  };
}

/** Position at/above which the server marks a readable finished. */
export const FINISH_THRESHOLD = 0.999;

/**
 * The progress a reopened manifest would carry after committing `position`,
 * mirroring the server's manifest rule: a finished readable reopens at the
 * beginning with `restartedFromFinish` ("Read again" starts over, with the
 * restart toast); anything else resumes where it was left.
 */
export function progressAfterCommit(
  old: ReaderProgress,
  position: number,
  locator: ReaderLocator,
): ReaderProgress {
  if (position >= FINISH_THRESHOLD) {
    return { ...old, position: 0, locator: null, finished: true, restartedFromFinish: true };
  }
  return { ...old, position, locator, finished: false, restartedFromFinish: false };
}

/**
 * Where an EPUB opens: the spine item and the integer page within it.
 *
 * `pageInItem` is an integer page index, but the web scroll mode may store a
 * fractional value next to `scrollFrac`; it is floored here and `scrollFrac`
 * ignored, so a web locator never puts a fraction into the mobile page index.
 * Without an EPUB locator the 0..1 position picks the spine item.
 */
export function epubSeed(
  locator: ReaderLocator | undefined,
  position: number,
  spineCount: number,
): { spineIdx: number; pageInItem: number } {
  const count = Math.max(1, spineCount);
  if (locator && 'spineIdx' in locator) {
    const idx = Number.isFinite(locator.spineIdx) ? Math.floor(locator.spineIdx) : 0;
    const page = Number.isFinite(locator.pageInItem) ? Math.floor(locator.pageInItem) : 0;
    return { spineIdx: Math.min(Math.max(0, idx), count - 1), pageInItem: Math.max(0, page) };
  }
  return { spineIdx: Math.min(count - 1, Math.floor(clamp01(position) * count)), pageInItem: 0 };
}

/** The EPUB locator mobile writes: integers only, never `scrollFrac`. */
export function epubLocator(spineIdx: number, pageInItem: number): ReaderLocator {
  return {
    spineIdx: Math.max(0, Math.floor(spineIdx)),
    pageInItem: Math.max(0, Math.floor(pageInItem)),
  };
}
