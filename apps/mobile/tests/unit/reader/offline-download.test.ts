import {
  __resetBlobUtil,
  __getFetchCalls,
  __failNextFetch,
  __emitProgress,
  __getUnlinked,
  __getWritten,
  __setFileSize,
  __holdNextFetch,
  __setExists,
  __setDirContents,
} from '../../mocks/blob-util';
import {
  downloadReadable,
  localReadableDir,
  deleteOfflineReadable,
  offlineManifestPath,
  rnbuFetchFile,
  rnbuDownloadConfig,
  isSafeEntryPath,
  isEpubEntryErrorBody,
  spineEntryPath,
  sweepOrphanOfflineDirs,
  sweepChunkLeftovers,
  EPUB_CSP_META,
  MAX_EPUB_ENTRIES,
} from '@/features/reader/lib/offline-download';
import type { ReaderManifest } from '@/api/schemas';
import { Platform } from 'react-native';

const SERVER = 'https://srv.example';
const TOKEN = 'tok-xyz';

function baseProgress(readableKey: string): ReaderManifest['progress'] {
  return {
    readableKey,
    position: 0,
    locator: null,
    finished: false,
    restartedFromFinish: false,
  };
}

const comicsManifest: ReaderManifest = {
  readableKey: 'page:file:42',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Berserk',
  seriesId: 1,
  volumeId: 7,
  pageCount: 3,
  progress: baseProgress('page:file:42'),
};

const pdfManifest: ReaderManifest = {
  readableKey: 'page:file:99',
  contentType: 'ebook',
  reader: 'comics',
  format: 'pdf',
  title: 'A Doc',
  seriesId: 2,
  volumeId: 3,
  pageCount: 12,
  progress: baseProgress('page:file:99'),
};

const mobiManifest: ReaderManifest = {
  readableKey: 'page:file:77',
  contentType: 'ebook',
  reader: 'text',
  format: 'mobi',
  title: 'The Time Machine',
  seriesId: 9,
  volumeId: 11,
  progress: baseProgress('page:file:77'),
};

const audioManifest: ReaderManifest = {
  readableKey: 'audio:vol:5',
  contentType: 'audiobook',
  reader: 'audio',
  format: 'audio',
  title: 'An Audiobook',
  seriesId: 4,
  volumeId: 5,
  tracks: [
    { idx: 0, fileId: 100, durationSec: 60, title: 'One' },
    { idx: 1, fileId: 101, durationSec: 90, title: 'Two' },
  ],
  progress: baseProgress('audio:vol:5'),
};

const epubManifest: ReaderManifest = {
  readableKey: 'page:file:7',
  contentType: 'ebook',
  reader: 'text',
  format: 'epub',
  title: 'An EPUB',
  seriesId: 6,
  volumeId: 8,
  progress: baseProgress('page:file:7'),
};

beforeEach(() => {
  __resetBlobUtil();
});

describe('localReadableDir', () => {
  it('builds a DocumentDir path with a filesystem-safe key segment', () => {
    expect(localReadableDir('page:file:42')).toBe('/mock/Documents/reader/page_file_42');
    expect(localReadableDir('audio:vol:5')).toBe('/mock/Documents/reader/audio_vol_5');
  });
});

