import { describe, it, expect } from 'vitest';
import { currentTocIndex, navigableToc } from '@/components/reader/lib/toc';

describe('navigableToc', () => {
  it('maps EPUB entries to spine targets and drops unresolved ones', () => {
    const toc = navigableToc({
      format: 'epub',
      toc: [
        { label: 'One', href: 'a.xhtml', spineIdx: 0, depth: 0 },
        { label: 'Notes', href: 'x.xhtml' },
        { label: 'One.1', href: 'a.xhtml#s', spineIdx: 0, depth: 1 },
        { label: 'Two', href: 'b.xhtml', spineIdx: 2 },
      ],
    });
    expect(toc).toEqual([
      { label: 'One', depth: 0, target: 0 },
      { label: 'One.1', depth: 1, target: 0 },
      { label: 'Two', depth: 0, target: 2 },
    ]);
  });

  it('maps PDF outline pages to 0-based page targets', () => {
    expect(
      navigableToc({
        format: 'pdf',
        toc: [
          { label: 'Intro', href: '', page: 1 },
          { label: 'Body', href: '', page: 12, depth: 1 },
        ],
      }),
    ).toEqual([
      { label: 'Intro', depth: 0, target: 0 },
      { label: 'Body', depth: 1, target: 11 },
    ]);
  });

  it('is empty for formats without a server TOC', () => {
    expect(navigableToc({ format: 'cbz', toc: undefined })).toEqual([]);
  });
});

describe('currentTocIndex', () => {
  const entries = [
    { label: 'a', depth: 0, target: 0 },
    { label: 'a.1', depth: 1, target: 0 },
    { label: 'b', depth: 0, target: 4 },
  ];
  it('picks the last entry at or before the current target', () => {
    expect(currentTocIndex(entries, 0)).toBe(1);
    expect(currentTocIndex(entries, 3)).toBe(1);
    expect(currentTocIndex(entries, 9)).toBe(2);
  });
  it('is -1 before the first entry', () => {
    expect(currentTocIndex([{ label: 'x', depth: 0, target: 2 }], 1)).toBe(-1);
  });
});
