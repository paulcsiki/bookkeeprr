import { renderHook } from '@testing-library/react-native';
import { resolveLayout, systemBarsHeight, useLayout, useLayoutClass } from '@/responsive/useLayout';
import { act } from '@testing-library/react-native';
import { useFoldStore } from '@/responsive/foldStore';
import { isIPhone } from '@/responsive/deviceKind';
import { BREAKPOINTS, classFor, twoPaneFor, wideFor } from '@/responsive/breakpoints';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const mockUseWindowDimensions = require('react-native/Libraries/Utilities/useWindowDimensions')
  .default as jest.Mock;

describe('classFor with a hinge', () => {
  it('a tablet-sized window with a hinge is an unfolded foldable, whatever its aspect', () => {
    expect(classFor(951, 669)).toBe('tablet'); // iPhone Duo inner screen, no signal
    expect(classFor(951, 669, true)).toBe('foldable-unfolded');
    expect(classFor(669, 951, true)).toBe('foldable-unfolded');
  });

  it('a hinge never makes a phone-sized window anything but a phone', () => {
    expect(classFor(382, 678, true)).toBe('phone'); // the Duo cover screen
    expect(classFor(599, 900, true)).toBe('phone');
  });

  it('resolveLayout passes the hinge through', () => {
    expect(resolveLayout(951, 669, undefined, 0, true).class).toBe('foldable-unfolded');
    expect(resolveLayout(951, 669, undefined, 0, true).splitAtFold).toBe(true);
    expect(resolveLayout(951, 669).class).toBe('tablet');
  });
});

describe('classFor', () => {
  it('a shortest side below 600 is phone, in either orientation', () => {
    expect(classFor(599, 800)).toBe('phone');
    expect(classFor(402, 874)).toBe('phone');
    // Phones rotated to landscape stay phones (the old width rule made them tablets).
    expect(classFor(874, 402)).toBe('phone');
    expect(classFor(915, 412)).toBe('phone');
    expect(classFor(932, 430)).toBe('phone');
    // A folded cover screen.
    expect(classFor(390, 844)).toBe('phone');
  });

  it('600 is the first tablet-sized shortest side', () => {
    expect(classFor(600, 960)).toBe('tablet');
    expect(classFor(599, 960)).toBe('phone');
  });

  it('iPads and Android tablets are tablets in both orientations', () => {
    expect(classFor(820, 1180)).toBe('tablet');
    expect(classFor(1180, 820)).toBe('tablet');
    expect(classFor(744, 1133)).toBe('tablet');
    expect(classFor(1032, 1376)).toBe('tablet'); // 13" iPad, ratio 1.33
    expect(classFor(800, 1280)).toBe('tablet');
  });

  it('near-square inner screens are an unfolded foldable', () => {
    expect(classFor(841, 701)).toBe('foldable-unfolded'); // Pixel Fold landscape
    expect(classFor(701, 841)).toBe('foldable-unfolded'); // portrait
    expect(classFor(832, 880)).toBe('foldable-unfolded'); // the design frame
  });

  it('the aspect boundary is 1.3', () => {
    expect(classFor(1300, 1000)).toBe('foldable-unfolded');
    expect(classFor(1301, 1000)).toBe('tablet');
  });
});

describe('twoPaneFor / wideFor', () => {
  it('tablets are two-pane from 900', () => {
    expect(twoPaneFor('tablet', 899)).toBe(false);
    expect(twoPaneFor('tablet', 900)).toBe(true);
  });
  it('unfolded foldables are two-pane from 700', () => {
    expect(twoPaneFor('foldable-unfolded', 699)).toBe(false);
    expect(twoPaneFor('foldable-unfolded', 700)).toBe(true);
  });
  it('phones are never two-pane or wide', () => {
    expect(twoPaneFor('phone', 1200)).toBe(false);
    expect(wideFor('phone', 1200)).toBe(false);
  });
  it('the sidebar docks from 900 on any non-phone class', () => {
    expect(wideFor('tablet', 899)).toBe(false);
    expect(wideFor('tablet', BREAKPOINTS.wideMinWidth)).toBe(true);
    expect(wideFor('foldable-unfolded', 841)).toBe(false);
  });
});

describe('useLayout', () => {
  it('phone', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 402, height: 874 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current).toMatchObject({
      class: 'phone',
      isTablet: false,
      twoPane: false,
      isLandscape: false,
      wide: false,
      splitAtFold: false,
    });
  });

  it('phone in landscape stays a phone (no tablet shell, nothing remounts)', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 915, height: 412 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current.class).toBe('phone');
    expect(result.current.isTablet).toBe(false);
    expect(result.current.twoPane).toBe(false);
  });

  it('tablet portrait is one column with an overlaying sidebar', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 820, height: 1180 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current).toMatchObject({
      class: 'tablet',
      isTablet: true,
      twoPane: false,
      isLandscape: false,
      wide: false,
    });
  });

  it('tablet landscape is two-pane and wide', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 1180, height: 820 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current).toMatchObject({
      class: 'tablet',
      isTablet: true,
      twoPane: true,
      isLandscape: true,
      wide: true,
      splitAtFold: false,
    });
  });

  it('an unfolded foldable splits at the fold from 700', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 832, height: 880 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current).toMatchObject({
      class: 'foldable-unfolded',
      isTablet: true,
      twoPane: true,
      wide: false,
      splitAtFold: true,
    });
  });

  it('rotating a tablet keeps the class', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 820, height: 1180 });
    const { result, rerender } = await renderHook(() => useLayoutClass());
    expect(result.current).toBe('tablet');
    mockUseWindowDimensions.mockReturnValue({ width: 1180, height: 820 });
    await rerender({});
    expect(result.current).toBe('tablet');
  });
});