describe('downloadReadable — comics', () => {
  it('fetches every page URL with the bearer header to per-page paths', async () => {
    const res = await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
    });

    expect(res.ok).toBe(true);
    const calls = __getFetchCalls();
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => c.url)).toEqual([
      `${SERVER}/api/reader/comics/42/page/0`,
      `${SERVER}/api/reader/comics/42/page/1`,
      `${SERVER}/api/reader/comics/42/page/2`,
    ]);
    for (const c of calls) {
      expect(c.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    }
    if (res.ok) {
      expect(res.localPaths).toHaveLength(3);
      // localPaths are now stored RELATIVE to DocumentDir (container-independent).
      expect(res.localPaths[0]).toBe('reader/page_file_42/page-0');
    }
  });

  it('reports aggregate progress to 100% across the pages', async () => {
    const seen: number[] = [];
    const res = await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
      onProgress: (pct) => seen.push(pct),
    });
    expect(res.ok).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toBe(100);
    // monotonic non-decreasing
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    }
  });

  it('forwards live per-file byte progress while a fetch is in flight', async () => {
    const seen: Array<[number, number]> = [];
    // A single-page comic so exactly one fetch (and one progress channel) exists.
    const single: ReaderManifest = { ...comicsManifest, pageCount: 1 };
    const p = downloadReadable({
      manifest: single,
      serverUrl: SERVER,
      token: TOKEN,
      onProgress: (pct, bytes) => seen.push([pct, bytes]),
    });
    // Let the orchestrator reach the in-flight fetch (it awaits a mkdir first),
    // then drive the progress callback it registered.
    await new Promise((r) => setTimeout(r, 0));
    __emitProgress(512, 1024);
    const res = await p;
    expect(res.ok).toBe(true);
    // The live byte count surfaced via onProgress as the fetch streamed.
    expect(seen.some(([, bytes]) => bytes === 512)).toBe(true);
    // And a terminal 100% was reported on completion.
    expect(seen.some(([pct]) => pct === 100)).toBe(true);
    // The in-flight file counts by bytes (512 of 1024), so a single-file title is not stuck at 0.
    expect(seen.some(([pct, bytes]) => bytes === 512 && pct === 50)).toBe(true);
  });

  it('writes an offline manifest JSON mapping the readableKey', async () => {
    await downloadReadable({ manifest: comicsManifest, serverUrl: SERVER, token: TOKEN });
    const written = __getWritten();
    const path = offlineManifestPath('page:file:42');
    expect(written[path]).toBeDefined();
    const parsed = JSON.parse(written[path]!) as { type: string; pageCount: number };
    expect(parsed.type).toBe('comics');
    expect(parsed.pageCount).toBe(3);
  });

  it('persists seriesName + a local coverPath in the sidecar', async () => {
    __setFileSize(`${localReadableDir('page:file:42')}/cover.img`, 4096);
    await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
      coverUrl: `${SERVER}/cover.png`,
      title: 'Berserk',
      contentType: 'manga',
      seriesName: 'Berserk (series)',
    });
    const raw = __getWritten()[offlineManifestPath('page:file:42')]!;
    const sidecar = JSON.parse(raw) as { seriesName?: string; coverPath?: string };
    expect(sidecar.seriesName).toBe('Berserk (series)');
    expect(sidecar.coverPath).toContain('cover.img');
  });
});

describe('downloadReadable — cover credential hygiene', () => {
  it('server-relative coverUrl is prefixed with serverUrl and sent WITH the bearer (covers are auth-gated)', async () => {
    await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
      coverUrl: '/api/covers/volume/7',
    });
    const calls = __getFetchCalls();
    const cover = calls.find((c) => c.path?.endsWith('/cover.img'));
    expect(cover).toBeDefined();
    expect(cover!.url).toBe(`${SERVER}/api/covers/volume/7`);
    expect(cover!.headers.Authorization).toBe(`Bearer ${TOKEN}`); // /api/* is behind the auth gate
  });

  it('absolute coverUrl on the server origin (resolved /api/img) is sent WITH the bearer', async () => {
    const proxied = `${SERVER}/api/img?u=https%3A%2F%2Fexample.org%2Fc.jpg`;
    await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
      coverUrl: proxied,
    });
    const cover = __getFetchCalls().find((c) => c.path?.endsWith('/cover.img'));
    expect(cover!.url).toBe(proxied);
    expect(cover!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('a look-alike host that only starts with the server URL gets NO auth header', async () => {
    const lookAlike = `${SERVER}.evil.example/api/img?u=x`;
    await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
      coverUrl: lookAlike,
    });
    const cover = __getFetchCalls().find((c) => c.path?.endsWith('/cover.img'));
    expect(cover!.headers.Authorization).toBeUndefined();
  });

  it('absolute external CDN coverUrl is fetched as-is with NO auth header', async () => {
    const cdn = 'https://uploads.mangadex.org/covers/abc/def.jpg';
    await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
      coverUrl: cdn,
    });
    const calls = __getFetchCalls();
    const cover = calls.find((c) => c.path?.endsWith('/cover.img'));
    expect(cover).toBeDefined();
    expect(cover!.url).toBe(cdn); // no serverUrl prefix
    expect(cover!.headers.Authorization).toBeUndefined(); // never leak the server token
  });
});

