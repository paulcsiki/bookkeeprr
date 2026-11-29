/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { syncFontFace } from '@/components/reader/EpubIframe';

describe('syncFontFace', () => {
  it('rewrites the face when the font changes and removes it when none is needed', () => {
    const doc = document.implementation.createHTMLDocument('x');
    syncFontFace(doc, '@font-face{font-family:Geist}');
    expect(doc.getElementById('rd-font')?.textContent).toContain('Geist');
    syncFontFace(doc, '@font-face{font-family:"Geist Mono"}');
    expect(doc.querySelectorAll('#rd-font')).toHaveLength(1);
    expect(doc.getElementById('rd-font')?.textContent).toContain('Geist Mono');
    syncFontFace(doc, '');
    expect(doc.getElementById('rd-font')).toBeNull();
  });
});
