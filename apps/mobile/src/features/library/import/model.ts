import type {
  ContentType,
  ImportAdoptRow,
  ImportCandidate,
  ImportContentType,
  ImportMatchedItem,
} from '@/api/schemas';

// Pure rules of the library import screen (mirror the web grid): row state,
// which rows can be imported, the request body, and the skip-reason copy.

/** The app's short content-type name for an API one. */
export function importTypeToApp(t: ImportContentType): ContentType {
  return t === 'light_novel' ? 'novel' : t === 'audiobook' ? 'audio' : t;
}

export const IMPORT_TYPES: ImportContentType[] = [
  'manga',
  'comic',
  'light_novel',
  'ebook',
  'audiobook',
];

/** Per-row choices the admin can change before importing. */
export interface ImportRowState {
  monitor: boolean;
  contentType: ImportContentType;
  qualityProfileId: number | null;
  chosenMatch: ImportCandidate | null;
}

export function seedRow(item: ImportMatchedItem, defaultProfileId: number | null): ImportRowState {
  return {
    monitor: true,
    contentType: item.contentType,
    qualityProfileId: defaultProfileId,
    chosenMatch: item.best,
  };
}

/**
 * A checked row can be imported when it adopts into a series already in the
 * library, or has a chosen metadata match.
 */
export function isImportable(item: ImportMatchedItem, state: ImportRowState): boolean {
  return item.existingSeries != null || state.chosenMatch !== null;
}

/** Why a checked row cannot be imported yet (null when it can). */
export function blockedReason(item: ImportMatchedItem, state: ImportRowState): string | null {
  if (isImportable(item, state)) return null;
  const t = state.contentType;
  return t === 'manga'
    ? 'Pick an AniList match'
    : t === 'comic'
      ? 'Pick a ComicVine or AniList match'
      : 'Pick a match';
}

/**
 * Body rows of `POST /api/library/import`. `scanRoot` is sent only for a
 * typed folder (mirroring starts there; the default is the type's library
 * folder), `structure` only mirrors when switched on.
 */
export function buildAdoptRows(
  rows: { item: ImportMatchedItem; state: ImportRowState }[],
  opts: {
    groupId: number | null;
    mirror: boolean;
    scanRoot: string | null;
    /** Used for a row without its own profile; the caller has checked profiles loaded. */
    defaultProfileId: number;
  },
): ImportAdoptRow[] {
  return rows.map(({ item, state }) => ({
    item: {
      path: item.path,
      detectedTitle: item.detectedTitle,
      contentType: state.contentType,
      files: item.files,
      sizeBytes: item.sizeBytes,
    },
    match: item.existingSeries ? null : state.chosenMatch,
    existingSeries: item.existingSeries ?? null,
    monitor: state.monitor,
    qualityProfileId: state.qualityProfileId ?? opts.defaultProfileId,
    groupId: opts.groupId,
    structure: opts.mirror ? 'mirror' : 'flat',
    ...(opts.scanRoot !== null ? { scanRoot: opts.scanRoot } : {}),
  }));
}

/** Result copy: "Imported 3 files across 2 series". */
export function importedLine(imported: number, series: number): string {
  return `Imported ${imported} ${imported === 1 ? 'file' : 'files'} across ${series} series`;
}

/** Skipped rows as lines: "<last path part>: <reason>", at most `limit`. */
export function skippedLines(skipped: { path: string; reason: string }[], limit = 5): string {
  return skipped
    .slice(0, limit)
    .map((s) => `${s.path.split('/').pop() ?? s.path}: ${s.reason}`)
    .join('\n');
}

/** "3 files, 1.2 GB" style facts for a row. */
export function itemFacts(item: { files: string[]; sizeBytes: number }): string {
  const n = item.files.length;
  const mb = item.sizeBytes / (1024 * 1024);
  const size = mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
  return `${n} ${n === 1 ? 'file' : 'files'} · ${size}`;
}

/** Short provider label next to a match. */
export const SOURCE_SHORT: Record<string, string> = {
  openlibrary: 'OL',
  googlebooks: 'GB',
  itunes: 'iT',
  anilist: 'AL',
  comicvine: 'CV',
};

/** Candidates for a row: best, alternatives, then search hits, deduped by source id. */
export function mergeCandidates(
  item: ImportMatchedItem,
  searched: ImportCandidate[] | undefined,
): ImportCandidate[] {
  const seen = new Set<string>();
  const out: ImportCandidate[] = [];
  for (const c of [...(item.best ? [item.best] : []), ...item.alternatives, ...(searched ?? [])]) {
    const k = `${c.source}:${c.sourceId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}