describe('downloadReadable — pdf', () => {
  it('fetches the single pdf file URL to doc.pdf', async () => {
    const res = await downloadReadable({
      manifest: pdfManifest,
      serverUrl: SERVER,
      token: TOKEN,
    });
    expect(res.ok).toBe(true);
    const calls = __getFetchCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${SERVER}/api/reader/pdf/99`);
    expect(calls[0]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    if (res.ok) {
      // localPaths are now RELATIVE to DocumentDir.
      expect(res.localPaths[0]).toBe('reader/page_file_99/doc.pdf');
    }
  });
});

describe('downloadReadable — mobi/azw3', () => {
  it('fetches the whole ebook file from the download route to book.<fmt>', async () => {
    const res = await downloadReadable({
      manifest: mobiManifest,
      serverUrl: SERVER,
      token: TOKEN,
    });
    expect(res.ok).toBe(true);
    const calls = __getFetchCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${SERVER}/api/reader/ebook/77/download`);
    expect(calls[0]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    if (res.ok) {
      expect(res.localPaths[0]).toBe('reader/page_file_77/book.mobi');
    }
  });
});

describe('downloadReadable — audio', () => {
  it('fetches each track URL to track-<idx> paths', async () => {
    const res = await downloadReadable({
      manifest: audioManifest,
      serverUrl: SERVER,
      token: TOKEN,
    });
    expect(res.ok).toBe(true);
    const calls = __getFetchCalls();
    expect(calls).toHaveLength(2);
    expect(calls.map((c) => c.url)).toEqual([
      `${SERVER}/api/reader/audio/100`,
      `${SERVER}/api/reader/audio/101`,
    ]);
    if (res.ok) expect(res.localPaths).toHaveLength(2);
  });
});

