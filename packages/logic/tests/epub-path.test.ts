import { describe, expect, it } from 'vitest';
import { decodeXmlAttr, epubEntryPath } from '../src/epub-path';

describe('epubEntryPath', () => {
  it('joins and normalizes', () => {
    expect(epubEntryPath('OEBPS', './text/../ch1.xhtml')).toBe('OEBPS/ch1.xhtml');
    expect(epubEntryPath(undefined, 'ch1.xhtml')).toBe('ch1.xhtml');
    expect(epubEntryPath('', 'a/b.xhtml')).toBe('a/b.xhtml');
  });

  it('percent-decodes each href segment', () => {
    expect(
      epubEntryPath('OEBPS', 'Pages/ch%203%20(it%27s)%20%C3%A9%20%E6%97%A5%E6%9C%AC.html'),
    ).toBe("OEBPS/Pages/ch 3 (it's) é 日本.html");
    expect(epubEntryPath('OEBPS', 'ch 1.xhtml')).toBe('OEBPS/ch 1.xhtml');
  });

  it('keeps malformed or slash-encoding segments as written', () => {
    expect(epubEntryPath('', '100%.html')).toBe('100%.html');
    expect(epubEntryPath('', 'a%2Fb.html')).toBe('a%2Fb.html');
  });

  it('does not decode the base directory', () => {
    expect(epubEntryPath('OE%20BPS', 'c.html')).toBe('OE%20BPS/c.html');
  });
});

describe('decodeXmlAttr', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeXmlAttr('a&amp;b&#39;c&#x20;d')).toBe("a&b'c d");
    expect(decodeXmlAttr('plain')).toBe('plain');
  });
});
