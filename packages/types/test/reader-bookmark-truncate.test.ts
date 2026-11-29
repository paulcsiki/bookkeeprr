import { describe, expect, it } from 'vitest';
import {
  BOOKMARK_EXCERPT_MAX,
  BOOKMARK_LABEL_MAX,
  CreateReaderBookmarkSchema,
  truncateBookmarkText,
} from '../src/reader';

describe('truncateBookmarkText', () => {
  it('leaves short text alone', () => {
    expect(truncateBookmarkText('Chapter 2', 200)).toBe('Chapter 2');
  });
  it('cuts long text to the limit with an ellipsis', () => {
    const out = truncateBookmarkText('a'.repeat(250), 200);
    expect(out).toHaveLength(200);
    expect(out.endsWith('…')).toBe(true);
  });
  it('never splits a surrogate pair', () => {
    const out = truncateBookmarkText(`${'a'.repeat(198)}\u{1F600}tail`, 200);
    expect(out).toBe(`${'a'.repeat(198)}…`);
  });
});

describe('CreateReaderBookmarkSchema', () => {
  it('truncates an over-long label and excerpt instead of rejecting', () => {
    const body = CreateReaderBookmarkSchema.parse({
      position: 0.5,
      label: `Chapter 12: ${'x'.repeat(400)}`,
      excerpt: 'y'.repeat(900),
    });
    expect(body.label).toHaveLength(BOOKMARK_LABEL_MAX);
    expect(body.label.endsWith('…')).toBe(true);
    expect(body.excerpt).toHaveLength(BOOKMARK_EXCERPT_MAX);
  });
  it('still rejects an empty label', () => {
    expect(CreateReaderBookmarkSchema.safeParse({ position: 0.5, label: '  ' }).success).toBe(
      false,
    );
  });
});
