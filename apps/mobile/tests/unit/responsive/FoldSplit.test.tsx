import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { act, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { FoldSplit, TabletopSplit } from '@/responsive/FoldSplit';
import { useFoldStore } from '@/responsive/foldStore';

const mockLayout = { class: 'foldable-unfolded', splitAtFold: true, width: 832, height: 880 };
let mockMorphing = false;
jest.mock('@/responsive/FoldTransition', () => ({ useFoldMorphing: () => mockMorphing }));
jest.mock('@/responsive/useLayout', () => ({ useLayout: () => mockLayout }));

const INSETS = { top: 24, bottom: 8, left: 10, right: 12 };

// The test renderer has no native frame: report the window frame the panes
// are measured against (a 96 wide rail sits left of the content).
let mockFrame = { x: 96, y: 0, width: 736, height: 880 };
beforeEach(() => {
  jest
    .spyOn(View.prototype as unknown as { measureInWindow: () => void }, 'measureInWindow')
    .mockImplementation(function (this: unknown, ...args: unknown[]) {
      const cb = args[0] as (x: number, y: number, w: number, h: number) => void;
      cb(mockFrame.x, mockFrame.y, mockFrame.width, mockFrame.height);
    });
  mockLayout.class = 'foldable-unfolded';
  mockLayout.splitAtFold = true;
  mockFrame = { x: 96, y: 0, width: 736, height: 880 };
  useFoldStore.getState().setRaw(null);
  mockMorphing = false;
});
afterEach(() => jest.restoreAllMocks());

function InsetProbe({ id }: { id: string }) {
  return (
    <SafeAreaInsetsContext.Consumer>
      {(i) => <Text testID={id}>{JSON.stringify(i)}</Text>}
    </SafeAreaInsetsContext.Consumer>
  );
}

const wrap = (node: React.ReactNode) => (
  <ThemeProvider>
    <SafeAreaInsetsContext.Provider value={INSETS}>{node}</SafeAreaInsetsContext.Provider>
  </ThemeProvider>
);

const layoutOf = (id: string) => {
  const style = screen.getByTestId(id).props.style as unknown;
  return Object.assign({}, ...(Array.isArray(style) ? style.flat() : [style])) as Record<
    string,
    unknown
  >;
};

async function layoutIt(id: string, width: number, height: number) {
  await act(async () => {
    screen
      .getByTestId(id)
      .props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
  });
}

describe('FoldSplit', () => {
  it('renders both panes with testIDs and no hinge', async () => {
    await render(wrap(<FoldSplit testID="fs" left={<Text>L</Text>} right={<Text>R</Text>} />));
    expect(screen.getByText('L')).toBeTruthy();
    expect(screen.getByText('R')).toBeTruthy();
    for (const id of ['fs', 'fs-left', 'fs-right']) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.queryByTestId('fs-hinge')).toBeNull();
  });

  it('splits 50/50 until measured, then exactly at the window centre past the rail', async () => {
    await render(wrap(<FoldSplit testID="fs" left={<Text>L</Text>} right={<Text>R</Text>} />));
    expect(layoutOf('fs-left').flex).toBe(1);
    expect(layoutOf('fs-right').flex).toBe(1);
    await layoutIt('fs', 736, 880);
    // Fold at x = 416; the content starts at 96: the left pane is 320 wide.
    expect(layoutOf('fs-left').width).toBe(320);
    expect(layoutOf('fs-right').flex).toBe(1);
  });

  it('leaves the hinge gap between the panes and uses the native hinge position', async () => {
    mockFrame = { x: 0, y: 0, width: 832, height: 880 };
    useFoldStore.getState().setRaw({
      state: 'FLAT',
      orientation: 'VERTICAL',
      bounds: { left: 400, top: 0, right: 432, bottom: 880 },
      isSeparating: true,
      occlusionType: 'FULL',
    });
    await render(wrap(<FoldSplit testID="fs" left={<Text>L</Text>} right={<Text>R</Text>} />));
    await layoutIt('fs', 832, 880);
    expect(layoutOf('fs-left').width).toBe(400);
    expect(layoutOf('fs-hinge').width).toBe(32);
    expect(layoutOf('fs-left').borderRightWidth).toBe(0);
  });

  it('draws the divider when there is no gap, unless disabled', async () => {
    await render(wrap(<FoldSplit testID="fs" left={<Text>L</Text>} right={<Text>R</Text>} />));
    expect(layoutOf('fs-left').borderRightWidth).toBe(1);
    await render(
      wrap(<FoldSplit testID="nd" divider={false} left={<Text>L</Text>} right={<Text>R</Text>} />),
    );
    expect(layoutOf('nd-left').borderRightWidth).toBe(0);
  });

  it('each pane clears the safe-area inset that faces the fold', async () => {
    await render(wrap(<FoldSplit left={<InsetProbe id="li" />} right={<InsetProbe id="ri" />} />));
    expect(JSON.parse(screen.getByTestId('li').props.children as string)).toEqual({
      ...INSETS,
      right: 0,
    });
    expect(JSON.parse(screen.getByTestId('ri').props.children as string)).toEqual({
      ...INSETS,
      left: 0,
    });
  });

  it('on a tablet keeps the master / detail ratio and the insets', async () => {
    mockLayout.class = 'tablet';
    mockLayout.splitAtFold = false;
    await render(
      wrap(<FoldSplit testID="fs" left={<InsetProbe id="li" />} right={<Text>R</Text>} />),
    );
    await layoutIt('fs', 736, 880);
    expect(layoutOf('fs-left').flex).toBe(1);
    expect(layoutOf('fs-left').width).toBeUndefined();
    expect(layoutOf('fs-right').flex).toBe(1.4);
    expect(JSON.parse(screen.getByTestId('li').props.children as string)).toEqual(INSETS);
  });

  it('honours custom ratios on a tablet', async () => {
    mockLayout.class = 'tablet';
    mockLayout.splitAtFold = false;
    await render(
      wrap(
        <FoldSplit
          testID="fs"
          leftFlex={2}
          rightFlex={3}
          left={<Text>L</Text>}
          right={<Text>R</Text>}
        />,
      ),
    );
    expect(layoutOf('fs-left').flex).toBe(2);
    expect(layoutOf('fs-right').flex).toBe(3);
  });

  it('keeps the panes mounted when the measurement arrives', async () => {
    const mounts = { n: 0 };
    function Pane() {
      useEffect(() => {
        mounts.n += 1;
      }, []);
      return <Text testID="pane">L</Text>;
    }
    await render(wrap(<FoldSplit testID="fs" left={<Pane />} right={<Text>R</Text>} />));
    await layoutIt('fs', 736, 880);
    expect(layoutOf('fs-left').width).toBe(320);
    expect(mounts.n).toBe(1);
  });
});

