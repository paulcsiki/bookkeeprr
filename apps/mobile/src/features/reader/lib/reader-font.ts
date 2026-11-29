import { readerFontFaceCss, readerFontStack } from '@bookkeeprr/tokens/reader-fonts';

/**
 * The text reader's font choice for EPUB / MOBI / AZW3, shared with the web
 * reader through `@bookkeeprr/tokens/reader-fonts` so the two lists can't
 * drift. `book` keeps the book's own fonts (the default). `serif` uses the
 * system serif faces; `sans` and `mono` embed the app's Geist and Geist Mono;
 * `dyslexic` embeds OpenDyslexic, the one approved reader-only font. Every
 * embedded face travels as data: URLs, so it works offline.
 */
export type ReaderTextFont = 'book' | 'serif' | 'sans' | 'mono' | 'dyslexic';

export const READER_TEXT_FONTS: readonly ReaderTextFont[] = [
  'book',
  'serif',
  'sans',
  'mono',
  'dyslexic',
];

export const READER_TEXT_FONT_LABELS: Record<ReaderTextFont, string> = {
  book: 'Book',
  serif: 'Serif',
  sans: 'Sans',
  mono: 'Mono',
  dyslexic: 'Dyslexic',
};

/** The family each embedded face registers, for `document.fonts.load`. */
const FACE_FAMILY: Partial<Record<ReaderTextFont, string>> = {
  sans: 'Geist',
  mono: 'Geist Mono',
  dyslexic: 'OpenDyslexic',
};

/** CSS `font-family` to force on the book text, or null to keep the book's fonts. */
export function textFontStack(font: ReaderTextFont): string | null {
  return readerFontStack(font) || null;
}

/** The `@font-face` rules a reader document needs (data: URLs, works offline). */
export function textFontFaceCss(font: ReaderTextFont): string {
  return readerFontFaceCss(font);
}

/**
 * CSS forcing the chosen font on the book text (same selectors as the web
 * reader), or '' for the book's own fonts.
 */
export function textFontRuleCss(font: ReaderTextFont): string {
  const stack = textFontStack(font);
  return stack ? `body,p,li,blockquote,dd{font-family:${stack} !important;}` : '';
}

/**
 * Script for the EPUB WebView: install the font's `@font-face` in the
 * document (replacing any earlier face, or removing it for a font without
 * one), then post `fontReady` once the face has loaded so the reader
 * re-measures its pages in the new font.
 */
export function fontFaceInjectJs(font: ReaderTextFont): string {
  const css = textFontFaceCss(font);
  const family = FACE_FAMILY[font] ?? '';
  return `(function(){
    var css=${JSON.stringify(css)};
    var el=document.getElementById('rd-font');
    if(!css){ if(el) el.parentNode.removeChild(el); return; }
    if(!el){
      el=document.createElement('style');
      el.id='rd-font';
      (document.head||document.documentElement).appendChild(el);
    }
    if(el.getAttribute('data-font')!==${JSON.stringify(font)}){
      el.textContent=css;
      el.setAttribute('data-font',${JSON.stringify(font)});
    }
    try{
      document.fonts.load('400 16px "'+${JSON.stringify(family)}+'"').then(function(){
        window.ReactNativeWebView.postMessage(JSON.stringify({type:'fontReady'}));
      });
    }catch(e){}
  })();true;`;
}
