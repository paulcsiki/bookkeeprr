import { render } from '@testing-library/react-native';
import { useScrollKeep, type ScrollKeep } from '@/responsive/useScrollKeep';

let mockClass = 'phone';
jest.mock('@/responsive/useLayout', () => ({
  useLayout: () => ({ class: mockClass }),
}));

let keep: ScrollKeep | null = null;
const scrollTo = jest.fn();

function Probe() {
  keep = useScrollKeep();
  // The scroll view the screen would mount.
  keep.ref.current = { scrollTo } as never;
  return null;
}

const scroll = (y: number) =>
  keep!.onScroll({ nativeEvent: { contentOffset: { x: 0, y } } } as never);
const size = (viewH: number, contentH: number) => {
  keep!.onLayout({ nativeEvent: { layout: { height: viewH } } } as never);
  keep!.onContentSizeChange(390, contentH);
};

beforeEach(() => {
  mockClass = 'phone';
  keep = null;
  scrollTo.mockClear();
});

describe('useScrollKeep', () => {
  it('does nothing on mount or while the class stays the same', async () => {
    await render(<Probe />);
    size(800, 2800);
    scroll(1000);
    size(800, 3000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('restores the same fraction of the range once after the class changes', async () => {
    const { rerender } = await render(<Probe />);
    size(800, 2800);
    scroll(1000); // 1000 / 2000 = half way
    mockClass = 'foldable-unfolded';
    await rerender(<Probe />);
    // The new scroll view reports its size: range = 2000 - 600.
    size(600, 2000);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ y: 700, animated: false });
    // Later size changes (data arriving) do not scroll again.
    size(600, 2600);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('ignores the fresh scroll view reporting offset 0 before the restore', async () => {
    const { rerender } = await render(<Probe />);
    size(800, 2800);
    scroll(1000);
    mockClass = 'foldable-unfolded';
    await rerender(<Probe />);
    scroll(0);
    size(600, 2000);
    expect(scrollTo).toHaveBeenCalledWith({ y: 700, animated: false });
  });

  it('does not restore when the user had not scrolled', async () => {
    const { rerender } = await render(<Probe />);
    size(800, 2800);
    mockClass = 'foldable-unfolded';
    await rerender(<Probe />);
    size(600, 2000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('drops the restore when the new content is not scrollable', async () => {
    const { rerender } = await render(<Probe />);
    size(800, 2800);
    scroll(500);
    mockClass = 'foldable-unfolded';
    await rerender(<Probe />);
    size(900, 700);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a real scroll cancels a pending restore', async () => {
    const { rerender } = await render(<Probe />);
    size(800, 2800);
    scroll(1000);
    mockClass = 'foldable-unfolded';
    await rerender(<Probe />);
    scroll(40);
    size(600, 2000);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
