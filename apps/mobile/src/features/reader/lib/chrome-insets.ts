/**
 * Space the paged/scrolled text must leave for the reader chrome that floats
 * over the WebView (the top bar and the bottom rail bar are absolutely
 * positioned, so the document has to pad itself clear of them). The heights
 * mirror ReaderChrome's layout:
 *
 *  - tablet top bar: `76 + insets.top`; phone: `insets.top + 4 + 44 + 8`.
 *  - tablet bottom bar: 1 border + 12 top pad + rail/label row (~44) +
 *    `max(insets.bottom, 16)`; phone: 1 + 10 + rail 42 + 4 + 44 button row +
 *    `max(insets.bottom, 8)`.
 *
 * A gap keeps the first and last lines off the bars' edges.
 */
export const CHROME_TEXT_GAP = 8;

export function readerChromeInsets(
  isTablet: boolean,
  insets: { top: number; bottom: number },
): { top: number; bottom: number } {
  if (isTablet) {
    return {
      top: 76 + insets.top + 1 + CHROME_TEXT_GAP,
      bottom: 1 + 12 + 44 + Math.max(insets.bottom, 16) + CHROME_TEXT_GAP,
    };
  }
  return {
    top: insets.top + 4 + 44 + 8 + 1 + CHROME_TEXT_GAP,
    bottom: 1 + 10 + 42 + 4 + 44 + Math.max(insets.bottom, 8) + CHROME_TEXT_GAP,
  };
}
