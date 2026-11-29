// Script blocking for offline EPUB documents.
//
// Online, the resource route sends `content-security-policy: script-src 'none'`
// with every book document. A copy loaded from `file://` has no headers, so at
// download time every document that can become the reader's top-level page
// gets the same policy as a `<meta http-equiv>` placed as the FIRST child of
// its real `<head>`:
//
//   - The prolog (XML declaration, comments, processing instructions, the
//     doctype) is skipped token by token the way the document's own parser
//     reads it (HTML and XML end comments and declarations differently), so a
//     `<!-- <head> -->` in front of the real head can't capture the meta.
//   - XHTML must be what it claims: an `html` root in the XHTML namespace, a
//     head that doesn't redeclare it, and no DTD internal subset (entities
//     and default attributes could change what the tags mean).
//   - A self-closing `<head/>` is opened up; a missing head is created.
//   - The bytes are patched, not a UTF-8 decoding of them: ASCII-compatible
//     encodings (UTF-8, Latin-1, Windows-125x, Shift_JIS, ...) are edited as
//     one char per byte, UTF-16 (BOM or sniffed) as code units, so nothing
//     else in the file changes.
//   - An SVG spine item can't carry an HTML meta, so the reader shows it
//     through a generated XHTML page that embeds it as an `<img>` (an image
//     never runs scripts). Its path is `svgWrapperPath(entry)`.
//
// A document with no anchor for the meta is refused (`null`), and the caller
// refuses the book rather than keep an unprotected page.

/** The policy the server's resource route sends, as a meta tag. */
export const EPUB_CSP_META =
  '<meta http-equiv="Content-Security-Policy" ' +
  "content=\"script-src 'none'; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'\"/>";

const WS = /[\t\n\f\r ]/;

export type DocKind = 'html' | 'xml';

/**
 * Index past one comment / PI / CDATA / doctype at `i` as the given parser
 * reads it, `i` itself when there is none there, or -1 when it doesn't end.
 * HTML: `<!-->` and `<!--->` are whole comments and `--!>` also ends one;
 * `<?...>`, `<![CDATA[...>` and the doctype end at the first `>`. XML: the
 * usual terminators, and a doctype with an internal subset is refused (it can
 * declare entities and default attributes that change what the tags mean).
 */
function skipMarkupDecl(text: string, i: number, kind: DocKind): number {
  if (text.startsWith('<!--', i)) {
    if (kind === 'html') {
      if (text.startsWith('<!-->', i)) return i + 5;
      if (text.startsWith('<!--->', i)) return i + 6;
      const a = text.indexOf('-->', i + 4);
      const b = text.indexOf('--!>', i + 4);
      if (a < 0 && b < 0) return -1;
      if (b >= 0 && (a < 0 || b < a)) return b + 4;
      return a + 3;
    }
    const end = text.indexOf('-->', i + 4);
    return end < 0 ? -1 : end + 3;
  }
  if (text.startsWith('<?', i) || text.startsWith('<!', i)) {
    if (kind === 'html') {
      const end = text.indexOf('>', i + 2);
      return end < 0 ? -1 : end + 1;
    }
    if (text.startsWith('<?', i)) {
      const end = text.indexOf('?>', i + 2);
      return end < 0 ? -1 : end + 2;
    }
    if (text.startsWith('<![CDATA[', i)) {
      const end = text.indexOf(']]>', i + 9);
      return end < 0 ? -1 : end + 3;
    }
    // XML doctype: quotes may hold '>'; an internal subset is refused.
    let quote: string | null = null;
    for (let j = i + 2; j < text.length; j++) {
      const c = text[j]!;
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '[') return -1;
      else if (c === '>') return j + 1;
    }
    return -1;
  }
  return i;
}

/** Index past whitespace and markup declarations, or -1. */
function skipMisc(text: string, from: number, kind: DocKind): number {
  let i = from;
  for (;;) {
    while (i < text.length && WS.test(text[i]!)) i++;
    const next = skipMarkupDecl(text, i, kind);
    if (next < 0) return -1;
    if (next === i) return i;
    i = next;
  }
}