describe('downloadReadable — epub', () => {
  const DIR = '/mock/Documents/reader/page_file_7/epub';
  const ENTRIES = [
    { path: 'mimetype', size: 20 },
    { path: 'OEBPS/content.opf', size: 100 },
    { path: 'OEBPS/Text/ch01.xhtml', size: 300 },
    { path: 'OEBPS/Images/cover.jpg', size: 4000 },
  ];
  const html =
    '<?xml version="1.0"?><!-- <head> --><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body/></html>';

  /** A fake per-file fetch that "writes" the listed size (or a wrong one). */
  function fakeFetch(sizes: Record<string, number> = {}, docs: Record<string, string> = {}) {
    const urls: string[] = [];
    const fetchFile = jest.fn(
      async (
        url: string,
        _h: Record<string, string>,
        savePath: string,
        onBytes: (r: number, t: number) => void,
      ) => {
        urls.push(url);
        const entryPath = decodeURIComponent(url.split('path=')[1] ?? '');
        const listed = ENTRIES.find((e) => e.path === entryPath)?.size ?? 10;
        const size = sizes[entryPath] ?? listed;
        __setFileSize(savePath, size);
        __setExists(savePath, true);
        if (/\.x?html?$/.test(entryPath)) {
          // The real file is written as bytes; the mock keeps the base64.
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          await require('react-native-blob-util').default.fs.writeFile(
            savePath,
            btoa(docs[entryPath] ?? html),
            'base64',
          );
        }
        onBytes(size, size);
        return savePath;
      },
    );
    return { fetchFile, urls };
  }

  const fetchJson = (body: unknown, status = 200) => jest.fn(async () => ({ status, body }));

  it('lists the entries, fetches each from the resource route, writes the sidecar last', async () => {
    const { fetchFile, urls } = fakeFetch();
    const json = fetchJson({ entries: ENTRIES, totalBytes: 4420 });
    const progress: number[] = [];
    const res = await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile,
      fetchJson: json,
      onProgress: (pct) => progress.push(pct),
    });
    expect(res).toEqual({ ok: true, localPaths: ['reader/page_file_7/epub'] });
    expect(json).toHaveBeenCalledWith(`${SERVER}/api/reader/epub/7/entries`, {
      Authorization: `Bearer ${TOKEN}`,
    });
    expect(urls).toEqual(
      ENTRIES.map((e) => `${SERVER}/api/reader/epub/7/resource?path=${encodeURIComponent(e.path)}`),
    );
    expect(fetchFile.mock.calls.map((c) => c[2])).toEqual(ENTRIES.map((e) => `${DIR}/${e.path}`));
    // Byte-weighted progress ends at 100.
    expect(progress.at(-1)).toBe(100);
    expect(progress.slice(0, -1).every((p) => p <= 99)).toBe(true);
    const written = Object.keys(__getWritten());
    const sidecar = offlineManifestPath('page:file:7');
    expect(written.at(-1)).toBe(sidecar);
    const parsed = JSON.parse(__getWritten()[sidecar]!);
    expect(parsed).toMatchObject({
      type: 'epub',
      localPaths: ['reader/page_file_7/epub'],
      entryCount: 4,
      totalBytes: 4420,
    });
  });

  it('pins the script-blocking CSP in book documents, past a spoofed <head>', async () => {
    const { fetchFile } = fakeFetch();
    await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile,
      fetchJson: fetchJson({ entries: ENTRIES, totalBytes: 4420 }),
    });
    const doc = atob(__getWritten()[`${DIR}/OEBPS/Text/ch01.xhtml`]!);
    expect(doc).toContain(`<head>${EPUB_CSP_META}<title>`);
    expect(doc.startsWith('<?xml version="1.0"?><!-- <head> --><html')).toBe(true);
    expect(doc.match(/Content-Security-Policy/g)).toHaveLength(1);
  });

  it('patches .html chapters as HTML', async () => {
    const entries = [
      { path: 'OEBPS/ch1.html', size: 50 },
      { path: 'OEBPS/ch2.xhtml', size: 50 },
    ];
    const sizes = { 'OEBPS/ch1.html': 50, 'OEBPS/ch2.xhtml': 50 };
    const ok = fakeFetch(sizes, { 'OEBPS/ch1.html': '<!DOCTYPE html><title>a</title><p>x' });
    const res = await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile: ok.fetchFile,
      fetchJson: fetchJson({ entries, totalBytes: 100 }),
    });
    expect(res).toEqual({ ok: true, localPaths: ['reader/page_file_7/epub'] });
    expect(atob(__getWritten()[`${DIR}/OEBPS/ch1.html`]!)).toBe(
      `<!DOCTYPE html>${EPUB_CSP_META}<title>a</title><p>x`,
    );
  });

  it('saves the rest when some spine pages cannot be protected, and says which', async () => {
    const book: ReaderManifest = {
      ...epubManifest,
      opfDir: 'OEBPS',
      spine: [
        { idx: 0, href: 'ch1.xhtml' },
        { idx: 1, href: 'empty.xhtml' },
        { idx: 2, href: 'soup.xhtml' },
        { idx: 3, href: 'plate.jpg' },
      ],
    };
    const entries = [
      { path: 'OEBPS/ch1.xhtml', size: 50 },
      { path: 'OEBPS/empty.xhtml', size: 50 },
      { path: 'OEBPS/soup.xhtml', size: 50 },
      { path: 'OEBPS/plate.jpg', size: 50 },
      { path: 'OEBPS/nav.xhtml', size: 50 }, // not in the spine, no namespace
    ];
    const sizes = Object.fromEntries(entries.map((e) => [e.path, 50]));
    const { fetchFile } = fakeFetch(sizes, {
      'OEBPS/empty.xhtml': '   ',
      'OEBPS/soup.xhtml': '<html><body><p>tag soup',
      'OEBPS/nav.xhtml': '<html><body><nav/></body></html>',
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnbu = require('react-native-blob-util').default;
    await rnbu.fs.writeFile(`${DIR}/OEBPS/plate.jpg`, btoa('\xff\xd8\xff\xe0JFIF'), 'base64');
    const res = await downloadReadable({
      manifest: book,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile,
      fetchJson: fetchJson({ entries, totalBytes: 250 }),
    });
    expect(res).toEqual({
      ok: true,
      localPaths: ['reader/page_file_7/epub'],
      skipped: ['OEBPS/empty.xhtml', 'OEBPS/soup.xhtml'],
    });
    // An image page is shown through an <img> wrapper, not skipped.
    expect(__getWritten()[`${DIR}/OEBPS/plate.jpg.bk.xhtml`]).toContain('<img src="plate.jpg"');
    // The skipped pages are safe placeholders; the nav file is left alone.
    for (const p of ['empty.xhtml', 'soup.xhtml']) {
      expect(__getWritten()[`${DIR}/OEBPS/${p}`]).toContain('couldn\u2019t be prepared');
    }
    expect(atob(__getWritten()[`${DIR}/OEBPS/nav.xhtml`]!)).toBe(
      '<html><body><nav/></body></html>',
    );
    const sidecar = JSON.parse(__getWritten()[offlineManifestPath('page:file:7')]!);
    expect(sidecar.skippedEntries).toEqual(['OEBPS/empty.xhtml', 'OEBPS/soup.xhtml']);
  });

  it('refuses the book only when no spine page can be protected', async () => {
    const book: ReaderManifest = { ...epubManifest, spine: [{ idx: 0, href: 'a.xhtml' }] };
    const entries = [{ path: 'a.xhtml', size: 50 }];
    const res = await downloadReadable({
      manifest: book,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile: fakeFetch({ 'a.xhtml': 50 }, { 'a.xhtml': '<html><head/></html>' }).fetchFile,
      fetchJson: fetchJson({ entries, totalBytes: 50 }),
    });
    expect(res).toEqual({ ok: false, reason: 'unsafe-epub' });
    expect(__getWritten()[offlineManifestPath('page:file:7')]).toBeUndefined();
  });

  it('starts an entry over when the copy on disk is bigger than listed', async () => {
    __setExists(`${DIR}/OEBPS/content.opf`, true);
    __setFileSize(`${DIR}/OEBPS/content.opf`, 150); // listed 100
    const { fetchFile } = fakeFetch();
    await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile,
      fetchJson: fetchJson({ entries: ENTRIES, totalBytes: 4420 }),
    });
    expect(__getUnlinked()).toContain(`${DIR}/OEBPS/content.opf`);
  });

  it('gives an SVG spine item an image wrapper page', async () => {
    const svgBook: ReaderManifest = {
      ...epubManifest,
      opfDir: 'OEBPS',
      spine: [{ idx: 0, href: 'p%201.svg' }],
    };
    const entries = [{ path: 'OEBPS/p 1.svg', size: 40 }];
    const res = await downloadReadable({
      manifest: svgBook,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile: fakeFetch({ 'OEBPS/p 1.svg': 40 }).fetchFile,
      fetchJson: fetchJson({ entries, totalBytes: 40 }),
    });
    expect(res).toEqual({ ok: true, localPaths: ['reader/page_file_7/epub'] });
    const page = __getWritten()[`${DIR}/OEBPS/p 1.svg.bk.xhtml`]!;
    expect(page).toContain(EPUB_CSP_META);
    expect(page).toContain('<img src="p%201.svg"');
  });

  it('counts only the missing bytes against free space on a resume', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnbu = require('react-native-blob-util').default;
    rnbu.fs.df = jest.fn(async () => ({ free: 1000, total: 1_000_000 }));
    try {
      // cover.jpg (4000 bytes) is already on disk: 420 bytes remain.
      __setExists(`${DIR}/OEBPS/Images/cover.jpg`, true);
      __setFileSize(`${DIR}/OEBPS/Images/cover.jpg`, 4000);
      const res = await downloadReadable({
        manifest: epubManifest,
        serverUrl: SERVER,
        token: TOKEN,
        fetchFile: fakeFetch().fetchFile,
        fetchJson: fetchJson({ entries: ENTRIES, totalBytes: 4420 }),
      });
      expect(res.ok).toBe(true);
    } finally {
      delete rnbu.fs.df;
    }
  });

  it('skips entries already on disk at their listed size (resume per entry)', async () => {
    __setExists(`${DIR}/mimetype`, true);
    __setFileSize(`${DIR}/mimetype`, 20);
    __setExists(`${DIR}/OEBPS/Images/cover.jpg`, true);
    __setFileSize(`${DIR}/OEBPS/Images/cover.jpg`, 1234); // partial: fetched again
    const { fetchFile, urls } = fakeFetch();
    const res = await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile,
      fetchJson: fetchJson({ entries: ENTRIES, totalBytes: 4420 }),
    });
    expect(res.ok).toBe(true);
    expect(urls.some((u) => u.endsWith('path=mimetype'))).toBe(false);
    expect(urls.some((u) => u.endsWith(encodeURIComponent('OEBPS/Images/cover.jpg')))).toBe(true);
  });

  it('a size mismatch fails the download, deletes that file and writes no sidecar', async () => {
    const { fetchFile } = fakeFetch({ 'OEBPS/content.opf': 42 });
    const res = await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile,
      fetchJson: fetchJson({ entries: ENTRIES, totalBytes: 4420 }),
    });
    expect(res).toEqual({ ok: false, reason: 'size-mismatch' });
    expect(__getUnlinked()).toContain(`${DIR}/OEBPS/content.opf`);
    expect(__getWritten()[offlineManifestPath('page:file:7')]).toBeUndefined();
  });

  it.each([
    ['../evil.xhtml'],
    ['OEBPS/../../evil'],
    ['/etc/passwd'],
    ['OEBPS\\evil'],
    ['C:/evil'],
    ['OEBPS//x'],
  ])('refuses the whole book for the unsafe entry %s (zip-slip)', async (bad) => {
    const { fetchFile } = fakeFetch();
    const res = await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile,
      fetchJson: fetchJson({ entries: [...ENTRIES, { path: bad, size: 1 }], totalBytes: 1 }),
    });
    expect(res).toEqual({ ok: false, reason: 'unsafe-epub' });
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('refuses more than the entry cap', async () => {
    const many = Array.from({ length: MAX_EPUB_ENTRIES + 1 }, (_, i) => ({
      path: `f${i}`,
      size: 1,
    }));
    const res = await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile: fakeFetch().fetchFile,
      fetchJson: fetchJson({ entries: many, totalBytes: many.length }),
    });
    expect(res).toEqual({ ok: false, reason: 'unsafe-epub' });
  });

  it.each([
    [404, { error: 'not found' }, 'epub-file-missing'],
    [404, null, 'epub-server-outdated'],
    [403, { error: 'x' }, 'forbidden'],
    [415, { error: 'x' }, 'unsupported-readable'],
    [500, { error: 'x' }, 'download-failed'],
  ])('maps an entries %i (body %j) to %s', async (status, body, reason) => {
    const res = await downloadReadable({
      manifest: epubManifest,
      serverUrl: SERVER,
      token: TOKEN,
      fetchFile: fakeFetch().fetchFile,
      fetchJson: fetchJson(body, status),
    });
    expect(res).toEqual({ ok: false, reason });
  });

  it('refuses a book bigger than the free space (with 10% headroom)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnbu = require('react-native-blob-util').default;
    rnbu.fs.df = jest.fn(async () => ({ free: 4500, total: 1_000_000 }));
    try {
      const { fetchFile } = fakeFetch();
      const res = await downloadReadable({
        manifest: epubManifest,
        serverUrl: SERVER,
        token: TOKEN,
        fetchFile,
        fetchJson: fetchJson({ entries: ENTRIES, totalBytes: 4420 }),
      });
      expect(res).toEqual({ ok: false, reason: 'insufficient-storage' });
      expect(fetchFile).not.toHaveBeenCalled();
    } finally {
      delete rnbu.fs.df;
    }
  });
});

