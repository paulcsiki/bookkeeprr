/**
 * Pure helpers for the reader's Contents tab over the server-extracted book
 * TOC (`manifest.toc`). EPUB entries target a spine index, PDF entries a
 * 1-based page. No React. Ported from the web reader (`lib/toc.ts`).
 */
import type { ReaderManifest, TocEntry } from '@/api/schemas';

/** A TOC entry the reader can navigate to, with its 0-based target. */
export type NavTocEntry = {
  label: string;
  depth: number;
  /** EPUB: spine index. PDF: 0-based page index. */
  target: number;
};

/**
 * The navigable entries of a manifest's TOC for its format: EPUB entries with
 * a resolved `spineIdx`, PDF entries with a `page` (converted to 0-based).
 * Entries without a target are dropped.
 */
export function navigableToc(manifest: Pick<ReaderManifest, 'format' | 'toc'>): NavTocEntry[] {
  const out: NavTocEntry[] = [];
  for (const t of manifest.toc ?? ([] as TocEntry[])) {
    const depth = Math.max(0, Math.floor(t.depth ?? 0));
    if (manifest.format === 'pdf') {
      if (t.page !== undefined) {
        out.push({ label: t.label, depth, target: Math.max(0, t.page - 1) });
      }
    } else if (t.spineIdx !== undefined) {
      out.push({ label: t.label, depth, target: t.spineIdx });
    }
  }
  return out;
}

/**
 * Index of the entry the reader is "in": the last entry whose target is at or
 * before `current`. -1 before the first entry.
 */
export function currentTocIndex(entries: { target: number }[], current: number): number {
  let found = -1;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]!.target <= current) found = i;
  }
  return found;
}
