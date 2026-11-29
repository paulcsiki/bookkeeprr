import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { CompactTitleBar, KitPlatformProvider, TabBar, toast } from '@/components/kit';
import { ToastHost } from '@/components/ToastHost';
import { SideInsetsRoot, useWindowSideInsets } from '@/components/SideInsets';
import { useQuickReturn } from '@/components/kit/useQuickReturn';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import { ReaderSides } from '@/screens/reader/Reader';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
const mockDims = useWindowDimensions as unknown as jest.Mock;
const LANDSCAPE = { width: 800, height: 360, scale: 1, fontScale: 1 };
const PORTRAIT = { width: 360, height: 800, scale: 1, fontScale: 1 };
const INSETS = { top: 24, bottom: 0, left: 0, right: 48 };

const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

function shell(node: React.ReactNode, platform: 'ios' | 'android' = 'android', insets = INSETS) {
  return (
    <ThemeProvider>
      <SafeAreaInsetsContext.Provider value={insets}>
        <KitPlatformProvider platform={platform}>{node}</KitPlatformProvider>
      </SafeAreaInsetsContext.Provider>
    </ThemeProvider>
  );
}

describe('CompactTitleBar in landscape (MP5-2)', () => {
  it('is replaced by a status-bar scrim on a rotated phone', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    await render(shell(<CompactTitleBar title="Library" visible />));
    expect(screen.queryByTestId('compact-title-bar')).toBeNull();
    expect(style('landscape-status-scrim').height).toBe(24);
  });
  it('shows no scrim until the title has scrolled away', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    await render(shell(<CompactTitleBar title="Library" visible={false} />));
    expect(screen.queryByTestId('landscape-status-scrim')).toBeNull();
  });
  it('keeps the title bar in portrait', async () => {
    mockDims.mockReturnValue(PORTRAIT);
    await render(shell(<CompactTitleBar title="Library" visible />));
    expect(screen.getByTestId('compact-title-bar')).toBeTruthy();
    expect(screen.queryByTestId('landscape-status-scrim')).toBeNull();
  });
});

describe('TabBar slim form', () => {
  const tabs = () => <TabBar active="library" onChange={() => undefined} />;
  it('Android: a 56 dp row with icon and label side by side in landscape, 64 dp stacked in portrait', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    const view = await render(shell(tabs(), 'android'));
    expect(style('tab-library')).toMatchObject({ height: 56, flexDirection: 'row' });
    mockDims.mockReturnValue(PORTRAIT);
    await view.rerender(shell(tabs(), 'android'));
    expect(style('tab-library').height).toBe(64);
    expect(style('tab-library').flexDirection).toBeUndefined();
  });
  it('iOS: the capsule and the Search button are 52 dp in landscape, 62 dp in portrait', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    const view = await render(shell(tabs(), 'ios'));
    expect(style('tab-search-glass')).toMatchObject({ width: 52, height: 52 });
    mockDims.mockReturnValue(PORTRAIT);
    await view.rerender(shell(tabs(), 'ios'));
    expect(style('tab-search-glass')).toMatchObject({ width: 62, height: 62 });
  });
});

describe('ToastHost side margins', () => {
  it('clears the landscape navigation bar on the right', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    await render(shell(<ToastHost />));
    await act(async () => {
      toast({ message: 'Saved', tone: 'info' });
    });
    expect(style('toast-host').right).toBe(48);
    expect(style('toast-host').left).toBe(0);
  });
});

