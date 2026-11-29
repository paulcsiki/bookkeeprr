import { act, renderHook } from '@testing-library/react-native';
import {
  NO_FOLD,
  parseFoldingFeature,
  postureOf,
  resolveFold,
  spansWindow,
  splitExtents,
  type FoldRaw,
} from '@/responsive/fold';
import { attachFoldSource } from '@/responsive/foldSource';
import { useFoldStore } from '@/responsive/foldStore';
import { useFoldPosture } from '@/responsive/useFoldPosture';

const UNFOLDED = { class: 'foldable-unfolded' as const, width: 832, height: 880 };

const raw = (over: Partial<FoldRaw> = {}): FoldRaw => ({
  state: 'HALF_OPENED',
  orientation: 'HORIZONTAL',
  bounds: { left: 0, top: 436, right: 832, bottom: 444 },
  isSeparating: true,
  occlusionType: 'NONE',
  ...over,
});

describe('parseFoldingFeature', () => {
  it('accepts a well-formed payload', () => {
    expect(parseFoldingFeature(raw())).toEqual(raw());
  });

  it('defaults the optional flags', () => {
    const parsed = parseFoldingFeature({
      state: 'FLAT',
      orientation: 'VERTICAL',
      bounds: { left: 410, top: 0, right: 422, bottom: 880 },
    });
    expect(parsed?.isSeparating).toBe(false);
    expect(parsed?.occlusionType).toBe('NONE');
  });

  it.each([
    null,
    undefined,
    'HALF_OPENED',
    {},
    { ...raw(), state: 'OPEN' },
    { ...raw(), orientation: 'DIAGONAL' },
    { ...raw(), bounds: null },
    { ...raw(), bounds: { left: 0, top: 0, right: 'x', bottom: 1 } },
    { ...raw(), bounds: { left: 5, top: 0, right: 1, bottom: 1 } },
    { ...raw(), bounds: { left: 0, top: 0, right: NaN, bottom: 1 } },
  ])('rejects %p', (input) => {
    expect(parseFoldingFeature(input)).toBeNull();
  });
});

describe('postureOf', () => {
  it('maps hinge state and direction to a posture', () => {
    expect(postureOf(null)).toBe('flat');
    expect(postureOf(raw({ state: 'FLAT' }))).toBe('flat');
    expect(postureOf(raw())).toBe('tabletop');
    expect(postureOf(raw({ orientation: 'VERTICAL' }))).toBe('book');
  });
});

describe('resolveFold', () => {
  it('has no fold off the unfolded screen, whatever the source says', () => {
    expect(resolveFold(raw(), { class: 'phone', width: 390, height: 844 })).toBe(NO_FOLD);
    expect(resolveFold(raw(), { class: 'tablet', width: 1180, height: 820 }, 'tabletop')).toBe(
      NO_FOLD,
    );
  });

  it('assumes a flat screen with the fold at the window centre without a signal', () => {
    const f = resolveFold(null, UNFOLDED);
    expect(f).toMatchObject({
      posture: 'flat',
      tabletop: false,
      book: false,
      orientation: null,
      bounds: null,
      hingeGap: 0,
      lineX: 416,
      lineY: 440,
      source: 'none',
    });
  });

  it('reports tabletop from a half-opened horizontal hinge', () => {
    const f = resolveFold(raw(), UNFOLDED);
    expect(f.tabletop).toBe(true);
    expect(f.book).toBe(false);
    expect(f.orientation).toBe('horizontal');
    expect(f.lineY).toBe(440);
    expect(f.lineX).toBe(416);
    expect(f.hingeGap).toBe(0);
    expect(f.source).toBe('native');
  });

  it('reports book posture and the vertical fold line from the hinge bounds', () => {
    const f = resolveFold(
      raw({
        orientation: 'VERTICAL',
        bounds: { left: 400, top: 0, right: 432, bottom: 880 },
        occlusionType: 'FULL',
      }),
      UNFOLDED,
    );
    expect(f.book).toBe(true);
    expect(f.tabletop).toBe(false);
    expect(f.lineX).toBe(416);
    expect(f.hingeGap).toBe(32);
  });

  it('a hinge that does not occlude has no gap', () => {
    const f = resolveFold(
      raw({
        state: 'FLAT',
        orientation: 'VERTICAL',
        bounds: { left: 410, top: 0, right: 422, bottom: 880 },
      }),
      UNFOLDED,
    );
    expect(f.posture).toBe('flat');
    expect(f.hingeGap).toBe(0);
    expect(f.lineX).toBe(416);
  });

  it('the forced flag wins over the native source', () => {
    expect(resolveFold(null, UNFOLDED, 'tabletop')).toMatchObject({
      tabletop: true,
      source: 'forced',
      lineY: 440,
    });
    expect(resolveFold(raw(), UNFOLDED, 'book')).toMatchObject({ book: true, source: 'forced' });
    const flat = resolveFold(raw(), UNFOLDED, 'flat');
    expect(flat).toMatchObject({ posture: 'flat', source: 'forced' });
    expect(resolveFold(null, UNFOLDED, 'nonsense').source).toBe('none');
  });
});

describe('splitExtents', () => {
  it('cuts a full-width frame at the centre', () => {
    expect(splitExtents(0, 832, 416, 0)).toEqual({ first: 416, gap: 0, second: 416 });
  });

  it('subtracts the frame origin (a rail to the left of the content)', () => {
    expect(splitExtents(96, 736, 416, 0)).toEqual({ first: 320, gap: 0, second: 416 });
  });

  it('leaves room for a hinge gap', () => {
    expect(splitExtents(0, 832, 416, 32)).toEqual({ first: 400, gap: 32, second: 400 });
  });

  it('is null when the fold is outside the frame', () => {
    expect(splitExtents(500, 300, 416, 0)).toBeNull();
    expect(splitExtents(0, 300, 416, 0)).toBeNull();
    expect(splitExtents(416, 300, 416, 0)).toBeNull();
  });
});

