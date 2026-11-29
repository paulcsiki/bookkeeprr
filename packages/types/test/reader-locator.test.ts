import { describe, expect, it } from 'vitest';
import { CreateReaderBookmarkSchema, LocatorSchema } from '../src/reader';

describe('LocatorSchema (EPUB)', () => {
  it('keeps the optional scrollFrac on a spine locator', () => {
    expect(LocatorSchema.parse({ spineIdx: 2, pageInItem: 0, scrollFrac: 0.4 })).toEqual({
      spineIdx: 2,
      pageInItem: 0,
      scrollFrac: 0.4,
    });
  });

  it('still accepts a spine locator without scrollFrac (paged mode / mobile)', () => {
    expect(LocatorSchema.parse({ spineIdx: 2, pageInItem: 3 })).toEqual({
      spineIdx: 2,
      pageInItem: 3,
    });
  });

  it('a bookmark body keeps scrollFrac', () => {
    const body = CreateReaderBookmarkSchema.parse({
      position: 0.3,
      locator: { spineIdx: 1, pageInItem: 0, scrollFrac: 0.5 },
      label: 'Chapter 2',
    });
    expect(body.locator).toEqual({ spineIdx: 1, pageInItem: 0, scrollFrac: 0.5 });
  });
});
