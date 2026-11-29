import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { listEpubEntries, parseEpub, readEpubResource } from '@/server/reader/formats/epub';

const EPUB = resolve(__dirname, '../../fixtures/reader/sample.epub');
const EPUB_NS = resolve(__dirname, '../../fixtures/reader/sample-ns-opf.epub');
const EPUB_HOSTILE = resolve(__dirname, '../../fixtures/reader/sample-hostile.epub');

describe('epub adapter', () => {
  it('parses spine + toc + opfDir', async () => {
    const m = await parseEpub(EPUB);
    expect(m.opfDir).toBe('OEBPS');
    expect(m.spine.map((s) => s.href)).toEqual(['ch1.xhtml', 'ch2.xhtml']);
    expect(m.toc.length).toBe(2);
    expect(m.toc[0]!.label).toBe('Chapter One');
  });

  // Regression: an OPF whose package elements use a namespace prefix
  // (<opf:manifest>, <opf:item>, <opf:spine>, <opf:itemref>) is valid per spec.
  // The parser used to match only unprefixed tags, so the spine came back empty
  // and the health-check rejected the (perfectly readable) book as `empty-epub`
  // — e.g. the real "Terciel and Elinor" EPUB.
  it('parses an OPF with namespace-prefixed package elements', async () => {
    const m = await parseEpub(EPUB_NS);
    expect(m.spine.map((s) => s.href)).toEqual(['ch1.xhtml', 'ch2.xhtml']);
    expect(m.toc.length).toBe(2);
    expect(m.toc[0]!.label).toBe('Chapter One');
  });

  it('reads a spine resource with xhtml content-type', async () => {
    const r = await readEpubResource(EPUB, 'OEBPS/ch1.xhtml');
    expect(r.contentType).toMatch(/xhtml|html/);
    expect(r.buffer.toString()).toContain('<');
  });

  it('rejects an unknown / traversal entry', async () => {
    await expect(readEpubResource(EPUB, 'OEBPS/../secret')).rejects.toThrow();
    await expect(readEpubResource(EPUB, 'OEBPS/missing.xhtml')).rejects.toThrow();
  });

  it('lists file entries with uncompressed sizes that match what the resource returns', async () => {
    const { entries, totalBytes } = await listEpubEntries(EPUB);
    expect(entries.map((e) => e.path)).toContain('OEBPS/ch1.xhtml');
    expect(totalBytes).toBe(entries.reduce((n, e) => n + e.size, 0));
    for (const e of entries) {
      expect((await readEpubResource(EPUB, e.path)).buffer.length).toBe(e.size);
    }
  });

  // A spine href is a URL: `ch%203%20...` names the entry `ch 3 ...`. The TOC
  // entry must land on its chapter and the decoded name must be readable.
  it('resolves percent-encoded spine and TOC hrefs to the decoded entry name', async () => {
    const m = await parseEpub(EPUB_HOSTILE);
    const name = "OEBPS/Pages/ch 3 (it's) \u00e9 \u65e5\u672c.html";
    const idx = m.spine.findIndex((s) => s.href.includes('%20'));
    expect(idx).toBeGreaterThan(-1);
    expect(m.toc.find((t) => t.label === 'Hostile Three')?.spineIdx).toBe(idx);
    const { entries } = await listEpubEntries(EPUB_HOSTILE);
    expect(entries.map((e) => e.path)).toContain(name);
    expect((await readEpubResource(EPUB_HOSTILE, name)).buffer.length).toBeGreaterThan(0);
  });
});
