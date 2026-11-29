import {
  READER_TEXT_FONTS,
  fontFaceInjectJs,
  textFontFaceCss,
  textFontRuleCss,
  textFontStack,
} from '@/features/reader/lib/reader-font';
import { readerFontFaceCss, readerFontStack } from '@bookkeeprr/tokens/reader-fonts';

describe('reader text font', () => {
  it('offers the same five fonts as the web reader, Book first', () => {
    expect(READER_TEXT_FONTS).toEqual(['book', 'serif', 'sans', 'mono', 'dyslexic']);
  });

  it('keeps the book fonts by default: no stack, no face, no rule', () => {
    expect(textFontStack('book')).toBeNull();
    expect(textFontFaceCss('book')).toBe('');
    expect(textFontRuleCss('book')).toBe('');
  });

  it('resolves every key through the shared tokens helpers', () => {
    for (const key of READER_TEXT_FONTS) {
      expect(textFontStack(key) ?? '').toBe(readerFontStack(key));
      expect(textFontFaceCss(key)).toBe(readerFontFaceCss(key));
    }
  });

  it('serif uses system faces only (no embedded face)', () => {
    expect(textFontStack('serif')).toContain('Georgia');
    expect(textFontFaceCss('serif')).toBe('');
    expect(textFontRuleCss('serif')).toMatch(/^body,p,li,blockquote,dd\{font-family:Georgia/);
  });

  it.each([
    ['sans', '"Geist"'],
    ['mono', '"Geist Mono"'],
  ] as const)('%s embeds its Geist face as a data: URL', (key, family) => {
    const css = textFontFaceCss(key);
    expect(css).toContain(`font-family:${family}`);
    expect(css).toContain('url(data:font/woff2;base64,');
    expect(css).not.toMatch(/url\((?!data:)/);
    expect(textFontRuleCss(key)).toContain(`font-family:${family}`);
  });

  it('dyslexic embeds OpenDyslexic as data: URLs (offline) with its license', () => {
    const css = textFontFaceCss('dyslexic');
    expect(css.match(/@font-face/g)).toHaveLength(2);
    expect(css).toContain('url(data:font/woff2;base64,');
    expect(css).toContain('SIL OPEN FONT LICENSE');
    expect(css).not.toMatch(/url\((?!data:)/);
    expect(textFontRuleCss('dyslexic')).toMatch(
      /^body,p,li,blockquote,dd\{font-family:"OpenDyslexic"/,
    );
  });

  it('the EPUB face script is valid JS that installs, swaps or removes the face', () => {
    const add = fontFaceInjectJs('dyslexic');
    const remove = fontFaceInjectJs('book');
    expect(() => new Function(add)).not.toThrow();
    expect(() => new Function(remove)).not.toThrow();
    expect(add).toContain("'rd-font'");
    expect(add).toContain('fontReady');
    expect(add).toContain('OpenDyslexic');
    expect(remove).not.toContain('@font-face');
    expect(fontFaceInjectJs('serif')).not.toContain('@font-face');
  });

  it.each([
    ['sans', 'Geist'],
    ['mono', 'Geist Mono'],
  ] as const)('posts fontReady once the %s face loads', (key, family) => {
    const js = fontFaceInjectJs(key);
    expect(() => new Function(js)).not.toThrow();
    expect(js).toContain('fontReady');
    expect(js).toContain(JSON.stringify(family));
    expect(js).toContain('data-font');
  });
});
