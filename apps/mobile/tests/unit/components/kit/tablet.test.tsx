import { Text } from 'react-native';
import { act, fireEvent, render, renderHook } from '@testing-library/react-native';
import { Trash2, Pencil } from 'lucide-react-native';
import {
  AdaptiveSheet,
  ContextMenu,
  TabletDialog,
  TabletPopover,
  TabletSheet,
  ToastHost,
  placePopover,
  toast,
  toastUndo,
  useContextMenu,
  deviceNounTitle,
  useDeviceName,
  useDeviceNoun,
  CTX_LONG_PRESS_MS,
} from '@/components/kit';
import { placeMenu } from '@/components/kit/tablet';
import { useToasts } from '@/state/toastStore';
import { isTabletDevice } from '@/responsive/deviceKind';
import { renderKit, styleOf, T, wrapKit } from './helpers';

// Tablet-sized window by default in this file; individual tests resize it.
const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
function resize(width: number, height: number) {
  mockWin.width = width;
  mockWin.height = height;
}
beforeEach(() => resize(1180, 820));

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 400));
  });

describe('TabletSheet', () => {
  it('iPad: a centred form sheet with a title, X right and a scrim that closes', async () => {
    const onClose = jest.fn();
    const { getByText, getByTestId } = await renderKit(
      <TabletSheet open onClose={onClose} label="Sort" title="Sort by">
        <Text>sheet body</Text>
      </TabletSheet>,
    );
    expect(getByText('Sort by')).toBeTruthy();
    expect(getByText('sheet body')).toBeTruthy();
    expect(getByTestId('tablet-sheet').props.accessibilityLabel).toBe('Sort');
    expect(styleOf(getByTestId('tablet-sheet')).maxWidth).toBe(600);
    await fireEvent.press(getByTestId('sheet-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.press(getByTestId('tablet-sheet-scrim', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('iPad: edit sheets put Cancel left and a round check right; wide is 760', async () => {
    const onDone = jest.fn();
    const { getByTestId } = await renderKit(
      <TabletSheet open wide onClose={() => undefined} onDone={onDone} label="Edit" title="Edit">
        <Text>body</Text>
      </TabletSheet>,
    );
    expect(getByTestId('sheet-close').props.accessibilityLabel).toBe('Cancel');
    expect(styleOf(getByTestId('tablet-sheet')).maxWidth).toBe(760);
    await fireEvent.press(getByTestId('sheet-done'));
    expect(onDone).toHaveBeenCalled();
  });

  it('Android: a modal side sheet from the trailing edge with Save and Cancel pinned', async () => {
    const onDone = jest.fn();
    const onClose = jest.fn();
    const { getByText, getByTestId } = await renderKit(
      <TabletSheet open onClose={onClose} onDone={onDone} label="Edit" title="Edit series">
        <Text>body</Text>
      </TabletSheet>,
      'android',
    );
    const panel = styleOf(getByTestId('tablet-sheet-panel'));
    expect(panel.width).toBe(420);
    expect(panel.right).toBe(0);
    expect(panel.backgroundColor).toBe(T.elevated);
    expect(getByText('Save')).toBeTruthy();
    await fireEvent.press(getByTestId('sheet-done'));
    expect(onDone).toHaveBeenCalled();
    await fireEvent.press(getByTestId('sheet-cancel'));
    expect(onClose).toHaveBeenCalled();
    await fireEvent.press(getByTestId('sheet-close'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('Android: wide is 560, narrowed to leave a 56 scrim strip, no footer without onDone', async () => {
    resize(500, 900);
    const { getByTestId, queryByTestId } = await renderKit(
      <TabletSheet open wide onClose={() => undefined} label="Filters" title="Filters">
        <Text>body</Text>
      </TabletSheet>,
      'android',
    );
    expect(styleOf(getByTestId('tablet-sheet-panel')).width).toBe(444);
    expect(queryByTestId('sheet-done')).toBeNull();
  });

  it('disables Done', async () => {
    const onDone = jest.fn();
    const { getByTestId } = await renderKit(
      <TabletSheet open doneDisabled onClose={() => undefined} onDone={onDone} label="E" title="E">
        <Text>body</Text>
      </TabletSheet>,
      'android',
    );
    await fireEvent.press(getByTestId('sheet-done'));
    expect(onDone).not.toHaveBeenCalled();
  });

  it('renders nothing while closed and unmounts after the exit animation', async () => {
    const wrap = (open: boolean) => (
      <TabletSheet open={open} onClose={() => undefined} label="S" title="S">
        <Text>sheet body</Text>
      </TabletSheet>
    );
    const view = await renderKit(wrap(false));
    expect(view.queryByText('sheet body')).toBeNull();
    const { wrapKit } = jest.requireActual('./helpers') as typeof import('./helpers');
    await view.rerender(wrapKit(wrap(true)));
    expect(await view.findByText('sheet body')).toBeTruthy();
    await view.rerender(wrapKit(wrap(false)));
    await settle();
    expect(view.queryByText('sheet body')).toBeNull();
  });
});

describe('AdaptiveSheet', () => {
  it('is the phone bottom sheet on a phone window', async () => {
    resize(402, 874);
    const { getByTestId, queryByTestId, getByText } = await renderKit(
      <AdaptiveSheet open onClose={() => undefined} label="Sort" title="Sort by">
        <Text>sheet body</Text>
      </AdaptiveSheet>,
    );
    expect(getByTestId('sheet')).toBeTruthy();
    expect(queryByTestId('tablet-sheet')).toBeNull();
    expect(getByText('Sort by')).toBeTruthy();
  });

  it('is the tablet sheet on a tablet window, on both platforms', async () => {
    const ios = await renderKit(
      <AdaptiveSheet open onClose={() => undefined} label="Sort" title="Sort by">
        <Text>sheet body</Text>
      </AdaptiveSheet>,
    );
    expect(ios.getByTestId('tablet-sheet')).toBeTruthy();
    expect(ios.queryByTestId('sheet')).toBeNull();
    const android = await renderKit(
      <AdaptiveSheet open onClose={() => undefined} label="Sort" title="Sort by">
        <Text>sheet body</Text>
      </AdaptiveSheet>,
      'android',
    );
    expect(android.getByTestId('tablet-sheet-panel')).toBeTruthy();
  });

  it('is a tablet sheet on an unfolded foldable and a bottom sheet when folded', async () => {
    resize(832, 880);
    const unfolded = await renderKit(
      <AdaptiveSheet open onClose={() => undefined} label="S" title="S">
        <Text>body</Text>
      </AdaptiveSheet>,
    );
    expect(unfolded.getByTestId('tablet-sheet')).toBeTruthy();
    resize(390, 844);
    const folded = await renderKit(
      <AdaptiveSheet open onClose={() => undefined} label="S" title="S">
        <Text>body</Text>
      </AdaptiveSheet>,
    );
    expect(folded.getByTestId('sheet')).toBeTruthy();
  });

  it('passes Done through to the phone SheetHeader', async () => {
    resize(402, 874);
    const onDone = jest.fn();
    const { getByTestId } = await renderKit(
      <AdaptiveSheet open onClose={() => undefined} onDone={onDone} label="E" title="E">
        <Text>body</Text>
      </AdaptiveSheet>,
    );
    await fireEvent.press(getByTestId('sheet-done'));
    expect(onDone).toHaveBeenCalled();
  });
});

describe('placePopover', () => {
  const win = { width: 1180, height: 820 };
  const size = { width: 360, height: 200 };
  it('goes on the trailing side of the anchor when it fits', () => {
    expect(placePopover({ x: 100, y: 300, width: 120, height: 40 }, size, win)).toEqual({
      left: 228,
      top: 300,
    });
  });
  it('flips to the leading side near the trailing edge', () => {
    expect(placePopover({ x: 1000, y: 300, width: 120, height: 40 }, size, win)).toEqual({
      left: 632,
      top: 300,
    });
  });
  it('centres on the anchor when neither side fits (narrow windows)', () => {
    const p = placePopover({ x: 100, y: 100, width: 100, height: 40 }, size, {
      width: 400,
      height: 800,
    });
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.left + size.width).toBeLessThanOrEqual(400 - 12);
  });
  it('clamps vertically inside the window', () => {
    expect(placePopover({ x: 100, y: 780, width: 50, height: 30 }, size, win).top).toBe(608);
    expect(placePopover({ x: 100, y: -20, width: 50, height: 30 }, size, win).top).toBe(12);
  });
});

describe('TabletPopover', () => {
  it('iPad: glass popover under the top-trailing corner, backdrop closes', async () => {
    const onClose = jest.fn();
    const { getByText, getByTestId } = await renderKit(
      <TabletPopover open onClose={onClose} label="Account">
        <Text>menu</Text>
      </TabletPopover>,
    );
    expect(getByText('menu')).toBeTruthy();
    const panel = styleOf(getByTestId('tablet-popover-panel'));
    expect(panel.right).toBe(20);
    expect(panel.top).toBe(76);
    expect(panel.width).toBe(360);
    await fireEvent.press(getByTestId('tablet-popover-backdrop', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalled();
  });

  it('Android: a floating card on a dimmed backdrop', async () => {
    const { getByText } = await renderKit(
      <TabletPopover open onClose={() => undefined} label="Account">
        <Text>menu</Text>
      </TabletPopover>,
      'android',
    );
    expect(getByText('menu')).toBeTruthy();
  });

  it('an anchored popover is hidden until measured, then placed beside the anchor', async () => {
    const { getByTestId } = await renderKit(
      <TabletPopover
        open
        onClose={() => undefined}
        label="Release"
        anchor={{ x: 100, y: 300, width: 120, height: 40 }}
      >
        <Text>details</Text>
      </TabletPopover>,
    );
    const panel = getByTestId('tablet-popover-panel');
    expect(styleOf(panel).opacity).toBe(0);
    await fireEvent(panel, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 200 } },
    });
    const placed = styleOf(getByTestId('tablet-popover-panel'));
    expect(placed.left).toBe(228);
    expect(placed.top).toBe(300);
  });

  // The root is modal only while open: during the exit animation (still
  // mounted) the prop turns false, so the view Fabric recycles afterwards
  // carries no modal flag into its next use (AppDelegate.swift clears the
  // flags UIKit sets on its own). A stale flag hid the next popover from
  // VoiceOver and XCUITest on iPad.
  it('is modal while open and drops the flag as it closes', async () => {
    const popover = (open: boolean) =>
      wrapKit(
        <TabletPopover open={open} onClose={() => undefined} label="Display settings">
          <Text>menu</Text>
        </TabletPopover>,
      );
    const view = await render(popover(true));
    const root = () => view.getByTestId('tablet-popover', { includeHiddenElements: true });
    expect(root().props.accessibilityViewIsModal).toBe(true);
    await view.rerender(popover(false));
    expect(root().props.accessibilityViewIsModal).toBe(false);
  });

  it('renders nothing while closed', async () => {
    const { queryByText } = await renderKit(
      <TabletPopover open={false} onClose={() => undefined} label="A">
        <Text>menu</Text>
      </TabletPopover>,
    );
    expect(queryByText('menu')).toBeNull();
  });
});

describe('ContextMenu', () => {
  const groups = (onEdit: () => void, onDelete: () => void) => [
    [{ icon: Pencil, label: 'Rename', onPress: onEdit, hint: 'R' }],
    [{ icon: Trash2, label: 'Delete', onPress: onDelete, danger: true }],
  ];

  it('opens at the press point, clamped to the window', () => {
    expect(placeMenu({ x: 100, y: 100 }, 2, false, { width: 1180, height: 820 })).toEqual({
      left: 100,
      top: 100,
    });
    expect(placeMenu({ x: 1170, y: 810 }, 2, true, { width: 1180, height: 820 })).toEqual({
      left: 908,
      top: 820 - (2 * 46 + 40 + 24),
    });
    expect(placeMenu({ x: -5, y: -5 }, 1, false, { width: 1180, height: 820 })).toEqual({
      left: 12,
      top: 12,
    });
  });

  it('iPad: runs an item after closing, danger is red, icon trails', async () => {
    const onClose = jest.fn();
    const onDelete = jest.fn();
    const { getByTestId, getByText } = await renderKit(
      <ContextMenu
        at={{ x: 200, y: 200 }}
        onClose={onClose}
        title="Chainsaw Man"
        groups={groups(jest.fn(), onDelete)}
      />,
    );
    expect(getByText('Chainsaw Man')).toBeTruthy();
    expect(styleOf(getByTestId('ctx-menu')).left).toBe(200);
    expect(styleOf(getByTestId('ctx-menu')).top).toBe(200);
    expect(styleOf(getByText('Delete')).color).toBe(T.err);
    await fireEvent.press(getByTestId('ctx-delete'));
    expect(onClose).toHaveBeenCalled();
    expect(onDelete).toHaveBeenCalled();
  });

  it('Android: M3 menu with 4dp corners', async () => {
    const { getByTestId } = await renderKit(
      <ContextMenu
        at={{ x: 10, y: 10 }}
        onClose={() => undefined}
        groups={groups(jest.fn(), jest.fn())}
      />,
      'android',
    );
    expect(getByTestId('ctx-rename')).toBeTruthy();
    await fireEvent.press(getByTestId('ctx-menu-backdrop'));
  });

  it('backdrop closes; nothing renders without a press point', async () => {
    const onClose = jest.fn();
    const view = await renderKit(
      <ContextMenu at={{ x: 10, y: 10 }} onClose={onClose} groups={groups(jest.fn(), jest.fn())} />,
    );
    await fireEvent.press(view.getByTestId('ctx-menu-backdrop', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalled();
    const none = await renderKit(
      <ContextMenu at={null} onClose={() => undefined} groups={groups(jest.fn(), jest.fn())} />,
    );
    expect(none.queryByTestId('ctx-menu')).toBeNull();
  });

  it('useContextMenu opens at the long-press point after 450 ms', async () => {
    const { result } = await renderHook(() => useContextMenu());
    expect(result.current.pressProps.delayLongPress).toBe(CTX_LONG_PRESS_MS);
    expect(CTX_LONG_PRESS_MS).toBe(450);
    expect(result.current.at).toBeNull();
    await act(async () => {
      result.current.pressProps.onLongPress({
        nativeEvent: { pageX: 321, pageY: 123 },
      } as never);
    });
    expect(result.current.at).toEqual({ x: 321, y: 123 });
    await act(async () => result.current.close());
    expect(result.current.at).toBeNull();
  });
});

describe('TabletDialog', () => {
  it('iPad: centred alert with capsule buttons', async () => {
    const onClose = jest.fn();
    const onConfirm = jest.fn();
    const { getByText, getByTestId } = await renderKit(
      <TabletDialog
        open
        onClose={onClose}
        title="Delete group?"
        body="Series move back to the library."
        confirm="Delete"
        onConfirm={onConfirm}
        danger
      />,
    );
    expect(getByText('Delete group?')).toBeTruthy();
    expect(getByText('Series move back to the library.')).toBeTruthy();
    expect(styleOf(getByTestId('tablet-dialog-confirm')).backgroundColor).toBe(T.err);
    await fireEvent.press(getByTestId('tablet-dialog-confirm'));
    expect(onConfirm).toHaveBeenCalled();
    await fireEvent.press(getByTestId('tablet-dialog-cancel'));
    expect(onClose).toHaveBeenCalled();
  });

  it('Android: M3 dialog, text buttons, danger confirm in err', async () => {
    const onConfirm = jest.fn();
    const { getByText, getByTestId } = await renderKit(
      <TabletDialog
        open
        onClose={() => undefined}
        title="Sign out?"
        confirm="Sign out"
        onConfirm={onConfirm}
        danger
      />,
      'android',
    );
    expect(styleOf(getByText('Sign out', { exact: true, includeHiddenElements: true })).color).toBe(
      T.err,
    );
    await fireEvent.press(getByTestId('tablet-dialog-confirm'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('confirmDisabled and busy block the confirm; children render between body and buttons', async () => {
    const onConfirm = jest.fn();
    const { getByTestId, getByText, rerender } = await renderKit(
      <TabletDialog
        open
        onClose={() => undefined}
        title="Rename"
        confirm="Save"
        onConfirm={onConfirm}
        confirmDisabled
      >
        <Text>field</Text>
      </TabletDialog>,
    );
    expect(getByText('field')).toBeTruthy();
    await fireEvent.press(getByTestId('tablet-dialog-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
    const { wrapKit } = jest.requireActual('./helpers') as typeof import('./helpers');
    await rerender(
      wrapKit(
        <TabletDialog
          open
          onClose={() => undefined}
          title="Rename"
          confirm="Save"
          onConfirm={onConfirm}
          busy
        />,
      ),
    );
    expect(getByText('...')).toBeTruthy();
    await fireEvent.press(getByTestId('tablet-dialog-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('toasts on tablets', () => {
  beforeEach(() => useToasts.setState({ toasts: [] }));

  it('toastUndo queues a toast whose Undo runs the callback and dismisses it', async () => {
    const undo = jest.fn();
    const { getByTestId } = await renderKit(<ToastHost />);
    await act(async () => toastUndo('Removed Vol 3', undo));
    await fireEvent.press(getByTestId('toast-action'));
    expect(undo).toHaveBeenCalled();
    expect(useToasts.getState().toasts).toHaveLength(0);
    expect(useToasts.getState().toasts.length).toBe(0);
  });

  it('toastUndo lasts 3.4 s', async () => {
    toastUndo('Removed', () => undefined);
    expect(useToasts.getState().toasts[0]?.durationMs).toBe(3400);
  });

  it('iPad: the pill is centred near the bottom (no tab bar), capped at 560', async () => {
    const { getByTestId } = await renderKit(<ToastHost />);
    await act(async () => toast({ message: 'Saved', sub: 'Library updated' }));
    const host = styleOf(getByTestId('toast-card').parent!.parent!);
    expect(host.bottom).toBe(32);
    expect(host.left).toBe(0);
    expect(styleOf(getByTestId('toast-card')).maxWidth).toBe(560);
  });

  it('Android: a snackbar on the leading edge of the content, past the rail', async () => {
    const { getByTestId } = await renderKit(<ToastHost />, 'android');
    await act(async () => toast({ message: 'Saved' }));
    const host = styleOf(getByTestId('toast-card').parent!.parent!);
    expect(host.left).toBe(120);
    expect(host.bottom).toBe(36);
    expect(styleOf(getByTestId('toast-card')).maxWidth).toBe(560);
  });

  it('phones keep the tab-bar offsets', async () => {
    resize(402, 874);
    const { getByTestId } = await renderKit(<ToastHost />);
    await act(async () => toast({ message: 'Saved' }));
    const host = styleOf(getByTestId('toast-card').parent!.parent!);
    expect(host.bottom).toBe(120);
    expect(host.left).toBe(0);
  });
});

describe('useDeviceName', () => {
  const name = async (platform: 'ios' | 'android') => {
    const { wrapKit } = jest.requireActual('./helpers') as typeof import('./helpers');
    const { result } = await renderHook(() => useDeviceName(), {
      wrapper: ({ children }) => wrapKit(<>{children}</>, platform),
    });
    return result.current;
  };
  it('names the device per platform; on iOS only the iPad idiom says iPad, not the window class', async () => {
    // A tablet-sized window on a device without the iPad idiom (an iPhone Duo, open).
    expect(await name('ios')).toBe('this iPhone');
    expect(await name('android')).toBe('this tablet');
    resize(832, 880);
    expect(await name('ios')).toBe('this iPhone');
    expect(await name('android')).toBe('this phone');
    resize(402, 874);
    expect(await name('ios')).toBe('this iPhone');
    expect(await name('android')).toBe('this phone');
  });
  it('keeps saying iPad / tablet in a near-square or narrow window on a tablet device', async () => {
    (isTabletDevice as jest.Mock).mockReturnValue(true);
    try {
      resize(832, 880);
      expect(await name('ios')).toBe('this iPad');
      expect(await name('android')).toBe('this tablet');
      resize(402, 874);
      expect(await name('ios')).toBe('this iPad');
      expect(await name('android')).toBe('this tablet');
    } finally {
      (isTabletDevice as jest.Mock).mockReturnValue(false);
    }
  });
});

describe('device wording is one source for name and noun', () => {
  const both = async (platform: 'ios' | 'android') => {
    const { wrapKit } = jest.requireActual('./helpers') as typeof import('./helpers');
    const { result } = await renderHook(() => ({ name: useDeviceName(), noun: useDeviceNoun() }), {
      wrapper: ({ children }) => wrapKit(<>{children}</>, platform),
    });
    return result.current;
  };
  const device = (opts: { tablet?: boolean }) => {
    (isTabletDevice as jest.Mock).mockReturnValue(opts.tablet === true);
  };
  afterEach(() => device({}));

  it.each([
    // [label, platform, window, device, expected]
    ['iPhone', 'ios', [402, 874], {}, 'this iPhone'],
    ['iPhone Duo folded (cover screen)', 'ios', [382, 678], {}, 'this iPhone'],
    ['iPhone Duo unfolded (inner screen, with a hinge)', 'ios', [832, 880], {}, 'this iPhone'],
    [
      'iPhone Duo open, 951x669, before the hinge answers (no hinge)',
      'ios',
      [951, 669],
      {},
      'this iPhone',
    ],
    ['iPad', 'ios', [820, 1180], { tablet: true }, 'this iPad'],
    ['iPad in Split View', 'ios', [402, 874], { tablet: true }, 'this iPad'],
    ['Android phone', 'android', [412, 915], {}, 'this phone'],
    ['Android foldable, folded', 'android', [412, 915], {}, 'this phone'],
    ['Android foldable, unfolded', 'android', [832, 880], {}, 'this phone'],
    ['Android tablet', 'android', [1280, 800], { tablet: true }, 'this tablet'],
  ] as const)('%s says the same on both hooks: %s', async (_l, platform, [w, h], dev, expected) => {
    resize(w, h);
    device(dev);
    const { name, noun } = await both(platform);
    expect(name).toBe(expected);
    expect(noun).toBe(expected);
  });
});

describe('useDeviceNoun', () => {
  const noun = async (platform: 'ios' | 'android') => {
    const { wrapKit } = jest.requireActual('./helpers') as typeof import('./helpers');
    const { result } = await renderHook(() => useDeviceNoun(), {
      wrapper: ({ children }) => wrapKit(<>{children}</>, platform),
    });
    return result.current;
  };
  it('says this iPad / this tablet on tablets, this iPhone on every iPhone and this phone on Android', async () => {
    expect(await noun('ios')).toBe('this iPhone'); // a tablet-sized window, no iPad idiom
    expect(await noun('android')).toBe('this tablet');
    // A near-square window on a phone-class device: an unfolded foldable.
    resize(832, 880);
    expect(await noun('ios')).toBe('this iPhone');
    expect(await noun('android')).toBe('this phone');
    // The same window on a tablet device (Split View, split-screen).
    (isTabletDevice as jest.Mock).mockReturnValue(true);
    expect(await noun('ios')).toBe('this iPad');
    expect(await noun('android')).toBe('this tablet');
    (isTabletDevice as jest.Mock).mockReturnValue(false);
    resize(402, 874);
    expect(await noun('ios')).toBe('this iPhone');
    expect(await noun('android')).toBe('this phone');
  });
  it('capitalises a noun that starts a sentence', () => {
    expect(deviceNounTitle('this iPad')).toBe('This iPad');
    expect(deviceNounTitle('this phone')).toBe('This phone');
  });
});
