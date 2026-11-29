import { normalize, tokenize, tokensExcludingQualifiers } from '@/server/parser/tokens';
import type { ParsedRelease } from '@/server/parser/release';
import type { SeriesRow } from '@/server/db/schema';
import type { ContentType } from '@/server/content-type';

/**
 * True when the release leads with a known sibling book title that is longer
 * than (and starts with) one of this title's candidates.
 */
function longerSiblingMatches(
  releaseCore: string[],
  titleCandidates: string[][],
  opts: { siblingTitles?: string[] } | undefined,
): boolean {
  for (const t of opts?.siblingTitles ?? []) {
    for (const sib of titleVariants(t)) {
      if (sib.length === 0) continue;
      const longer = titleCandidates.some((c) => c.length < sib.length && isPrefix(c, sib));
      if (longer && isPrefix(sib, releaseCore)) return true;
    }
  }
  return false;
}

// Book-like content types name releases with the title PLUS a subtitle, the
// author, the format and often the publisher — e.g.
// "Atomic.Habits.An.Easy.&.Proven.Way...by.James.Clear". Exact token-set
// equality can never match those, so for these we match by containment instead.
// Manga/comic keep strict equality, where "Berserk" must NOT match
// "Berserk of Gluttony".
const BOOK_CONTENT_TYPES: ReadonlySet<ContentType> = new Set<ContentType>([
  'ebook',
  'audiobook',
  'light_novel',
]);

/** Book-like types whose releases rarely carry the author. */
const AUTHOR_OPTIONAL: ReadonlySet<ContentType> = new Set<ContentType>([
  'audiobook',
  'light_novel',
]);

function parseExtraTerms(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function setEquals(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  for (const x of b) if (!setA.has(x)) return false;
  return true;
}

/** True when every token in `needles` is present in `haystack` (needles ⊆ haystack). */
function isSubset(needles: string[], haystack: Set<string>): boolean {
  return needles.length > 0 && needles.every((t) => haystack.has(t));
}

/** Drop a leading run of author tokens from the release's ordered tokens, so
 *  "E L James - Grey" → ["grey"] before the prefix check. */
function dropLeadingAuthor(releaseOrdered: string[], authorTokens: string[]): string[] {
  if (authorTokens.length === 0) return releaseOrdered;
  let i = 0;
  const authorSet = new Set(authorTokens);
  while (i < releaseOrdered.length && authorSet.has(releaseOrdered[i]!)) i++;
  return releaseOrdered.slice(i);
}

/** True when `needles` is an in-order prefix of `haystack` (haystack[0..k] === needles). */
function isPrefix(needles: string[], haystack: string[]): boolean {
  if (needles.length === 0 || needles.length > haystack.length) return false;
  for (let i = 0; i < needles.length; i++) if (haystack[i] !== needles[i]) return false;
  return true;
}

/**
 * Token variants for a title: the full title, plus a variant with parenthetical
 * / bracketed segments removed. A collection name in parens — e.g.
 * "The Fellowship of the Ring (Lord of the Rings)" — shouldn't force every
 * release to also contain "lord rings".
 */
function titleVariants(title: string): string[][] {
  const variants = [tokensExcludingQualifiers(tokenize(title))];
  const stripped = title
    .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length > 0 && stripped !== title) {
    variants.push(tokensExcludingQualifiers(tokenize(stripped)));
  }
  return variants;
}

/**
 * The separator text before each token of `core` in the clean title (`core`
 * is a subsequence of the title's tokens; dropped tokens count as separator).
 */
function separatorsBefore(cleanTitle: string, core: string[]): string[] {
  const text = normalize(cleanTitle);
  const out: string[] = [];
  let j = 0;
  let acc = '';
  let prevEnd = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const sep = text.slice(prevEnd, m.index);
    prevEnd = m.index + m[0].length;
    if (j < core.length && m[0] === core[j]) {
      out.push(acc + sep);
      acc = '';
      j++;
    } else {
      acc += sep + ' ';
    }
  }
  return out;
}

