import { offsetForFraction, scrollFraction } from '@/features/library/libraryPlace';

describe('library place scroll maths', () => {
  it('maps an offset to a fraction of the scrollable height', () => {
    expect(scrollFraction(0, 2000, 800)).toBe(0);
    expect(scrollFraction(600, 2000, 800)).toBe(0.5);
    expect(scrollFraction(1200, 2000, 800)).toBe(1);
  });

  it('clamps overscroll and treats an unscrollable page as the top', () => {
    expect(scrollFraction(-40, 2000, 800)).toBe(0);
    expect(scrollFraction(5000, 2000, 800)).toBe(1);
    expect(scrollFraction(10, 700, 800)).toBe(0);
  });

  it('maps a fraction back to an offset in a container of another size', () => {
    expect(offsetForFraction(0.5, 3000, 800)).toBe(1100);
    expect(offsetForFraction(1, 1500, 700)).toBe(800);
    expect(offsetForFraction(2, 1500, 700)).toBe(800);
    expect(offsetForFraction(0.5, 600, 800)).toBe(0);
  });
});
