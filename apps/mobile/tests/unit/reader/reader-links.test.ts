import {
  routeEpubLink,
  sameDocument,
  webLink,
  withoutHash,
} from '@/features/reader/lib/reader-links';

describe('webLink', () => {
  it('lets only http(s) addresses with a host out', () => {
    expect(webLink('https://example.org/a?b#c')).toBe('https://example.org/a?b#c');
    expect(webLink('HTTP://example.org')).toBe('HTTP://example.org');
    for (const bad of [
      'data:text/html,<script>1</script>',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'blob:https://x/y',
      'mailto:a@b.c',
      'intent://x',
      'https://',
      'https:///path',
      'https://a b',
    ]) {
      expect(webLink(bad)).toBeNull();
    }
  });
});

describe('routeEpubLink', () => {
  const spine = ['OEBPS/Text/ch1.xhtml', 'OEBPS/Text/ch2.xhtml', null, 'OEBPS/notes.xhtml'];
  const here = 'OEBPS/Text/ch1.xhtml';

  it('in-book links jump to a chapter, with the fragment', () => {
    expect(routeEpubLink('ch2.xhtml#p3', here, spine)).toEqual({
      kind: 'internal',
      spineIdx: 1,
      fragment: 'p3',
    });
    expect(routeEpubLink('../notes.xhtml#n%201', here, spine)).toEqual({
      kind: 'internal',
      spineIdx: 3,
      fragment: 'n 1',
    });
    expect(routeEpubLink('#fn1', here, spine)).toEqual({
      kind: 'internal',
      spineIdx: 0,
      fragment: 'fn1',
    });
  });

  it('external http(s) is a web link; every other scheme does nothing', () => {
    expect(routeEpubLink('https://example.org/', here, spine)).toEqual({
      kind: 'web',
      url: 'https://example.org/',
    });
    for (const href of [
      'data:text/html,x',
      'javascript:void(0)',
      'file:///x',
      'mailto:x@y',
      '//evil.example/x',
      '../../../../x.xhtml',
      'images/cover.jpg',
    ]) {
      expect(routeEpubLink(href, here, spine)).toEqual({ kind: 'none' });
    }
  });

  it('compares page loads without the fragment', () => {
    expect(withoutHash('file:///a/b.xhtml#x')).toBe('file:///a/b.xhtml');
  });
});

describe('sameDocument', () => {
  const built =
    "file:///docs/reader/k/epub/OEBPS/Pages/ch%203%20(it's)%20%C3%A9%20%E6%97%A5%E6%9C%AC.html";
  it('matches the same chapter however the WebView escapes it', () => {
    for (const reported of [
      built,
      `${built}#p2`,
      // WebKit leaves ( ) ' unescaped and may use lower-case hex
      "file:///docs/reader/k/epub/OEBPS/Pages/ch%203%20(it's)%20%c3%a9%20%e6%97%a5%e6%9c%ac.html",
      // raw Unicode, and the decomposed (NFD) é
      "file:///docs/reader/k/epub/OEBPS/Pages/ch 3 (it's) é 日本.html",
      "file:///docs/reader/k/epub/OEBPS/Pages/ch 3 (it's) e\u0301 日本.html",
      // a resolved ./ segment
      "file:///docs/reader/k/epub/OEBPS/./Pages/ch%203%20(it's)%20%C3%A9%20%E6%97%A5%E6%9C%AC.html",
    ]) {
      expect(sameDocument(reported, built)).toBe(true);
    }
  });

  it('still tells other documents apart', () => {
    expect(sameDocument('file:///docs/reader/k/epub/OEBPS/Pages/ch2.html', built)).toBe(false);
    expect(sameDocument('file:///docs/reader/j/epub/OEBPS/Pages/ch2.html', built)).toBe(false);
    expect(
      sameDocument(
        'https://srv.example/api/reader/epub/7/resource?path=OEBPS%2Fch1.xhtml&token=a',
        'https://srv.example/api/reader/epub/7/resource?path=OEBPS%2Fch2.xhtml&token=a',
      ),
    ).toBe(false);
    expect(
      sameDocument(
        'https://SRV.example/api/reader/epub/7/resource?path=OEBPS%2fch1.xhtml&token=a',
        'https://srv.example/api/reader/epub/7/resource?path=OEBPS%2Fch1.xhtml&token=a',
      ),
    ).toBe(true);
  });
});
