/**
 * Pure text-reader settings helpers: the font-family stack for each font key,
 * a settings clamp, and the spine-href → zip-entry-path join. No DOM, no React
 * — safe to unit-test in a node environment.
 */

import { readerFontFaceCss, readerFontStack } from '@bookkeeprr/tokens/reader-fonts';
import type { ReaderFontKey } from '../SettingsSheet';
import { epubEntryPath } from '@bookkeeprr/logic';

/**
 * The CSS `font-family` value for a font choice, shared with the mobile app
 * (`readerFontStack`). Sans and Mono are Geist and Geist Mono injected as
 * `data:` faces (the book's iframe / blob document cannot see the app's font
 * variables); Serif is a reading stack of system faces; Dyslexic is the
 * bundled OpenDyslexic (the approved reader-only exception). `book` returns
 * the empty string: no override, the publisher's fonts.
 */
export function fontStack(font: ReaderFontKey): string {
  return readerFontStack(font);
}

/** The `@font-face` CSS a reader document needs for a font key (empty when none). */
export function fontFaceCss(font: ReaderFontKey): string {
  return readerFontFaceCss(font);
}

/** A `font-family` declaration for a font key, or nothing for `book`. */
export function fontFamilyDecl(font: ReaderFontKey, important = false): string {
  const stack = fontStack(font);
  return stack ? `font-family: ${stack}${important ? ' !important' : ''};` : '';
}

/** The clampable subset of text settings. */
export interface TextSettings {
  fontSize: number;
  lineH: number;
}

export const FONT_SIZE_MIN = 13;
export const FONT_SIZE_MAX = 28;
export const LINE_H_MIN = 1.3;
export const LINE_H_MAX = 2.2;

function clamp(n: number, lo: number, hi: number): number {
  if (Number.isNaN(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/** Clamp font size to [13,28] and line height to [1.3,2.2]. */
export function clampTextSettings(s: TextSettings): TextSettings {
  return {
    fontSize: clamp(s.fontSize, FONT_SIZE_MIN, FONT_SIZE_MAX),
    lineH: clamp(s.lineH, LINE_H_MIN, LINE_H_MAX),
  };
}

/**
 * Join an OPF directory with an OPF-relative spine/TOC href into the zip entry
 * name the EPUB resource route serves: each href segment percent-decoded and
 * `./` and `../` resolved. Same helper as the server's EPUB parser, so the
 * path the iframe requests matches the literal entry name the route checks.
 */
export function entryPathFor(opfDir: string | undefined, href: string): string {
  return epubEntryPath(opfDir, href);
}