/** The end of a start tag beginning at `from` (index past '>'), honoring quotes. */
function tagEnd(text: string, from: number): { end: number; selfClosing: boolean } | null {
  let quote: string | null = null;
  for (let j = from + 1; j < text.length; j++) {
    const c = text[j]!;
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return { end: j + 1, selfClosing: text[j - 1] === '/' };
  }
  return null;
}

/** A start tag `<name` at `i` (HTML: any case; XML: exactly lowercase, no prefix). */
function isTag(text: string, i: number, name: string, kind: DocKind): boolean {
  const head = text.slice(i, i + name.length + 2);
  const re = new RegExp(`^<${name}(?=[\\t\\n\\f\\r /> ])`, kind === 'html' ? 'i' : '');
  return re.test(head);
}

const XHTML_NS = /\sxmlns\s*=\s*(["'])http:\/\/www\.w3\.org\/1999\/xhtml\1/;
const ANY_XMLNS = /\sxmlns\s*=/;

function bomLength(text: string): number {
  if (text.startsWith('﻿')) return 1;
  if (text.startsWith('ï»¿')) return 3; // a UTF-8 BOM edited as bytes
  return 0;
}

/** What a book document's root element is, after its prolog (XML rules). */
export function documentRoot(text: string): 'html' | 'svg' | 'other' {
  const i = skipMisc(text, bomLength(text), 'xml');
  if (i < 0) return 'other';
  if (isTag(text, i, 'html', 'xml')) return 'html';
  if (/^<(?:[A-Za-z_][\w.-]*:)?svg(?=[\t\n\f\r />])/.test(text.slice(i, i + 64))) return 'svg';
  return 'other';
}

/**
 * Insert `EPUB_CSP_META` as the first child of the document's real `<head>`.
 * `kind` 'html' (a `.html`/`.htm` file, parsed as HTML) may have no `<html>`
 * element: the meta then goes right after the prolog, which the HTML parser
 * puts into the head. 'xml' (XHTML) needs an `<html>` root in the XHTML
 * namespace and a head that doesn't redeclare it. Idempotent. Returns null
 * when there is no safe anchor.
 */
export function insertEpubCsp(text: string, kind: DocKind = 'xml'): string | null {
  const i = skipMisc(text, bomLength(text), kind);
  if (i < 0) return null;
  if (!isTag(text, i, 'html', kind)) {
    if (kind !== 'html') return null;
    if (/^<svg/i.test(text.slice(i, i + 4))) return null;
    if (text.startsWith(EPUB_CSP_META, i)) return text;
    return text.slice(0, i) + EPUB_CSP_META + text.slice(i);
  }
  const root = tagEnd(text, i);
  if (!root || root.selfClosing) return null;
  if (kind === 'xml' && !XHTML_NS.test(text.slice(i, root.end))) return null;
  // The head is the first element after <html> (comments and PIs may sit between).
  const j = skipMisc(text, root.end, kind);
  if (j < 0) return null;
  if (isTag(text, j, 'head', kind)) {
    const t = tagEnd(text, j);
    if (!t) return null;
    if (kind === 'xml' && ANY_XMLNS.test(text.slice(j, t.end))) return null;
    if (t.selfClosing) {
      const open = `${text.slice(j, t.end - 2).replace(/\s+$/, '')}>`;
      return `${text.slice(0, j)}${open}${EPUB_CSP_META}</head>${text.slice(t.end)}`;
    }
    if (text.startsWith(EPUB_CSP_META, t.end)) return text;
    return text.slice(0, t.end) + EPUB_CSP_META + text.slice(t.end);
  }
  return `${text.slice(0, j)}<head>${EPUB_CSP_META}</head>${text.slice(j)}`;
}

// ---------------------------------------------------------------------------
// Bytes: base64 <-> a "binary string" (one char per byte), and UTF-16.
// ---------------------------------------------------------------------------

type Utf16 = 'le' | 'be' | null;

function utf16Of(bin: string): { endian: Utf16; bom: boolean } {
  const b0 = bin.charCodeAt(0);
  const b1 = bin.charCodeAt(1);
  if (b0 === 0xff && b1 === 0xfe) return { endian: 'le', bom: true };
  if (b0 === 0xfe && b1 === 0xff) return { endian: 'be', bom: true };
  // No BOM: '<' (or whitespace) next to a NUL byte.
  if (bin.length >= 4 && b0 !== 0 && b1 === 0 && bin.charCodeAt(3) === 0) {
    return { endian: 'le', bom: false };
  }
  if (bin.length >= 4 && b0 === 0 && b1 !== 0 && bin.charCodeAt(2) === 0) {
    return { endian: 'be', bom: false };
  }
  return { endian: null, bom: false };
}

function decodeUtf16(bin: string, endian: 'le' | 'be', skip: number): string {
  let out = '';
  for (let i = skip; i + 1 < bin.length; i += 2) {
    const a = bin.charCodeAt(i);
    const b = bin.charCodeAt(i + 1);
    out += String.fromCharCode(endian === 'le' ? a | (b << 8) : (a << 8) | b);
  }
  return out;
}

function encodeUtf16(text: string, endian: 'le' | 'be', bom: boolean): string {
  let out = bom ? (endian === 'le' ? '\xff\xfe' : '\xfe\xff') : '';
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out +=
      endian === 'le'
        ? String.fromCharCode(c & 0xff, c >> 8)
        : String.fromCharCode(c >> 8, c & 0xff);
  }
  return out;
}

/** A book document's text for sniffing (UTF-16 decoded; else one char per byte). */
export function documentText(b64: string): string {
  const bin = atob(b64);
  const { endian, bom } = utf16Of(bin);
  return endian ? decodeUtf16(bin, endian, bom ? 2 : 0) : bin;
}

/**
 * Patch a document given as base64 (its exact bytes); returns the new base64,
 * the same base64 when it already carries the meta, or null when it can't be
 * protected.
 */
export function patchDocumentBase64(b64: string, kind: DocKind): string | null {
  const bin = atob(b64);
  const { endian, bom } = utf16Of(bin);
  if (endian) {
    const text = decodeUtf16(bin, endian, bom ? 2 : 0);
    const next = insertEpubCsp(text, kind);
    if (next === null) return null;
    return next === text ? b64 : btoa(encodeUtf16(next, endian, bom));
  }
  const next = insertEpubCsp(bin, kind);
  if (next === null) return null;
  return next === bin ? b64 : btoa(next);
}

/**
 * Spine items that are images (SVG or raster): the reader shows them through
 * a wrapper page as an `<img>` (an image never runs scripts).
 */
export const IMAGE_PAGE = /\.(svg|jpe?g|png|gif|webp|avif|bmp)$/i;

/** The XHTML page the reader shows for an image spine item (next to it). */
export function svgWrapperPath(entryPath: string): string {
  return `${entryPath}.bk.xhtml`;
}

/** The wrapper page: the CSP meta and the SVG as an image (no scripts). */
export function svgWrapperXhtml(entryPath: string): string {
  const name = entryPath.slice(entryPath.lastIndexOf('/') + 1);
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<html xmlns="http://www.w3.org/1999/xhtml"><head>' +
    EPUB_CSP_META +
    '<style>html,body{margin:0}img{display:block;max-width:100%;height:auto;margin:0 auto}</style>' +
    `</head><body><img src="${encodeURIComponent(name)}" alt=""/></body></html>`
  );
}

/**
 * The page saved in place of a spine document that can't be protected (no
 * anchor for the meta, an image, an empty file): offline it says so; online
 * the reader loads the real page from the server instead.
 */
export function epubPlaceholderXhtml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<html xmlns="http://www.w3.org/1999/xhtml"><head>' +
    EPUB_CSP_META +
    '<title>Not saved offline</title></head><body>' +
    '<p>This page couldn\u2019t be prepared for offline reading. ' +
    'It loads from the server when you\u2019re online.</p></body></html>'
  );
}