// After a single book's title, these may follow without a separator: the
// author run, "by", and format / edition words.
const AFTER_TITLE_OK: ReadonlySet<string> = new Set([
  'by',
  'book',
  'novel',
  'light',
  'ln',
  'audiobook',
  'audio',
  'edition',
  'editions',
  'illustrated',
  'anniversary',
  'unabridged',
  'abridged',
]);
// Ends a short publisher name that follows the title without a separator
// ("Overlord Yen Press", "Dune Penguin Books").
const PUBLISHER_END: ReadonlySet<string> = new Set(['press', 'books', 'publishing', 'publishers']);
// A separator that ends a title: colon, dash, brackets or parens.
const TITLE_END_SEP_RE = /[:\-\u2013\u2014([{]/;

// Scene names drop the colon before a subtitle ("Atomic.Habits.An.Easy.and.
// Proven.Way..."). A run of at least this many words before the author/end is
// read as such a subtitle; a sequel adds one or two words ("Dune Messiah").
const MIN_BARE_SUBTITLE_WORDS = 3;

/**
 * A single book matched by prefix: the token right after the title must start
 * a subtitle (separated by `:`, `-`, brackets, or a long bare subtitle), be the
 * author, or be a format/edition word. "Dune Messiah" is another book, not a
 * subtitle of "Dune".
 */
function endsTitle(
  core: string[],
  seps: string[],
  next: number,
  authorTokens: Set<string>,
): boolean {
  if (next >= core.length) return true;
  const tok = core[next]!;
  if (TITLE_END_SEP_RE.test(seps[next] ?? '')) return true;
  if (authorTokens.has(tok) || AFTER_TITLE_OK.has(tok)) return true;
  let words = 0;
  for (let i = next; i < core.length; i++) {
    if (authorTokens.has(core[i]!) || AFTER_TITLE_OK.has(core[i]!)) break;
    if (PUBLISHER_END.has(core[i]!) && words <= 2) return true;
    if (i > next && TITLE_END_SEP_RE.test(seps[i] ?? '')) break;
    words++;
  }
  return words >= MIN_BARE_SUBTITLE_WORDS;
}

export function titleMatches(
  parsed: ParsedRelease,
  series: SeriesRow,
  opts?: {
    requireAuthor?: boolean;
    /**
     * Titles of the other books in this title's book series. A release that
     * matches a longer one of them (e.g. "Dune Messiah" for "Dune") is that
     * book, not this one.
     */
    siblingTitles?: string[];
  },
): boolean {
  const releaseCore = tokensExcludingQualifiers(tokenize(parsed.cleanTitle));
  if (releaseCore.length === 0) return false;

  const titleCandidates: string[][] = [];
  if (series.titleEnglish) titleCandidates.push(...titleVariants(series.titleEnglish));
  if (series.titleRomaji) titleCandidates.push(...titleVariants(series.titleRomaji));
  if (series.titleNative) titleCandidates.push(...titleVariants(series.titleNative));

  const extraTermCandidates = parseExtraTerms(series.extraSearchTermsJson).map((term) =>
    tokensExcludingQualifiers(tokenize(term)),
  );
  const authorTokens = series.author ? tokensExcludingQualifiers(tokenize(series.author)) : [];

  // Book-like releases: match by prefix-anchoring so a short title like "Grey"
  // does NOT match "Fifty Shades of Grey Trilogy". The series title must LEAD
  // the release title (after any leading author run is dropped); subtitles after
  // it are fine, but a longer different book that merely *contains* the series
  // title is rejected. When the author is known, require it too — that guards
  // against same-title / different-author collisions without forcing an exact set.
  // Audiobooks and light novels are the exception: narrator-led audiobook names
  // and light novel uploads ("[Group] Overlord Light Novel Vol 1-14") routinely
  // drop the author, so requiring it starves the match. The title-prefix check
  // alone is enough signal there.
  if (BOOK_CONTENT_TYPES.has(series.contentType as ContentType)) {
    const releaseSet = new Set(releaseCore);
    // Callers that match against names which never carry the author (e.g. the
    // library-import scanner, whose filenames hold publisher/group tags but not
    // the author) opt out via { requireAuthor: false }; the release matcher keeps
    // the default (author required) to guard same-title/different-author clashes.
    const requireAuthor =
      (opts?.requireAuthor ?? true) && !AUTHOR_OPTIONAL.has(series.contentType as ContentType);
    const authorOk =
      !requireAuthor || authorTokens.length === 0 || isSubset(authorTokens, releaseSet);
    // A single book (at most one volume) must not swallow its sequels. The
    // word after the title is judged against the known author (and narrator),
    // so the rule needs the author; brackets and parens in the raw title count
    // as separators.
    // An unknown total counts as one book except for light novels, whose
    // volume totals are often missing from the provider.
    const oneBook =
      series.totalVolumes == null ? series.contentType !== 'light_novel' : series.totalVolumes <= 1;
    const singleBook = oneBook && authorTokens.length > 0;
    const authorSet = new Set([
      ...authorTokens,
      ...(series.narrator ? tokensExcludingQualifiers(tokenize(series.narrator)) : []),
    ]);
    const seps = singleBook
      ? separatorsBefore(parsed.rawTitle ?? parsed.cleanTitle, releaseCore)
      : [];
    const offset = (anchoredLen: number) => releaseCore.length - anchoredLen;
    if (authorOk && longerSiblingMatches(releaseCore, titleCandidates, opts)) {
      return false;
    }
    if (authorOk) {
      const anchored = dropLeadingAuthor(releaseCore, authorTokens);
      for (const c of titleCandidates) {
        if (singleBook) {
          if (
            isPrefix(c, anchored) &&
            endsTitle(releaseCore, seps, offset(anchored.length) + c.length, authorSet)
          ) {
            return true;
          }
          if (isPrefix(c, releaseCore) && endsTitle(releaseCore, seps, c.length, authorSet)) {
            return true;
          }
          continue;
        }
        // Prefix-anchored: the series title must lead the release title (subtitles
        // after it are fine); a longer different book that merely *contains* the
        // series title (e.g. "Fifty Shades of Grey" for series "Grey") is rejected.
        // Two checks, both load-bearing: `anchored` handles author-led releases
        // ("E L James - Grey"); the `releaseCore` fallback covers the case where
        // dropLeadingAuthor over-strips because a title token coincides with an
        // author-name token (author "James Clear", title "Clear Blue Sky" — "clear"
        // gets stripped from the front of anchored).
        if (isPrefix(c, anchored) || isPrefix(c, releaseCore)) return true;
      }
    }
    // Explicit user/alias search terms still match by containment.
    for (const c of extraTermCandidates) {
      if (isSubset(c, releaseSet)) return true;
    }
    return false;
  }

  // Manga/comic: strict set-equality. A "title + author" candidate is added so
  // scene book-style names (title PLUS author, no subtitle) still work without
  // loosening to bare containment.
  const candidates: string[][] = [...titleCandidates, ...extraTermCandidates];
  if (authorTokens.length > 0) {
    for (const t of titleCandidates) {
      candidates.push([...new Set([...t, ...authorTokens])]);
    }
  }

  for (const c of candidates) {
    if (c.length === 0) continue;
    if (setEquals(c, releaseCore)) return true;
  }
  return false;
}