describe('resolveLayout forced classes (EXPO_PUBLIC_MOBILE_E2E_FORCE_TABLET)', () => {
  it('forces a class on a phone-sized window', () => {
    expect(resolveLayout(402, 874, 'tablet-landscape')).toMatchObject({
      class: 'tablet',
      twoPane: true,
      wide: true,
    });
    expect(resolveLayout(402, 874, 'tablet-portrait')).toMatchObject({
      class: 'tablet',
      twoPane: false,
      wide: false,
    });
    expect(resolveLayout(402, 874, 'foldable-unfolded')).toMatchObject({
      class: 'foldable-unfolded',
      twoPane: true,
      splitAtFold: true,
    });
  });
  it('ignores an unknown value', () => {
    expect(resolveLayout(402, 874, 'nonsense').class).toBe('phone');
  });
});

describe('system bars and the foldable class', () => {
  it('a landscape inner screen under 3-button navigation is still an unfolded foldable', () => {
    // 841 x 701 dp screen, 88 dp of bars: the window is 841 x 613 (aspect 1.37).
    expect(classFor(841, 613)).toBe('tablet');
    const bars = systemBarsHeight({ width: 841, height: 613 }, { width: 841, height: 701 });
    expect(bars).toBe(88);
    const l = resolveLayout(841, 613, undefined, bars);
    expect(l.class).toBe('foldable-unfolded');
    expect(l.twoPane).toBe(true);
    expect(l.height).toBe(613);
  });

  it('ignores bars in split screen and implausible gaps', () => {
    expect(systemBarsHeight({ width: 420, height: 613 }, { width: 841, height: 701 })).toBe(0);
    expect(systemBarsHeight({ width: 841, height: 300 }, { width: 841, height: 701 })).toBe(0);
    expect(systemBarsHeight({ width: 841, height: 701 }, { width: 841, height: 701 })).toBe(0);
  });

  it('a real tablet stays a tablet with its bars added back', () => {
    const bars = systemBarsHeight({ width: 1280, height: 712 }, { width: 1280, height: 800 });
    expect(resolveLayout(1280, 712, undefined, bars).class).toBe('tablet');
  });
});

describe('useLayout with the native fold source', () => {
  afterEach(() => useFoldStore.getState().setRaw(null));

  it('classes a wide inner screen as an unfolded foldable while the source reports a hinge', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 951, height: 669, scale: 3, fontScale: 1 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current.class).toBe('tablet');
    await act(async () =>
      useFoldStore.getState().setRaw({
        state: 'FLAT',
        orientation: 'VERTICAL',
        bounds: { left: 475.5, top: 0, right: 475.5, bottom: 669 },
        isSeparating: false,
        occlusionType: 'NONE',
      }),
    );
    expect(result.current.class).toBe('foldable-unfolded');
    await act(async () => useFoldStore.getState().setRaw(null));
    expect(result.current.class).toBe('tablet');
  });
});

describe('useLayout on an iPhone (the Duo) before and after the hinge answers', () => {
  afterEach(() => {
    (isIPhone as jest.Mock).mockReturnValue(false);
    useFoldStore.getState().setRaw(null);
  });
  const hinge = {
    state: 'FLAT',
    orientation: 'VERTICAL',
    bounds: { left: 475.5, top: 0, right: 475.5, bottom: 669 },
    isSeparating: false,
    occlusionType: 'NONE',
  };

  it('a 951 x 669 window is foldable-unfolded without a hinge, and stays so when it arrives', async () => {
    (isIPhone as jest.Mock).mockReturnValue(true);
    mockUseWindowDimensions.mockReturnValue({ width: 951, height: 669, scale: 3, fontScale: 1 });
    const { result } = await renderHook(() => useLayout());
    // Cold start: the first render, no hinge yet.
    expect(result.current.class).toBe('foldable-unfolded');
    await act(async () => useFoldStore.getState().setRaw(hinge));
    expect(result.current.class).toBe('foldable-unfolded'); // no phone -> tablet -> foldable flip
    await act(async () => useFoldStore.getState().setRaw(null));
    expect(result.current.class).toBe('foldable-unfolded');
  });

  it('the folded cover screen is still a phone', async () => {
    (isIPhone as jest.Mock).mockReturnValue(true);
    mockUseWindowDimensions.mockReturnValue({ width: 382, height: 678, scale: 3, fontScale: 1 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current.class).toBe('phone');
  });

  it('an iPad (not an iPhone) keeps the aspect rule', async () => {
    mockUseWindowDimensions.mockReturnValue({ width: 1180, height: 820, scale: 2, fontScale: 1 });
    const { result } = await renderHook(() => useLayout());
    expect(result.current.class).toBe('tablet');
  });
});
