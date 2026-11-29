import { describe, expect, it, vi } from 'vitest';
import { scrollBeforeTurn } from '@/components/reader/lib/scroll-first';

const el = (scrollTop: number) => ({
  scrollTop,
  clientHeight: 500,
  scrollHeight: 1200,
  scrollBy: vi.fn(),
});

describe('scrollBeforeTurn', () => {
  it('scrolls down while the page has more below, then lets the page turn', () => {
    const a = el(0);
    expect(scrollBeforeTurn(a, 'next')).toBe(true);
    expect(a.scrollBy).toHaveBeenCalledWith({ top: 450 });
    expect(scrollBeforeTurn(el(700), 'next')).toBe(false);
  });
  it('scrolls up while the page has more above, then lets the page turn', () => {
    expect(scrollBeforeTurn(el(300), 'prev')).toBe(true);
    expect(scrollBeforeTurn(el(0), 'prev')).toBe(false);
  });
  it('does nothing without a scroller', () => {
    expect(scrollBeforeTurn(null, 'next')).toBe(false);
  });
});