describe('isEpubEntryErrorBody', () => {
  it('a text/html 200 is a chapter; status and JSON error bodies decide', () => {
    expect(isEpubEntryErrorBody(200, 'text/html; charset=utf-8', 'OEBPS/ch1.html')).toBe(false);
    expect(isEpubEntryErrorBody(200, 'application/json', 'OEBPS/ch1.html')).toBe(true);
    expect(isEpubEntryErrorBody(200, 'application/json', 'OEBPS/data.json')).toBe(false);
    expect(isEpubEntryErrorBody(404, 'application/octet-stream', 'OEBPS/a.css')).toBe(true);
    expect(isEpubEntryErrorBody(500, 'text/html', 'OEBPS/ch1.html')).toBe(true);
  });
});

describe('spineEntryPath agrees with the shared epubEntryPath (R7-1)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { epubEntryPath } = require('@bookkeeprr/logic');
  it.each([
    ['ordinary escape', 'OEBPS', 'Text/ch%201.xhtml'],
    ['literal % in the OPF folder', 'OE%20BPS', 'ch1.xhtml'],
    ['a segment decoding to /', 'OEBPS', 'a%2Fb.xhtml'],
    ['a malformed escape', 'OEBPS', '100%.xhtml'],
    ['a resolved .. inside the book', 'OEBPS/content', '../Text/ch1.xhtml'],
    ['unicode', 'OEBPS', 'Pages/ch%203%20(it%27s)%20%C3%A9.html'],
  ])('%s', (_name, dir, href) => {
    expect(spineEntryPath(dir, href)).toBe(epubEntryPath(dir, href));
  });

  it('is stricter only where a path would leave the book', () => {
    expect(epubEntryPath('OEBPS', '%2e%2e/%2e%2e/x')).toBe('x');
    expect(spineEntryPath('OEBPS', '%2e%2e/%2e%2e/x')).toBeNull();
    expect(spineEntryPath(undefined, '../x')).toBeNull();
  });
});

