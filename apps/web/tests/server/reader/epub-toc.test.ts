import { describe, it, expect } from 'vitest';
import { parseNavToc, parseNcxToc } from '@/server/reader/formats/epub';

const spine = [
  { idx: 0, href: 'text/ch1.xhtml' },
  { idx: 1, href: 'text/ch2.xhtml' },
  { idx: 2, href: 'text/ch3.xhtml' },
];

describe('parseNavToc', () => {
  it('tags entries with their <ol> nesting depth and resolves spine indices', () => {
    const nav = `<html><body>
      <nav epub:type="landmarks"><ol><li><a href="text/ch3.xhtml">Skip me</a></li></ol></nav>
      <nav epub:type="toc"><ol>
        <li><a href="text/ch1.xhtml">Part One</a>
          <ol>
            <li><a href="text/ch1.xhtml#s1">Section 1.1</a></li>
            <li><a href="text/ch2.xhtml">Section 1.2</a>
              <ol><li><a href="text/ch2.xhtml#deep">Deep &amp; low</a></li></ol>
            </li>
          </ol>
        </li>
        <li><a href="text/ch3.xhtml">Part Two</a></li>
      </ol></nav></body></html>`;
    const toc = parseNavToc(nav, 'OEBPS', 'OEBPS', spine);
    expect(toc).toEqual([
      { label: 'Part One', href: 'text/ch1.xhtml', spineIdx: 0, depth: 0 },
      { label: 'Section 1.1', href: 'text/ch1.xhtml#s1', spineIdx: 0, depth: 1 },
      { label: 'Section 1.2', href: 'text/ch2.xhtml', spineIdx: 1, depth: 1 },
      { label: 'Deep & low', href: 'text/ch2.xhtml#deep', spineIdx: 1, depth: 2 },
      { label: 'Part Two', href: 'text/ch3.xhtml', spineIdx: 2, depth: 0 },
    ]);
  });

  it('returns null when the document has no nav', () => {
    expect(parseNavToc('<html><body><p>x</p></body></html>', '', '', spine)).toBeNull();
  });
});

describe('parseNcxToc', () => {
  // Regression: the NCX parser matched `<navPoint>...</navPoint>` non-greedily,
  // so a parent's match ended at its first child's close tag and every nested
  // navPoint after the first was dropped.
  it('keeps nested navPoints, in document order, with depth', () => {
    const ncx = `<ncx><navMap>
      <navPoint id="p1"><navLabel><text>Part One</text></navLabel><content src="text/ch1.xhtml"/>
        <navPoint id="c1"><navLabel><text>Chapter 1</text></navLabel><content src="text/ch1.xhtml#a"/></navPoint>
        <navPoint id="c2"><navLabel><text>Chapter 2</text></navLabel><content src="text/ch2.xhtml"/></navPoint>
      </navPoint>
      <navPoint id="p2"><navLabel><text>Part Two</text></navLabel><content src='text/ch3.xhtml'/></navPoint>
    </navMap></ncx>`;
    expect(parseNcxToc(ncx, 'OEBPS', 'OEBPS', spine)).toEqual([
      { label: 'Part One', href: 'text/ch1.xhtml', spineIdx: 0, depth: 0 },
      { label: 'Chapter 1', href: 'text/ch1.xhtml#a', spineIdx: 0, depth: 1 },
      { label: 'Chapter 2', href: 'text/ch2.xhtml', spineIdx: 1, depth: 1 },
      { label: 'Part Two', href: 'text/ch3.xhtml', spineIdx: 2, depth: 0 },
    ]);
  });

  it('leaves spineIdx undefined for a target outside the spine', () => {
    const ncx = `<navMap><navPoint><navLabel><text>Notes</text></navLabel><content src="notes.xhtml"/></navPoint></navMap>`;
    expect(parseNcxToc(ncx, 'OEBPS', 'OEBPS', spine)).toEqual([
      { label: 'Notes', href: 'notes.xhtml', spineIdx: undefined, depth: 0 },
    ]);
  });
});