describe('ReaderSides (MP5-7)', () => {
  const sides = (os: 'ios' | 'android') => {
    jest.replaceProperty(Platform, 'OS', os);
    return render(
      shell(
        <SideInsetsRoot>
          <ReaderThemeProvider>
            <ReaderSides>
              <Text>page</Text>
            </ReaderSides>
          </ReaderThemeProvider>
        </SideInsetsRoot>,
        os,
        { top: 0, bottom: 0, left: 59, right: 0 },
      ),
    );
  };
  afterEach(() => jest.restoreAllMocks());
  it('pads the notch side on iOS (a native modal outside the padded root)', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    await sides('ios');
    expect(style('reader-sides')).toMatchObject({ paddingLeft: 59, paddingRight: 0 });
  });
  it("on iOS follows the reader's own measured insets while the root context stays stale", async () => {
    // The reader is a native modal: the root view under it is not laid out again while
    // hidden, so the root insets (and the sides SideInsetsRoot took from them) never
    // change; only the reader's own provider measures the fold.
    mockDims.mockReturnValue(LANDSCAPE);
    const view = await sides('ios');
    expect(style('reader-sides')).toMatchObject({ paddingLeft: 59, paddingRight: 0 });
    // The root context is untouched (left 59); the window now measures an 84 pt right inset.
    (globalThis as { __measuredInsets?: unknown }).__measuredInsets = {
      top: 0,
      bottom: 0,
      left: 0,
      right: 84,
    };
    try {
      await view.rerender(
        shell(
          <SideInsetsRoot>
            <ReaderThemeProvider>
              <ReaderSides>
                <Text>page</Text>
              </ReaderSides>
            </ReaderThemeProvider>
          </SideInsetsRoot>,
          'ios',
          { top: 0, bottom: 0, left: 59, right: 0 },
        ),
      );
      expect(style('reader-sides')).toMatchObject({ paddingLeft: 0, paddingRight: 84 });
    } finally {
      delete (globalThis as { __measuredInsets?: unknown }).__measuredInsets;
    }
  });
  it('children of the reader read the same live sides (Display panel, sheets, toasts)', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    jest.replaceProperty(Platform, 'OS', 'ios');
    (globalThis as { __measuredInsets?: unknown }).__measuredInsets = {
      top: 0,
      bottom: 0,
      left: 0,
      right: 84,
    };
    const Probe = () => {
      const s = useWindowSideInsets();
      return <Text testID="probe">{`${s.left}/${s.right}`}</Text>;
    };
    try {
      await render(
        shell(
          <SideInsetsRoot>
            <ReaderThemeProvider>
              <ReaderSides>
                <Probe />
              </ReaderSides>
            </ReaderThemeProvider>
          </SideInsetsRoot>,
          'ios',
          { top: 0, bottom: 0, left: 59, right: 0 },
        ),
      );
      expect(screen.getByTestId('probe').props.children).toBe('0/84');
    } finally {
      delete (globalThis as { __measuredInsets?: unknown }).__measuredInsets;
    }
  });
  it('adds no padding on Android (bounded to the padded navigator)', async () => {
    mockDims.mockReturnValue(LANDSCAPE);
    await sides('android');
    expect(style('reader-sides').paddingLeft).toBeUndefined();
  });
});

describe('quick-return bar wiring (MP5-2)', () => {
  function Probe({ enabled }: { enabled: boolean }) {
    const quick = useQuickReturn(enabled, 100);
    return (
      <View>
        <Animated.ScrollView testID="list" onScroll={quick.scrollHandler} />
        <Animated.View testID="bar" style={quick.barStyle} />
      </View>
    );
  }
  const scroll = (y: number) =>
    fireEvent.scroll(screen.getByTestId('list'), {
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 800, height: 3000 },
        layoutMeasurement: { width: 800, height: 360 },
      },
    });
  const translate = () => style('bar').transform?.[0]?.translateY;

  it('slides away on a scroll down and comes back on a scroll up', async () => {
    const view = await render(<Probe enabled />);
    await scroll(200);
    await view.rerender(<Probe enabled />);
    expect(translate()).toBe(-100);
    await scroll(150);
    await view.rerender(<Probe enabled />);
    expect(translate()).toBe(0);
  });
  it('never moves when disabled (portrait)', async () => {
    const view = await render(<Probe enabled={false} />);
    await scroll(200);
    await view.rerender(<Probe enabled={false} />);
    expect(translate()).toBe(0);
  });
});
