/** @vitest-environment jsdom */
import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { SuwayomiThumb } from '@/components/suwayomi/SuwayomiThumb';

// Regression: the shared `.cv` rule (width/height 100%, unlayered) beats size
// utilities put on the cover itself, so a thumb sized through `className`
// collapsed to zero height and squeezed the title/score next to it to nothing.
describe('SuwayomiThumb', () => {
  afterEach(cleanup);

  it('sizes a wrapper and lets the cover fill it', () => {
    const { container } = render(
      <SuwayomiThumb url="/api/v1/manga/1/thumbnail" title="One Piece" className="h-16 w-11" />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.classList.contains('cv')).toBe(false);
    expect(root.className).toContain('h-16');
    expect(root.className).toContain('w-11');
    expect(root.className).toContain('relative');
    expect(root.className).toContain('overflow-hidden');
    const cv = root.querySelector('.cv') as HTMLElement;
    expect(cv).not.toBeNull();
    expect(cv.className).not.toContain('h-16');
    expect(cv.querySelector('img')?.getAttribute('src')).toBe(
      '/api/suwayomi/thumbnail?u=%2Fapi%2Fv1%2Fmanga%2F1%2Fthumbnail',
    );
  });

  it('fills its parent when no size is given', () => {
    const { container } = render(<SuwayomiThumb url={null} title="X" />);
    expect((container.firstElementChild as HTMLElement).className).toContain('size-full');
  });
});
