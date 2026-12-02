import { buildInjectedJs, pageTurnJs } from '@/features/reader/EpubWebView';
import { readerPalette } from '@/theme/reader-themes';

const base = {
  palette: readerPalette('dark', '#8855dd'),
  fontScale: 1,
  lineHeight: 1.6,
  page: 1,
  scrollMode: false,
  resourceToken: '',
};

describe('EPUB page placement', () => {
  it('places a chapter on its page by scrolling the body, not by a CSS transform', () => {
    // A transformed body left every column but the first unpainted in
    // WKWebView: a publisher EPUB resumed past its first page showed a blank
    // page until a settings change forced a relayout.
    const js = buildInjectedJs(base);
    expect(js).not.toMatch(/style\.transform='translate/);
    expect(js).not.toMatch(/transition:/);
    expect(js).toContain('document.body.scrollLeft=page*step');
  });

  it('sizes one column to the content box so the page step equals the page turn', () => {
    for (const columns of [1, 2] as const) {
      const js = buildInjectedJs({ ...base, columns });
      expect(js).toContain('var step=contentW+gap;');
    }
    // One column is never wider than the content box (a wider one is clamped
    // by the engine and the strip steps by less than a turn moves).
    expect(buildInjectedJs(base)).toContain(':contentW;');
    expect(buildInjectedJs(base)).not.toMatch(/:vw;/);
  });

  it('turns pages with the same step', () => {
    expect(pageTurnJs(3)).toContain('document.body.scrollLeft=3*(vw)');
  });

  it('rewrites relative EPUB sub-resources to /resource?path=...&token=...', () => {
    const js = buildInjectedJs({ ...base, resourceToken: 'tok-9' });
    expect(js).toContain("ru.searchParams.set('path', joinRel(docDir, rp))");
    expect(js).toContain("ru.searchParams.set('token', tok)");
  });
});