// The EXPO_PUBLIC_* flags are inlined by babel at transform time, so the hook is
// driven through the mocked layout (the forced flag itself is covered by resolveFold).
const mockLayout = { class: 'phone' as string, width: 390, height: 844 };
jest.mock('@/responsive/useLayout', () => ({
  useLayout: () => mockLayout,
}));

describe('useFoldPosture', () => {
  afterEach(() => {
    mockLayout.class = 'phone';
    mockLayout.width = 390;
    mockLayout.height = 844;
    useFoldStore.getState().setRaw(null);
  });

  it('is flat with no fold on a phone-sized window', async () => {
    const { result } = await renderHook(() => useFoldPosture());
    expect(result.current.posture).toBe('flat');
    expect(result.current.lineX).toBeNull();
  });

  it('follows the injected native feature on the unfolded screen', async () => {
    mockLayout.class = 'foldable-unfolded';
    mockLayout.width = 832;
    mockLayout.height = 880;
    const { result } = await renderHook(() => useFoldPosture());
    expect(result.current.tabletop).toBe(false);
    expect(result.current.lineX).toBe(416);
    await act(async () => {
      useFoldStore.getState().setRaw(raw());
    });
    expect(result.current.tabletop).toBe(true);
    await act(async () => {
      useFoldStore.getState().setRaw({ nope: 1 });
    });
    expect(result.current.tabletop).toBe(false);
  });

  it('closes the posture when the window folds back to the cover screen', async () => {
    mockLayout.class = 'foldable-unfolded';
    mockLayout.width = 832;
    mockLayout.height = 880;
    useFoldStore.getState().setRaw(raw());
    const { result, rerender } = await renderHook(() => useFoldPosture());
    expect(result.current.tabletop).toBe(true);
    mockLayout.class = 'phone';
    mockLayout.width = 390;
    mockLayout.height = 844;
    await rerender({});
    expect(result.current.tabletop).toBe(false);
    expect(result.current.lineX).toBeNull();
  });
});

describe('attachFoldSource', () => {
  it('is a no-op without the native module', () => {
    const detach = attachFoldSource();
    expect(() => detach()).not.toThrow();
    expect(useFoldStore.getState().raw).toBeNull();
  });
});

describe('spansWindow and the transient hinge lines of a fold', () => {
  const feat = (orientation: 'HORIZONTAL' | 'VERTICAL', bounds: FoldRaw['bounds']): FoldRaw => ({
    state: 'HALF_OPENED',
    orientation,
    bounds,
    isSeparating: true,
    occlusionType: 'NONE',
  });
  const WIN = { class: 'foldable-unfolded', width: 951, height: 669 } as const;

  it('a line spanning the window is its hinge', () => {
    expect(
      spansWindow(feat('VERTICAL', { left: 475.5, top: 0, right: 475.5, bottom: 669 }), WIN),
    ).toBe(true);
    expect(
      spansWindow(feat('HORIZONTAL', { left: 0, top: 334, right: 951, bottom: 334 }), WIN),
    ).toBe(true);
    // 3-button navigation takes about a tenth off the height.
    expect(
      spansWindow(feat('VERTICAL', { left: 420, top: 0, right: 421, bottom: 701 }), {
        width: 841,
        height: 613,
      }),
    ).toBe(true);
  });

  it('a horizontal line 466 wide across a 951 wide window is the screen it just left', () => {
    const stale = feat('HORIZONTAL', { left: 0, top: 339, right: 466, bottom: 339 });
    expect(spansWindow(stale, WIN)).toBe(false);
    // Ignored: no tabletop flash, the fold line stays at the window centre.
    const info = resolveFold(stale, WIN);
    expect(info.posture).toBe('flat');
    expect(info.tabletop).toBe(false);
    expect(info.source).toBe('none');
    expect(info.lineX).toBe(951 / 2);
  });

  it('a vertical line from the other screen is ignored too', () => {
    expect(spansWindow(feat('VERTICAL', { left: 233, top: 0, right: 233, bottom: 300 }), WIN)).toBe(
      false,
    );
  });

  it('an 868 x 669 window (the strip outside it) keeps a 669 high vertical line', () => {
    expect(
      spansWindow(feat('VERTICAL', { left: 475.5, top: 0, right: 475.5, bottom: 669 }), {
        width: 868,
        height: 669,
      }),
    ).toBe(true);
  });

  it('the tolerance edges: vertical 0.8 to 1.2 of the height, horizontal 0.9 to 1.1 of the width', () => {
    const v = (extent: number) =>
      spansWindow(feat('VERTICAL', { left: 400, top: 0, right: 400, bottom: extent }), {
        width: 800,
        height: 1000,
      });
    expect(v(800)).toBe(true);
    expect(v(799.9)).toBe(false);
    expect(v(1200)).toBe(true);
    expect(v(1200.1)).toBe(false);
    const h = (extent: number) =>
      spansWindow(feat('HORIZONTAL', { left: 0, top: 500, right: extent, bottom: 500 }), {
        width: 1000,
        height: 800,
      });
    expect(h(900)).toBe(true);
    expect(h(899.9)).toBe(false);
    expect(h(1100)).toBe(true);
    expect(h(1100.1)).toBe(false);
  });
});
