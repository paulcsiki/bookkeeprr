/**
 * Fold / unfold on the series detail: the 390 wide cover screen (phone class,
 * one scroll: hero, tabs, sections) flips to the inner screen (foldable-unfolded:
 * identity left, sections right, cut at the fold) while the screen is open. It is
 * one component, so the tab, the open sheet and the sections scroll must survive.
 */
import { render, screen, waitFor, fireEvent, within, act } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { AuthProvider } from '@/auth/AuthContext';

const mockWin = { width: 390, height: 844 };
const mockWinListeners = new Set<() => void>();
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect, useReducer } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    __esModule: true,
    default: () => {
      const [, force] = useReducer((n: number) => n + 1, 0);
      useEffect(() => {
        mockWinListeners.add(force as () => void);
        return () => {
          mockWinListeners.delete(force as () => void);
        };
      }, []);
      return { ...mockWin };
    },
  };
});
const resize = (width: number, height: number) =>
  act(() => {
    mockWin.width = width;
    mockWin.height = height;
    mockWinListeners.forEach((l) => l());
  });
const FOLDED = [390, 844] as const;
const UNFOLDED = [832, 880] as const;

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), getParent: () => undefined }),
    useRoute: () => ({ params: { seriesId: '1' } }),
  };
});

function renderScreen(platform: 'ios' | 'android') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <SeriesOverview />
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}
const settle = () =>
  waitFor(() => expect(screen.getByTestId('btn-primary-action')).toBeTruthy(), { timeout: 15_000 });
const layoutEvent = (y: number, height = 800) => ({
  nativeEvent: { layout: { x: 0, y, width: 390, height } },
});
const scrollEvent = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } });

beforeEach(() => {
  mockWin.width = FOLDED[0];
  mockWin.height = FOLDED[1];
});

describe.each(['ios', 'android'] as const)('series detail fold (%s)', (platform) => {
  it('folded: one scroll with hero, tabs and sections; unfolded: panes cut at the fold', async () => {
    await renderScreen(platform);
    await settle();
    expect(screen.queryByTestId('series-split')).toBeNull();
    expect(within(screen.getByTestId('series-scroll')).getByTestId('series-hero')).toBeTruthy();
    expect(within(screen.getByTestId('series-scroll')).getByTestId('series-tabs')).toBeTruthy();

    await resize(...UNFOLDED);
    await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());
    const left = screen.getByTestId('series-split-left');
    const right = screen.getByTestId('series-split-right');
    expect(within(left).getByTestId('series-hero')).toBeTruthy();
    expect(within(left).getByTestId('btn-primary-action')).toBeTruthy();
    expect(within(right).getByTestId('series-tabs')).toBeTruthy();
    expect(within(left).queryByTestId('series-tabs')).toBeNull();
    // 50 / 50 until the window frame is measured (flex 1 / 1), never the tablet 364 column.
    expect(StyleSheetFlex(left)).toBe(1);
    expect(StyleSheetFlex(right)).toBe(1);

    await resize(...FOLDED);
    await waitFor(() => expect(screen.queryByTestId('series-split')).toBeNull());
    expect(within(screen.getByTestId('series-scroll')).getByTestId('series-hero')).toBeTruthy();
  }, 60_000);

  it('keeps the active tab across fold, unfold and fold', async () => {
    await renderScreen(platform);
    await settle();
    await fireEvent.press(screen.getByTestId('btn-volumes'));
    await waitFor(() => expect(screen.getByTestId('vol-1')).toBeTruthy());

    await resize(...UNFOLDED);
    await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());
    await waitFor(() =>
      expect(within(screen.getByTestId('series-split-right')).getByTestId('vol-1')).toBeTruthy(),
    );

    await resize(...FOLDED);
    await waitFor(() => expect(screen.getByTestId('vol-1')).toBeTruthy());
    expect(screen.queryByTestId('series-split')).toBeNull();
  }, 60_000);

  it('keeps an open sheet across a fold', async () => {
    await renderScreen(platform);
    await settle();
    await fireEvent.press(screen.getByTestId('btn-download-phone'));
    await waitFor(() => expect(screen.getByTestId('download-sheet')).toBeTruthy());

    await resize(...UNFOLDED);
    await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());
    expect(screen.getByTestId('download-sheet')).toBeTruthy();
  }, 60_000);

  it('closes a press-point menu when the layout changes under it', async () => {
    await resize(...UNFOLDED);
    await renderScreen(platform);
    await settle();
    await fireEvent.press(screen.getByTestId('btn-series-more'));
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());

    await resize(...FOLDED);
    await waitFor(() => expect(screen.queryByTestId('ctx-menu')).toBeNull());
    expect(screen.queryByTestId('series-split')).toBeNull();
  }, 60_000);
});

describe('series detail fold: sections scroll', () => {
  it('carries the sections scroll between the phone scroll and the sections pane', async () => {
    await renderScreen('ios');
    await settle();
    // Phone: the tab bar starts 300 down; scrolled to 700 is 400 into the sections.
    await act(async () => {
      screen.getByTestId('series-tabs-wrap').props.onLayout(layoutEvent(300, 60));
      screen.getByTestId('series-scroll').props.onScroll(scrollEvent(700));
    });

    const scrollTo = jest.fn();
    const spy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(scrollTo);
    await resize(...UNFOLDED);
    await waitFor(() => expect(screen.getByTestId('series-split')).toBeTruthy());
    await act(async () => {
      screen.getByTestId('series-scroll').props.onContentSizeChange(832, 2000);
    });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 400, animated: false });

    // Unfolded: scrolled to 150 in the pane; back on the phone that is 300 + 150.
    await act(async () => {
      screen.getByTestId('series-scroll').props.onScroll(scrollEvent(150));
    });
    await resize(...FOLDED);
    await waitFor(() => expect(screen.queryByTestId('series-split')).toBeNull());
    await act(async () => {
      screen.getByTestId('series-tabs-wrap').props.onLayout(layoutEvent(300, 60));
      screen.getByTestId('series-scroll').props.onContentSizeChange(390, 3000);
    });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 450, animated: false });
    spy.mockRestore();
  }, 60_000);
});

/** The flex of a pane before the fold is measured. */
function StyleSheetFlex(node: { props: { style?: unknown } }): number | undefined {
  const flat = ([] as unknown[]).concat(node.props.style ?? []).flat(5) as Array<
    Record<string, unknown> | false | null | undefined
  >;
  let flex: number | undefined;
  for (const s of flat) if (s && typeof s === 'object' && 'flex' in s) flex = s.flex as number;
  return flex;
}
