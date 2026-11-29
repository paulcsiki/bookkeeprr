import {
  isEpubEntryErrorBody,
  resumableFetchFile,
  type ResumeDeps,
} from '@/features/reader/lib/offline-download';

function makeDeps(over: Partial<ResumeDeps> = {}): ResumeDeps & {
  calls: { rangeHeader: string | undefined; fetchedTo: string[]; appended: [string, string][] };
} {
  const calls: {
    rangeHeader: string | undefined;
    fetchedTo: string[];
    appended: [string, string][];
  } = {
    rangeHeader: undefined,
    fetchedTo: [],
    appended: [],
  };
  const deps: ResumeDeps = {
    statSize: over.statSize ?? (async () => 0),
    exists: over.exists ?? (async () => false),
    unlink: over.unlink ?? (async () => {}),
    appendFile:
      over.appendFile ??
      (async (dest, src) => {
        calls.appended.push([dest, src]);
      }),
    finalSize: over.finalSize ?? (async () => 0),
    // fetchToPath returns { status, total } and records the Range header it saw.
    fetchToPath:
      over.fetchToPath ??
      (async (_url, headers, path, _onBytes) => {
        calls.rangeHeader = headers['Range'];
        calls.fetchedTo.push(path);
        return { status: 200, total: 0 };
      }),
  };
  return Object.assign(deps, { calls });
}

describe('resumableFetchFile', () => {
  it('fresh file (no partial): normal GET to savePath, no Range header', async () => {
    const d = makeDeps({ statSize: async () => 0 });
    await resumableFetchFile(
      'http://x/f',
      { Authorization: 'Bearer t' },
      '/p/f',
      () => {},
      undefined,
      d,
    );
    expect(d.calls.rangeHeader).toBeUndefined();
    expect(d.calls.fetchedTo).toEqual(['/p/f']); // straight to savePath
  });

  it('partial on disk + 206: sends Range, fetches remainder to .part, appends, verifies total', async () => {
    const d = makeDeps({
      statSize: async () => 100_000,
      fetchToPath: async (_u, headers, path) => {
        // record Range + that the remainder went to the .part file
        d.calls.rangeHeader = headers['Range'];
        d.calls.fetchedTo.push(path);
        return { status: 206, total: 250_000 };
      },
      finalSize: async () => 250_000, // after append, on-disk size == total
    });
    const out = await resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d);
    expect(d.calls.rangeHeader).toBe('bytes=100000-');
    expect(d.calls.fetchedTo).toEqual(['/p/f.part']);
    expect(d.calls.appended).toEqual([['/p/f', '/p/f.part']]);
    expect(out).toBe('/p/f');
  });

  it('416 (already complete): skips — Range request is made but no append, file untouched', async () => {
    let remainderFetched = false;
    const d = makeDeps({
      statSize: async () => 250_000,
      fetchToPath: async (_u, _h, path) => {
        if (path.endsWith('.part')) remainderFetched = true;
        return { status: 416, total: 250_000 };
      },
    });
    const out = await resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d);
    // The Range request goes to the .part probe path, but 416 means already done.
    expect(remainderFetched).toBe(true);
    expect(d.calls.appended).toEqual([]);
    expect(out).toBe('/p/f');
  });

  it('200 on a Range request (server ignored range): overwrites savePath from 0', async () => {
    const d = makeDeps({
      statSize: async () => 100_000,
      fetchToPath: async (_u, _h, path) => {
        d.calls.fetchedTo.push(path);
        return { status: 200, total: 250_000 };
      },
    });
    await resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d);
    // The 200-on-range path fetches to .part first, then re-fetches to savePath.
    expect(d.calls.fetchedTo).toEqual(['/p/f.part', '/p/f']);
    expect(d.calls.appended).toEqual([]);
  });

  it('206 then size mismatch: re-fetches the whole file from 0 once', async () => {
    let calls = 0;
    const d = makeDeps({
      statSize: async () => 100_000,
      fetchToPath: async (_u, _h, path) => {
        calls++;
        if (path.endsWith('.part')) return { status: 206, total: 250_000 };
        return { status: 200, total: 250_000 }; // the fallback full re-fetch
      },
      finalSize: async () => 999, // wrong — mismatch triggers re-fetch
    });
    await resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d);
    expect(calls).toBe(2); // remainder + a from-0 re-fetch (exactly once, no infinite loop)
  });

  describe('error bodies are never kept or resumed onto (ML2-2)', () => {
    function recordingDeps(over: Partial<ResumeDeps>) {
      const unlinked: string[] = [];
      const d = makeDeps({
        unlink: async (p) => {
          unlinked.push(p);
        },
        ...over,
      });
      return Object.assign(d, { unlinked });
    }

    it('a fresh download that answers an error deletes what was written and throws', async () => {
      const d = recordingDeps({
        fetchToPath: async () => ({ status: 401, total: 30, contentType: 'application/json' }),
      });
      await expect(
        resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d),
      ).rejects.toThrow('401');
      expect(d.unlinked).toContain('/p/f');
    });

    it('a 200 that carries a JSON or HTML body is treated as an error', async () => {
      for (const contentType of ['application/json; charset=utf-8', 'text/html']) {
        const d = recordingDeps({
          fetchToPath: async () => ({ status: 200, total: 300, contentType }),
        });
        await expect(
          resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d),
        ).rejects.toThrow();
        expect(d.unlinked).toContain('/p/f');
      }
    });

    it('a tiny leftover (an old error body) is started over, never resumed with Range', async () => {
      const d = recordingDeps({
        statSize: async () => 30,
        fetchToPath: async (_u, headers, path) => {
          d.calls.rangeHeader = headers['Range'];
          d.calls.fetchedTo.push(path);
          return { status: 200, total: 250_000, contentType: 'application/pdf' };
        },
      });
      await resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d);
      expect(d.calls.rangeHeader).toBeUndefined();
      expect(d.calls.fetchedTo).toEqual(['/p/f']);
      expect(d.unlinked).toContain('/p/f');
      expect(d.calls.appended).toEqual([]);
    });

    it('a resume that answers an error drops the .part and never appends it', async () => {
      const d = recordingDeps({
        statSize: async () => 100_000,
        fetchToPath: async () => ({ status: 500, total: 0, contentType: 'application/json' }),
      });
      await expect(
        resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d),
      ).rejects.toThrow('500');
      expect(d.unlinked).toContain('/p/f.part');
      expect(d.calls.appended).toEqual([]);
    });

    it('a 206 carrying an error body is not appended', async () => {
      const d = recordingDeps({
        statSize: async () => 100_000,
        fetchToPath: async () => ({ status: 206, total: 250_000, contentType: 'text/html' }),
      });
      await expect(
        resumableFetchFile('http://x/f', {}, '/p/f', () => {}, undefined, d),
      ).rejects.toThrow();
      expect(d.calls.appended).toEqual([]);
      expect(d.unlinked).toContain('/p/f.part');
    });
  });
});

