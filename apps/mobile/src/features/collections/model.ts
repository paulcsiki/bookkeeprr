// Pure helpers for collection (book series) management: content-type mapping,
// copy, candidate facts, edit patches and error text. No React, no network.
import { ApiError } from '@/api/client';
import type { ContentType } from '@/api/schemas';
import type {
  BookSeriesCandidateType,
  BookSeriesContentTypeValue,
} from '@/api/schemas/book-series';

/** The 403 copy for every collection write (members cannot change collections). */
export const ADMIN_ONLY = 'Only admins can change collections';

/**
 * The collection content type for a title, or null when the type has no
 * collections (manga, comics, light novels never see any collection UI).
 */
export function collectionTypeOf(ct: ContentType): BookSeriesContentTypeValue | null {
  if (ct === 'ebook') return 'ebook';
  if (ct === 'audio') return 'audiobook';
  return null;
}

/** The app's short content type for a collection type (pills, covers). */
export function appTypeOf(ct: BookSeriesContentTypeValue): 'ebook' | 'audio' {
  return ct === 'audiobook' ? 'audio' : 'ebook';
}

/** "book" / "audiobook", pluralised by `n`. */
export function bookNoun(ct: BookSeriesContentTypeValue, n: number): string {
  const one = ct === 'audiobook' ? 'audiobook' : 'book';
  return n === 1 ? one : `${one}s`;
}

/** Provider display names for the solid source badge. */
export const SOURCE_LABEL: Record<string, string> = {
  manual: 'Manual',
  openlibrary: 'Open Library',
  googlebooks: 'Google Books',
  itunes: 'iTunes',
  audible: 'Audible',
};

/**
 * The mono facts line under a candidate: "12 books · matches 4 of 5". The
 * match count only shows when the candidates came from a selection
 * (`selected` > 0); query results match nothing by definition.
 */
export function candidateFacts(c: BookSeriesCandidateType, selected: number): string {
  const total = c.totalBooks ?? c.entries.length;
  const parts: string[] = [];
  if (total > 0) parts.push(`${total} ${bookNoun(c.contentType, total)}`);
  if (selected > 0) parts.push(`matches ${c.matchedSeriesIds.length} of ${selected}`);
  return parts.join(' · ');
}

/** Lower-case, punctuation-free title for loose title matching. */
export function normTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * The reading position a title would get from a catalogue: the entry whose
 * title matches. Null when nothing matches (the server may still resolve one
 * by ISBN / ASIN; the preview says "no position match" then).
 */
export function positionFor(
  title: string,
  entries: readonly { title: string; position: number | null }[],
): number | null {
  const n = normTitle(title);
  if (!n) return null;
  const hit = entries.find((e) => normTitle(e.title) === n);
  return hit?.position ?? null;
}

export type CollectionEdit = { name: string; description: string; coverUrl: string };

/** Only the fields the admin changed (PATCH never clobbers the rest). */
export function editPatch(
  base: CollectionEdit,
  v: CollectionEdit,
): { name?: string; description?: string | null; coverUrl?: string | null } {
  const p: { name?: string; description?: string | null; coverUrl?: string | null } = {};
  if (v.name.trim() !== base.name.trim() && v.name.trim() !== '') p.name = v.name.trim();
  if (v.description.trim() !== base.description.trim()) {
    p.description = v.description.trim() === '' ? null : v.description.trim();
  }
  if (v.coverUrl.trim() !== base.coverUrl.trim()) {
    p.coverUrl = v.coverUrl.trim() === '' ? null : v.coverUrl.trim();
  }
  return p;
}

/** A cover URL the server will accept (empty clears it). */
export function validCoverUrl(s: string): boolean {
  const v = s.trim();
  return v === '' || /^https?:\/\/\S+$/i.test(v);
}

/** Parse the Position field: blank is "no position", otherwise a number. */
export function parsePosition(s: string): number | null | 'invalid' {
  const v = s.trim();
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 'invalid';
}

/**
 * The collection that already holds a provider identity, from a match 409
 * (`{ error, existingBookSeriesId }`); null for any other error.
 */
export function identityConflictId(err: unknown): number | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const id = (err.body as { existingBookSeriesId?: unknown } | null)?.existingBookSeriesId;
  return typeof id === 'number' ? id : null;
}

/** Whether an error is the admin-only 403 (never a sign-out). */
export function isForbidden(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403;
}

/**
 * Plain copy for a failed collection request: the admin-only line for 403,
 * the server's `message ?? error` for other 4xx (not 400), else the fallback.
 */
export function collectionErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return ADMIN_ONLY;
    if (err.status === 0) return 'Couldn’t reach the server.';
    const b = (err.body && typeof err.body === 'object' ? err.body : {}) as {
      error?: unknown;
      message?: unknown;
    };
    const msg = typeof b.message === 'string' ? b.message : '';
    const error = typeof b.error === 'string' ? b.error : '';
    // A 400 carries a raw validation dump: not worth showing.
    if (err.status > 400 && err.status < 500 && (msg || error)) return msg || error;
  }
  return fallback;
}
