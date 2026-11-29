/**
 * The reader's dyslexia-friendly text font (OpenDyslexic, SIL OFL 1.1).
 *
 * An approved exception to the three-font rule: it is used ONLY inside book
 * text in the EPUB / MOBI / AZW3 readers, as a reader text option, never in
 * app UI. Both readers render the book in a document that cannot see the
 * app's fonts (web: an iframe or blob: document; mobile: a WebView that must
 * work offline), so the font is injected as an `@font-face` rule with `data:`
 * URLs. Imported from the `@bookkeeprr/tokens/reader-fonts` subpath so the
 * ~280 KB of font data stays out of everything but the readers.
 *
 * The reader text options Sans and Mono embed Geist and Geist Mono (the app's
 * own two UI faces, SIL OFL 1.1) the same way, so a book document renders
 * them even though it cannot see the app's `--font-geist*` variables, and so
 * they work offline in the mobile WebView. `readerFontStack` and
 * `readerFontFaceCss` are the one place both apps resolve a font key.
 */
import {
  GEIST_LICENSE,
  GEIST_MONO_VARIABLE_WOFF2_B64,
  GEIST_VARIABLE_WOFF2_B64,
  OPENDYSLEXIC_BOLD_WOFF2_B64,
  OPENDYSLEXIC_LICENSE,
  OPENDYSLEXIC_REGULAR_WOFF2_B64,
} from './reader-fonts.generated';

/** The `font-family` name the injected `@font-face` rules register. */
export const DYSLEXIC_FONT_FAMILY = 'OpenDyslexic';

/** CSS `font-family` value for the dyslexic option, with readable fallbacks. */
export const DYSLEXIC_FONT_STACK =
  '"OpenDyslexic", "Comic Sans MS", "Trebuchet MS", Verdana, system-ui, sans-serif';

let cached: string | null = null;

/**
 * The `@font-face` rules (regular and bold, the license as a comment) to put
 * in a reader document's stylesheet. Italics are synthesized by the browser.
 */
export function dyslexicFontFaceCss(): string {
  if (cached !== null) return cached;
  const face = (weight: number, b64: string) =>
    `@font-face{font-family:"${DYSLEXIC_FONT_FAMILY}";font-style:normal;font-weight:${weight};` +
    `font-display:block;src:url(data:font/woff2;base64,${b64}) format("woff2");}`;
  cached =
    `/* OpenDyslexic\n${OPENDYSLEXIC_LICENSE}\n*/\n` +
    face(400, OPENDYSLEXIC_REGULAR_WOFF2_B64) +
    face(700, OPENDYSLEXIC_BOLD_WOFF2_B64);
  return cached;
}

/** The font keys either app stores. Web stores `dys`, mobile `dyslexic`. */
export type ReaderFontChoice = 'book' | 'serif' | 'sans' | 'mono' | 'dys' | 'dyslexic';

const GEIST_FAMILY = 'Geist';
const GEIST_MONO_FAMILY = 'Geist Mono';

const STACKS: Record<ReaderFontChoice, string> = {
  // The publisher's own fonts: no `font-family` override at all.
  book: '',
  serif: 'Georgia, "Iowan Old Style", "Palatino Linotype", serif',
  sans: `"${GEIST_FAMILY}", system-ui, sans-serif`,
  mono: `"${GEIST_MONO_FAMILY}", ui-monospace, monospace`,
  dys: DYSLEXIC_FONT_STACK,
  dyslexic: DYSLEXIC_FONT_STACK,
};

/**
 * The CSS `font-family` value for a font key; the empty string for `book`
 * (callers then emit no `font-family` rule and the book keeps its own fonts).
 */
export function readerFontStack(key: ReaderFontChoice): string {
  return STACKS[key];
}

const faceCache: Partial<Record<'sans' | 'mono', string>> = {};

function geistFaceCss(family: string, b64: string, license: string, tag: 'sans' | 'mono'): string {
  const hit = faceCache[tag];
  if (hit !== undefined) return hit;
  // Variable font: one file serves every weight from regular to bold.
  const css =
    `/* ${family}\n${license}\n*/\n` +
    `@font-face{font-family:"${family}";font-style:normal;font-weight:100 900;` +
    `font-display:block;src:url(data:font/woff2;base64,${b64}) format("woff2");}`;
  faceCache[tag] = css;
  return css;
}

/**
 * The `@font-face` CSS a book document needs for a font key (data: URLs, the
 * license as a comment): OpenDyslexic, Geist or Geist Mono. Empty for `book`
 * and `serif`, which use no embedded face.
 */
export function readerFontFaceCss(key: ReaderFontChoice): string {
  switch (key) {
    case 'dys':
    case 'dyslexic':
      return dyslexicFontFaceCss();
    case 'sans':
      return geistFaceCss(GEIST_FAMILY, GEIST_VARIABLE_WOFF2_B64, GEIST_LICENSE, 'sans');
    case 'mono':
      return geistFaceCss(GEIST_MONO_FAMILY, GEIST_MONO_VARIABLE_WOFF2_B64, GEIST_LICENSE, 'mono');
    default:
      return '';
  }
}