describe('resumableFetchFile with an EPUB entry error rule', () => {
  it('keeps a text/html 200 (an .html chapter) but drops a JSON error body', async () => {
    const unlinked: string[] = [];
    const html = makeDeps({
      fetchToPath: async () => ({ status: 200, total: 50, contentType: 'text/html' }),
      unlink: async (p) => {
        unlinked.push(p);
      },
    });
    await expect(
      resumableFetchFile('http://x/f', {}, '/p/ch1.html', () => {}, undefined, {
        ...html,
        isError: (status, ct) => isEpubEntryErrorBody(status, ct, 'OEBPS/ch1.html'),
      }),
    ).resolves.toBe('/p/ch1.html');
    expect(unlinked).toEqual([]);

    // The default rule (whole-file downloads) still treats text/html as an error page.
    await expect(
      resumableFetchFile('http://x/f', {}, '/p/doc.pdf', () => {}, undefined, html),
    ).rejects.toThrow(/download failed/);

    const json = makeDeps({
      fetchToPath: async () => ({ status: 200, total: 20, contentType: 'application/json' }),
      unlink: async (p) => {
        unlinked.push(p);
      },
    });
    await expect(
      resumableFetchFile('http://x/f', {}, '/p/ch1.html', () => {}, undefined, {
        ...json,
        isError: (status, ct) => isEpubEntryErrorBody(status, ct, 'OEBPS/ch1.html'),
      }),
    ).rejects.toThrow(/download failed/);
    expect(unlinked).toContain('/p/ch1.html');
  });
});