describe('spineEntryPath', () => {
  it('decodes, resolves .. inside the book, and refuses escaping it', () => {
    expect(spineEntryPath('OEBPS', 'Text/ch%201.xhtml#x')).toBe('OEBPS/Text/ch 1.xhtml');
    expect(spineEntryPath('OEBPS/content', '../Text/ch1.xhtml')).toBe('OEBPS/Text/ch1.xhtml');
    expect(spineEntryPath('OEBPS', '%2e%2e/%2e%2e/secret')).toBeNull();
    // As the server: an escape that decodes to / or is malformed stays as written.
    expect(spineEntryPath(undefined, '..%2Fx')).toBe('..%2Fx');
    expect(spineEntryPath('OEBPS', 'a%ZZ')).toBe('OEBPS/a%ZZ');
  });
});

describe('sweepOrphanOfflineDirs', () => {
  const NOW = Date.now() + 60 * 60 * 1000; // an hour after the mock's mtimes

  it('removes old folders with no sidecar and no store entry, and the old _runtime', async () => {
    __setDirContents('/mock/Documents/reader', ['_runtime', 'kept', 'live', 'orphan', '_other']);
    __setExists('/mock/Documents/reader/kept/offline.json', true);
    const removed = await sweepOrphanOfflineDirs(new Set(['live']), NOW);
    expect(removed.sort()).toEqual(['_runtime', 'orphan']);
    expect(__getUnlinked()).toEqual(
      expect.arrayContaining(['/mock/Documents/reader/orphan', '/mock/Documents/reader/_runtime']),
    );
  });

  it('leaves a fresh folder alone, and asks the store again before removing', async () => {
    __setDirContents('/mock/Documents/reader', ['fresh', 'started-meanwhile']);
    expect(await sweepOrphanOfflineDirs(new Set(), Date.now())).toEqual([]);
    const live = jest.fn(() => new Set(['started-meanwhile']));
    expect(await sweepOrphanOfflineDirs(live, NOW)).toEqual(['fresh']);
    expect(live).toHaveBeenCalled();
  });

  it('cleans stream chunk files the MOBI reader left in the cache', async () => {
    __setDirContents('/mock/Caches', ['bk-book-chunk-a-1', 'other.tmp']);
    expect(await sweepChunkLeftovers(NOW)).toBe(1);
    expect(__getUnlinked()).toContain('/mock/Caches/bk-book-chunk-a-1');
    expect(__getUnlinked()).not.toContain('/mock/Caches/other.tmp');
  });
});

