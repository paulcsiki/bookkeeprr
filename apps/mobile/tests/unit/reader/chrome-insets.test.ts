import { readerChromeInsets } from '@/features/reader/lib/chrome-insets';

describe('reader chrome insets', () => {
  it('clears the 76pt tablet top bar (iPad Pro: 24pt status inset)', () => {
    const { top } = readerChromeInsets(true, { top: 24, bottom: 20 });
    expect(top).toBeGreaterThan(76 + 24);
  });
  it('clears the tablet bottom bar', () => {
    const { bottom } = readerChromeInsets(true, { top: 24, bottom: 20 });
    expect(bottom).toBeGreaterThan(1 + 12 + 44 + 20);
  });
  it('clears the phone bars with a gap', () => {
    const r = readerChromeInsets(false, { top: 59, bottom: 34 });
    expect(r.top).toBeGreaterThan(59 + 56);
    expect(r.bottom).toBeGreaterThan(1 + 10 + 42 + 4 + 44 + 34);
  });
  it('floors the bottom inset like the bars do', () => {
    expect(readerChromeInsets(true, { top: 0, bottom: 0 }).bottom).toBe(
      readerChromeInsets(true, { top: 0, bottom: 16 }).bottom,
    );
  });
});