describe('TabletopSplit', () => {
  it('cuts the halves at the fold line, top above and bottom below', async () => {
    mockFrame = { x: 0, y: 40, width: 832, height: 840 };
    await render(wrap(<TabletopSplit testID="ts" top={<Text>T</Text>} bottom={<Text>B</Text>} />));
    expect(layoutOf('ts-top').flex).toBe(1);
    await layoutIt('ts', 832, 840);
    // The fold is at y = 440 in the window; the frame starts at 40.
    expect(layoutOf('ts-top').height).toBe(400);
    expect(layoutOf('ts-bottom').flex).toBe(1);
  });

  it('uses the hinge bounds and leaves a gap for an occluding hinge', async () => {
    mockFrame = { x: 0, y: 0, width: 832, height: 880 };
    useFoldStore.getState().setRaw({
      state: 'HALF_OPENED',
      orientation: 'HORIZONTAL',
      bounds: { left: 0, top: 420, right: 832, bottom: 460 },
      isSeparating: true,
      occlusionType: 'FULL',
    });
    await render(wrap(<TabletopSplit testID="ts" top={<Text>T</Text>} bottom={<Text>B</Text>} />));
    await layoutIt('ts', 832, 880);
    expect(layoutOf('ts-top').height).toBe(420);
    expect(layoutOf('ts-hinge').height).toBe(40);
  });

  it('clears the inset facing the fold in each half', async () => {
    await render(
      wrap(<TabletopSplit top={<InsetProbe id="ti" />} bottom={<InsetProbe id="bi" />} />),
    );
    expect(JSON.parse(screen.getByTestId('ti').props.children as string)).toEqual({
      ...INSETS,
      bottom: 0,
    });
    expect(JSON.parse(screen.getByTestId('bi').props.children as string)).toEqual({
      ...INSETS,
      top: 0,
    });
  });
});

describe('FoldSplit during the fold settle', () => {
  it('does not measure while the settle animation scales the content, and measures when it ends', async () => {
    mockMorphing = true;
    // A scaled frame (0.985): this must never become the cut.
    mockFrame = { x: 100.8, y: 6.6, width: 725, height: 866 };
    const view = await render(
      wrap(<FoldSplit testID="fs" left={<Text>L</Text>} right={<Text>R</Text>} />),
    );
    await layoutIt('fs', 736, 880);
    expect(layoutOf('fs-left').width).toBeUndefined();
    mockMorphing = false;
    mockFrame = { x: 96, y: 0, width: 736, height: 880 };
    await view.rerender(
      wrap(<FoldSplit testID="fs" left={<Text>L</Text>} right={<Text>R</Text>} />),
    );
    // The fold line is the window centre (416); the left pane ends there.
    expect(layoutOf('fs-left').width).toBe(416 - 96);
  });
});
