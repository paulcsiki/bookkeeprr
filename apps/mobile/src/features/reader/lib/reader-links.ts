// What a link tapped in a book may do. Book content is untrusted: a link must
// never load another page into the reader's WebView (it would run with the
// reader's bridge, and online the reader's scoped token travels with its
// config). So the readers stop every navigation themselves and route links:
//
//   - a link inside the book (another chapter, a footnote) is a jump in the
//     reader;
//   - an http(s) link opens in the system browser after the user confirms the
//     address;
//   - anything else (data:, javascript:, file:, blob:, mailto:, app schemes)
//     does nothing.

import { spineEntryPath } from './offline-download';

/** An external link the user may open, or null when it must be refused. */
export function webLink(href: string): string | null {
  const m = /^\s*(https?):\/\/[^\s/?#]+[^\s]*$/i.exec(href);
  if (!m) return null;
  return href.trim();
}

/** Whether an href names its own scheme (`https:`, `data:`, `mailto:`, ...). */
export function hasScheme(href: string): boolean {
  return /^\s*[A-Za-z][A-Za-z0-9+.-]*:/.test(href);
}

export type BookLink =
  | { kind: 'web'; url: string }
  | { kind: 'internal'; spineIdx: number; fragment: string | null }
  | { kind: 'none' };

/**
 * Route an `<a href>` tapped in an EPUB chapter. `currentEntry` is the archive
 * entry of the chapter on screen; relative links resolve against its folder
 * and must name a spine item (a link to a non-spine document does nothing).
 */
export function routeEpubLink(
  href: string,
  currentEntry: string,
  spineEntries: readonly (string | null)[],
): BookLink {
  const raw = href.trim();
  if (hasScheme(raw)) {
    const url = webLink(raw);
    return url ? { kind: 'web', url } : { kind: 'none' };
  }
  if (raw.startsWith('//')) return { kind: 'none' };
  const hash = raw.indexOf('#');
  const pathPart = hash < 0 ? raw : raw.slice(0, hash);
  let fragment: string | null = null;
  if (hash >= 0) {
    try {
      fragment = decodeURIComponent(raw.slice(hash + 1)) || null;
    } catch {
      fragment = raw.slice(hash + 1) || null;
    }
  }
  const pathOnly = pathPart.split('?')[0] ?? '';
  let target: string | null;
  if (pathOnly === '') target = currentEntry;
  else if (pathOnly.startsWith('/')) target = spineEntryPath(undefined, pathOnly.slice(1));
  else {
    const slash = currentEntry.lastIndexOf('/');
    const dir = slash < 0 ? undefined : currentEntry.slice(0, slash);
    target = spineEntryPath(dir, pathOnly);
  }
  if (target === null) return { kind: 'none' };
  const spineIdx = spineEntries.indexOf(target);
  if (spineIdx < 0) return { kind: 'none' };
  return { kind: 'internal', spineIdx, fragment };
}

/** A URL without its fragment, for comparing page loads. */
export function withoutHash(url: string): string {
  const i = url.indexOf('#');
  return i < 0 ? url : url.slice(0, i);
}

/**
 * A URL in one canonical form: no fragment, every percent-escape decoded
 * (`%2F` and `%2f` alike), `.`/`..` path segments resolved, Unicode in NFC.
 * A WebView may report a page's URL with different escaping, hex case or
 * Unicode form than the string the app built (`'`, `(`, non-ASCII names).
 */
function canonicalUrl(url: string): string {
  const bare = withoutHash(url);
  const q = bare.indexOf('?');
  const path = q < 0 ? bare : bare.slice(0, q);
  const query = q < 0 ? '' : bare.slice(q);
  const m = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]*)(.*)$/.exec(path);
  const origin = m ? m[1]!.toLowerCase() : '';
  const rest = m ? m[2]! : path;
  const out: string[] = [];
  for (const seg of rest.split('/')) {
    if (seg === '.') continue;
    if (seg === '..') {
      if (out.length > 1) out.pop();
      continue;
    }
    out.push(seg);
  }
  const decode = (str: string) => {
    try {
      return decodeURIComponent(str);
    } catch {
      return str;
    }
  };
  return `${origin}${decode(out.join('/'))}${decode(query)}`.normalize('NFC');
}

/** Whether two URLs name the same document (see `canonicalUrl`). */
export function sameDocument(a: string, b: string): boolean {
  return canonicalUrl(a) === canonicalUrl(b);
}
