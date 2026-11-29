import { describe, it, expect } from 'vitest';
import {
  fontStack,
  fontFaceCss,
  fontFamilyDecl,
  clampTextSettings,
  entryPathFor,
  type TextSettings,
} from '@/components/reader/lib/text-settings';

describe('fontStack', () => {
  it('returns a serif family for serif', () => {
    expect(fontStack('serif')).toMatch(/Georgia|serif/i);
  });
  it('returns no override for book (the publisher fonts)', () => {
    expect(fontStack('book')).toBe('');
    expect(fontFaceCss('book')).toBe('');
    expect(fontFamilyDecl('book')).toBe('');
    expect(fontFamilyDecl('book', true)).toBe('');
  });
  it('returns Geist for sans and Geist Mono for mono, not the app css variables', () => {
    expect(fontStack('sans')).toBe('"Geist", system-ui, sans-serif');
    expect(fontStack('mono')).toBe('"Geist Mono", ui-monospace, monospace');
    expect(fontStack('sans')).not.toMatch(/var\(/);
    expect(fontFamilyDecl('sans', true)).toBe(
      'font-family: "Geist", system-ui, sans-serif !important;',
    );
  });
  it('returns a dyslexic-friendly family for dys', () => {
    expect(fontStack('dys')).toMatch(/Comic|Trebuchet|OpenDyslexic|Verdana/i);
  });
});

describe('fontFaceCss', () => {
  it('embeds OpenDyslexic (regular and bold) as data: URLs for dys, with its license', () => {
    const css = fontFaceCss('dys');
    expect(css.match(/@font-face/g)).toHaveLength(2);
    expect(css).toContain('font-family:"OpenDyslexic"');
    expect(css).toContain('url(data:font/woff2;base64,d09G');
    expect(css).toMatch(/font-weight:400/);
    expect(css).toMatch(/font-weight:700/);
    expect(css).toContain('SIL OPEN FONT LICENSE');
    expect(fontStack('dys').startsWith('"OpenDyslexic"')).toBe(true);
  });
  it('embeds Geist and Geist Mono for sans and mono, with the license', () => {
    for (const [key, family] of [
      ['sans', 'Geist'],
      ['mono', 'Geist Mono'],
    ] as const) {
      const css = fontFaceCss(key);
      expect(css.match(/@font-face/g)).toHaveLength(1);
      expect(css).toContain(`font-family:"${family}"`);
      expect(css).toContain('url(data:font/woff2;base64,d09G');
      expect(css).toContain('SIL OPEN FONT LICENSE');
    }
  });
  it('adds nothing for book and serif', () => {
    expect(fontFaceCss('book')).toBe('');
    expect(fontFaceCss('serif')).toBe('');
  });
});

describe('clampTextSettings', () => {
  const base: TextSettings = { fontSize: 18, lineH: 1.6 };

  it('clamps fontSize to the floor of 13', () => {
    expect(clampTextSettings({ ...base, fontSize: 5 }).fontSize).toBe(13);
  });
  it('clamps fontSize to the ceiling of 28', () => {
    expect(clampTextSettings({ ...base, fontSize: 99 }).fontSize).toBe(28);
  });
  it('clamps lineH to the floor of 1.3', () => {
    expect(clampTextSettings({ ...base, lineH: 0.5 }).lineH).toBe(1.3);
  });
  it('clamps lineH to the ceiling of 2.2', () => {
    expect(clampTextSettings({ ...base, lineH: 9 }).lineH).toBe(2.2);
  });
  it('passes through in-range values', () => {
    expect(clampTextSettings({ fontSize: 20, lineH: 1.8 })).toEqual({
      fontSize: 20,
      lineH: 1.8,
    });
  });
});

describe('entryPathFor', () => {
  it('joins opfDir with the spine href', () => {
    expect(entryPathFor('OEBPS', 'ch1.xhtml')).toBe('OEBPS/ch1.xhtml');
  });
  it('returns the bare href when opfDir is empty', () => {
    expect(entryPathFor('', 'ch1.xhtml')).toBe('ch1.xhtml');
  });
  it('returns the bare href when opfDir is undefined', () => {
    expect(entryPathFor(undefined, 'ch1.xhtml')).toBe('ch1.xhtml');
  });
  it('normalizes a nested href', () => {
    expect(entryPathFor('OEBPS', 'text/ch1.xhtml')).toBe('OEBPS/text/ch1.xhtml');
  });
  it('resolves a leading ./', () => {
    expect(entryPathFor('OEBPS', './ch1.xhtml')).toBe('OEBPS/ch1.xhtml');
  });

  it('percent-decodes the href so it names the zip entry', () => {
    expect(entryPathFor('OEBPS', 'Pages/ch%201.xhtml')).toBe('OEBPS/Pages/ch 1.xhtml');
  });
});
