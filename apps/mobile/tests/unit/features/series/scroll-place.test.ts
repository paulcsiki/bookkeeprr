import { bodyScrollOf, scrollForBody } from '@/features/series/scrollPlace';

describe('series sections scroll', () => {
  it('phone: the sections scroll is the offset past the top of the tab bar', () => {
    expect(bodyScrollOf(false, 500, 320)).toBe(180);
    expect(bodyScrollOf(false, 100, 320)).toBe(0);
  });

  it('unfolded: the sections pane scroll is the sections scroll', () => {
    expect(bodyScrollOf(true, 180, 0)).toBe(180);
    expect(bodyScrollOf(true, -20, 0)).toBe(0);
  });

  it('round-trips between the two containers', () => {
    const body = bodyScrollOf(false, 900, 320);
    expect(scrollForBody(true, body, 0)).toBe(580);
    expect(scrollForBody(false, body, 320)).toBe(900);
  });

  it('keeps the top when nothing was scrolled', () => {
    expect(scrollForBody(false, 0, 320)).toBe(0);
    expect(scrollForBody(true, 0, 0)).toBe(0);
  });
});