describe('isSafeEntryPath', () => {
  it('accepts ordinary nested entries and rejects long segments', () => {
    expect(isSafeEntryPath('OEBPS/Text/ch01.xhtml')).toBe(true);
    expect(isSafeEntryPath('META-INF/container.xml')).toBe(true);
    expect(isSafeEntryPath(`a/${'x'.repeat(256)}`)).toBe(false);
    expect(isSafeEntryPath(`a/${'é'.repeat(128)}`)).toBe(false);
  });
});

describe('downloadReadable — error handling', () => {
  it('returns { ok:false } when a fetch throws', async () => {
    __failNextFetch(new Error('boom'));
    const res = await downloadReadable({
      manifest: comicsManifest,
      serverUrl: SERVER,
      token: TOKEN,
    });
    expect(res.ok).toBe(false);
  });
});

describe('deleteOfflineReadable', () => {
  it('unlinks the readable directory', async () => {
    await deleteOfflineReadable('page:file:42');
    expect(__getUnlinked()).toContain('/mock/Documents/reader/page_file_42');
  });
});

describe('rnbuFetchFile cancellation plumbing', () => {
  it('registers a cancel via onTask that aborts the in-flight native fetch', async () => {
    // The next fetch hangs until cancelled (mirrors a suspended NSURLSession).
    __holdNextFetch();
    let cancel: (() => void) | undefined;
    const p = rnbuFetchFile(
      'http://x/page-0',
      { Authorization: 'Bearer t' },
      '/d/page-0',
      () => {},
      (c) => {
        cancel = c;
      },
    );
    // onTask handed us the task's cancel.
    expect(typeof cancel).toBe('function');
    // Invoking it rejects the hanging fetch (the partial would stay on disk).
    cancel!();
    await expect(p).rejects.toThrow(/canceled/);
  });
});

describe('rnbuDownloadConfig', () => {
  const orig = Platform.OS;
  afterEach(() => {
    (Platform as { OS: string }).OS = orig;
  });

  it('uses a background NSURLSession and NO request timeout on iOS', () => {
    (Platform as { OS: string }).OS = 'ios';
    const cfg = rnbuDownloadConfig('/docs/reader/x/page-0');
    expect(cfg).toEqual({ path: '/docs/reader/x/page-0', IOSBackgroundTask: true });
    expect('timeout' in cfg).toBe(false);
  });

  it('uses the foreground data task with a 60s timeout off iOS', () => {
    (Platform as { OS: string }).OS = 'android';
    const cfg = rnbuDownloadConfig('/docs/reader/x/page-0');
    expect(cfg).toEqual({ path: '/docs/reader/x/page-0', timeout: 60_000 });
    expect('IOSBackgroundTask' in cfg).toBe(false);
  });
});
