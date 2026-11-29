/**
 * The zip entry name an EPUB href points at: the href (an OPF-relative URL)
 * joined to `baseDir`, each href segment percent-decoded (`ch%201.xhtml` names
 * the entry `ch 1.xhtml`), `.` and `..` resolved. A segment that is malformed
 * or decodes to a slash is kept as written. Shared by the server's EPUB parser
 * and the web reader so both name the same entry the resource route serves.
 */
export function epubEntryPath(baseDir: string | undefined, href: string): string {
  const parts: string[] = [];
  const push = (seg: string): void => {
    if (seg === '' || seg === '.') return;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  };
  if (baseDir) for (const seg of baseDir.split('/')) push(seg);
  for (const seg of href.split('/')) {
    let decoded = seg;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      decoded = seg;
    }
    push(decoded.includes('/') ? seg : decoded);
  }
  return parts.join('/');
}

/** Decode the XML entities an attribute value may carry (`&amp;`, `&#39;`, `&#x20;`, ...). */
export function decodeXmlAttr(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    const code = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}
