import {
  EPUB_CSP_META,
  documentRoot,
  insertEpubCsp,
  patchDocumentBase64,
  svgWrapperPath,
  svgWrapperXhtml,
} from '@/features/reader/lib/epub-csp';

const M = EPUB_CSP_META;
const XHTML = 'xmlns="http://www.w3.org/1999/xhtml"';

describe('insertEpubCsp (XHTML)', () => {
  it('puts the meta first in the real <head>, once', () => {
    const doc = `<?xml version="1.0"?><!DOCTYPE html><html ${XHTML}><head><title>t</title></head><body/></html>`;
    const once = insertEpubCsp(doc)!;
    expect(once).toBe(doc.replace('<head>', `<head>${M}`));
    expect(insertEpubCsp(once)).toBe(once);
  });

  it('a <head> inside a comment, PI or CDATA before the real one cannot capture it', () => {
    for (const spoof of ['<!-- <head> -->', '<?pi <head> ?>', '<![CDATA[<head>]]>']) {
      const doc = `<?xml version="1.0"?>${spoof}<html ${XHTML}><head><title>t</title></head></html>`;
      const out = insertEpubCsp(doc)!;
      const real = `<html ${XHTML}><head>`;
      expect(out.indexOf(M)).toBe(out.indexOf(real) + real.length);
      expect(out.split(M)).toHaveLength(2);
      expect(out.startsWith(`<?xml version="1.0"?>${spoof}`)).toBe(true);
    }
  });

  it('opens a self-closing <head/> and creates a missing head', () => {
    expect(insertEpubCsp(`<html ${XHTML}><head/><body/></html>`)).toBe(
      `<html ${XHTML}><head>${M}</head><body/></html>`,
    );
    expect(insertEpubCsp(`<html ${XHTML}>\n  <!-- c --><body/></html>`)).toBe(
      `<html ${XHTML}>\n  <!-- c --><head>${M}</head><body/></html>`,
    );
  });

  it('refuses XHTML that is not what it claims', () => {
    // no XHTML namespace on the root
    expect(insertEpubCsp('<html><head/></html>')).toBeNull();
    // a head redeclaring the namespace (the meta would not be an HTML meta)
    expect(insertEpubCsp(`<html ${XHTML}><head xmlns="urn:x"/></html>`)).toBeNull();
    // a DTD internal subset (entities / default attributes)
    expect(
      insertEpubCsp(`<!DOCTYPE html [<!ENTITY e "x">]><html ${XHTML}><head/></html>`),
    ).toBeNull();
    // upper-case names are not XHTML elements
    expect(insertEpubCsp(`<HTML ${XHTML}><HEAD/></HTML>`)).toBeNull();
    // no root to anchor on
    expect(insertEpubCsp('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBeNull();
    expect(insertEpubCsp('<!-- never closed')).toBeNull();
  });
});

describe('insertEpubCsp (HTML)', () => {
  it('follows the HTML parser, not XML, for comments and declarations', () => {
    // <!--> is a whole comment in HTML: the head right after it is real.
    const a = '<!--><html><head><title>t</title></head><body><!-- --><html><head></head>';
    expect(insertEpubCsp(a, 'html')!.indexOf(M)).toBe(a.indexOf('<head>') + 6);
    // <?...> ends at the first '>' in HTML.
    const b = '<?a><html><head></head><body>?><html><head>';
    expect(insertEpubCsp(b, 'html')!.indexOf(M)).toBe(b.indexOf('<head>') + 6);
    // --!> also ends a comment in HTML.
    const c = '<!-- x --!><HTML><HEAD></HEAD>';
    expect(insertEpubCsp(c, 'html')!.indexOf(M)).toBe(c.indexOf('<HEAD>') + 6);
  });

  it('without an <html> element the meta goes right after the prolog', () => {
    expect(insertEpubCsp('<!DOCTYPE html><title>x</title><p>y', 'html')).toBe(
      `<!DOCTYPE html>${M}<title>x</title><p>y`,
    );
  });
});

describe('patchDocumentBase64', () => {
  const b64 = (bin: string) => btoa(bin);
  const doc = `<html ${XHTML}><head><title>café</title></head></html>`;

  it('patches ASCII-compatible bytes without re-encoding anything else', () => {
    // Latin-1 bytes (é = 0xE9) and a UTF-8 BOM survive untouched.
    const latin1 = doc;
    const out = atob(patchDocumentBase64(b64(latin1), 'xml')!);
    expect(out).toBe(latin1.replace('<head>', `<head>${M}`));
    const bom = `ï»¿${doc}`;
    expect(atob(patchDocumentBase64(b64(bom), 'xml')!).startsWith(`ï»¿<html`)).toBe(true);
  });

  it.each(['le', 'be'] as const)('patches UTF-16 %s (with BOM) as UTF-16', (endian) => {
    const enc = (t: string) =>
      (endian === 'le' ? '\xff\xfe' : '\xfe\xff') +
      [...t]
        .map((ch) => {
          const c = ch.charCodeAt(0);
          return endian === 'le'
            ? String.fromCharCode(c & 255, c >> 8)
            : String.fromCharCode(c >> 8, c & 255);
        })
        .join('');
    const out = patchDocumentBase64(b64(enc(doc)), 'xml')!;
    expect(atob(out)).toBe(enc(doc.replace('<head>', `<head>${M}`)));
  });

  it('returns the same base64 when already patched, null when it cannot', () => {
    const once = patchDocumentBase64(b64(doc), 'xml')!;
    expect(patchDocumentBase64(once, 'xml')).toBe(once);
    expect(patchDocumentBase64(b64('<p>no root</p>'), 'xml')).toBeNull();
  });
});

describe('SVG pages', () => {
  it('detects an SVG root after the prolog', () => {
    expect(documentRoot('<?xml version="1.0"?><!-- c --><svg xmlns="x"/>')).toBe('svg');
    expect(documentRoot(`<html ${XHTML}/>`)).toBe('html');
  });

  it('wraps an SVG spine item as an image under the CSP', () => {
    expect(svgWrapperPath('OEBPS/p 1.svg')).toBe('OEBPS/p 1.svg.bk.xhtml');
    const page = svgWrapperXhtml('OEBPS/p 1.svg');
    expect(page).toContain(M);
    expect(page).toContain('<img src="p%201.svg"');
    expect(insertEpubCsp(page)).toBe(page);
  });
});
