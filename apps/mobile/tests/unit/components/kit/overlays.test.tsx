import { Animated, PanResponder, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Trash2, FolderInput } from 'lucide-react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import {
  ActionList,
  DropMenu,
  KitPlatformProvider,
  Sheet,
  SheetHeader,
  SwipeRow,
  ToastHost,
  toast,
} from '@/components/kit';
import { useToasts } from '@/state/toastStore';
import { renderKit, styleOf } from './helpers';

describe('Sheet', () => {
  it('renders when open and closes from the scrim', async () => {
    const onClose = jest.fn();
    const { getByText, getByTestId } = await renderKit(
      <Sheet open onClose={onClose} label="Sort">
        <Text>sheet body</Text>
      </Sheet>,
    );
    expect(getByText('sheet body')).toBeTruthy();
    expect(getByTestId('sheet').props.accessibilityLabel).toBe('Sort');
    // The modal panel hides its siblings from accessibility; the scrim is still tappable.
    await fireEvent.press(getByTestId('sheet-scrim', { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows toasts raised while it is open (its modal window covers the app-level host)', async () => {
    useToasts.setState({ toasts: [] });
    const { getByText } = await renderKit(
      <Sheet open onClose={() => undefined} label="Releases">
        <Text>sheet body</Text>
      </Sheet>,
    );
    await act(async () => {
      toast({ message: 'Another download already has this torrent', tone: 'err' });
    });
    expect(getByText('Another download already has this torrent')).toBeTruthy();
    useToasts.setState({ toasts: [] });
  });

  it('avoidKeyboard still renders the panel', async () => {
    const { getByText } = await renderKit(
      <Sheet open avoidKeyboard onClose={() => undefined} label="Name">
        <Text>with input</Text>
      </Sheet>,
    );
    expect(getByText('with input')).toBeTruthy();
  });

  it('calls onOpened once the open slide has finished', async () => {
    const onOpened = jest.fn();
    await renderKit(
      <Sheet open onClose={() => undefined} onOpened={onOpened} label="Name">
        <Text>body</Text>
      </Sheet>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(onOpened).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when never opened', async () => {
    const { queryByText } = await renderKit(
      <Sheet open={false} onClose={() => undefined} label="Sort">
        <Text>sheet body</Text>
      </Sheet>,
    );
    expect(queryByText('sheet body')).toBeNull();
  });

  // Regression: a Sheet that mounts closed runs its close animation; opening it
  // before that finished stopped the animation, whose completion callback then
  // unmounted the just-opened sheet (seen under Jest as "the sheet never opens").
  function Toggle({ open }: { open: boolean }) {
    return (
      <Sheet open={open} onClose={() => undefined} label="Sort">
        <Text>sheet body</Text>
      </Sheet>
    );
  }

  it('opens when toggled open right after mounting closed', async () => {
    const view = await renderKit(<Toggle open={false} />);
    await view.rerender(
      <ThemeProvider>
        <KitPlatformProvider platform="ios">
          <Toggle open />
        </KitPlatformProvider>
      </ThemeProvider>,
    );
    expect(await view.findByText('sheet body')).toBeTruthy();
    // Let any animation callbacks settle; the sheet must stay open.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(view.queryByText('sheet body')).toBeTruthy();
  });

  it('stays open when reopened during its close animation', async () => {
    const wrap = (open: boolean) => (
      <ThemeProvider>
        <KitPlatformProvider platform="ios">
          <Toggle open={open} />
        </KitPlatformProvider>
      </ThemeProvider>
    );
    const view = await renderKit(<Toggle open />);
    expect(view.getByText('sheet body')).toBeTruthy();
    await view.rerender(wrap(false));
    await view.rerender(wrap(true));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(view.queryByText('sheet body')).toBeTruthy();
  });

  it('unmounts after its close animation finishes', async () => {
    const wrap = (open: boolean) => (
      <ThemeProvider>
        <KitPlatformProvider platform="ios">
          <Toggle open={open} />
        </KitPlatformProvider>
      </ThemeProvider>
    );
    const view = await renderKit(<Toggle open />);
    await view.rerender(wrap(false));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(view.queryByText('sheet body')).toBeNull();
  });
});

describe('SheetHeader', () => {
  it('iOS: close circle; edit sheets get Cancel + Done', async () => {
    const onClose = jest.fn();
    const onDone = jest.fn();
    const { getByTestId } = await renderKit(
      <SheetHeader title="Rename group" onClose={onClose} onDone={onDone} />,
    );
    expect(getByTestId('sheet-close').props.accessibilityLabel).toBe('Cancel');
    await fireEvent.press(getByTestId('sheet-done'));
    expect(onDone).toHaveBeenCalled();
  });

  it('Android: no close button, Done is a text button', async () => {
    const { queryByTestId, getByText } = await renderKit(
      <SheetHeader
        title="Rename group"
        onClose={() => undefined}
        onDone={() => undefined}
        doneLabel="Save"
      />,
      'android',
    );
    expect(queryByTestId('sheet-close')).toBeNull();
    expect(getByText('Save')).toBeTruthy();
  });
});

describe('ActionList / DropMenu', () => {
  const items = [
    { icon: FolderInput, label: 'Move to group', onPress: jest.fn() },
    { icon: Trash2, label: 'Delete series', onPress: jest.fn(), danger: true },
  ];

  it('ActionList rows fire', async () => {
    const { getByTestId } = await renderKit(<ActionList items={items} />);
    await fireEvent.press(getByTestId('action-delete-series'));
    expect(items[1]!.onPress).toHaveBeenCalled();
  });

  it('DropMenu closes then runs the item', async () => {
    const onClose = jest.fn();
    const { getByTestId } = await renderKit(
      <DropMenu open onClose={onClose} groups={[items.slice(0, 1), items.slice(1)]} />,
      'android',
    );
    await fireEvent.press(getByTestId('menu-move-to-group'));
    expect(onClose).toHaveBeenCalled();
    expect(items[0]!.onPress).toHaveBeenCalled();
  });
});

describe('SwipeRow', () => {
  it('iOS: the revealed Remove action commits', async () => {
    const onRemove = jest.fn();
    const { getByTestId } = await renderKit(
      <SwipeRow onRemove={onRemove} collapse={false}>
        <Text>row</Text>
      </SwipeRow>,
    );
    await fireEvent.press(getByTestId('swipe-row-action'));
    expect(onRemove).toHaveBeenCalled();
  });

  // Activity: a queue row can be swiped while downloading, then flips to
  // importing (disabled) under the user's finger or with the action open.
  it('iOS: turning disabled on reads the live value, closes and hides the action', async () => {
    type PanConfig = Parameters<typeof PanResponder.create>[0];
    const configs: PanConfig[] = [];
    const realCreate = PanResponder.create.bind(PanResponder);
    const spy = jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
      configs.push(config);
      return realCreate(config);
    });
    const onRemove = jest.fn();
    const row = (disabled: boolean) => (
      <SwipeRow onRemove={onRemove} collapse={false} disabled={disabled}>
        <Text>row</Text>
      </SwipeRow>
    );
    const { queryByTestId, rerender } = await renderKit(row(false));
    const pan = configs[configs.length - 1]!;
    const move = { dx: -60, dy: 0 } as Parameters<NonNullable<PanConfig['onPanResponderMove']>>[1];
    const ev = {} as Parameters<NonNullable<PanConfig['onPanResponderMove']>>[0];
    expect(pan.onMoveShouldSetPanResponder?.(ev, move)).toBe(true);
    // Swipe far enough to leave the action revealed.
    await act(async () => pan.onPanResponderRelease?.(ev, move));
    expect(queryByTestId('swipe-row-action')).toBeTruthy();

    // downloading -> importing: the row is now disabled.
    await rerender(
      <ThemeProvider>
        <KitPlatformProvider platform="ios">{row(true)}</KitPlatformProvider>
      </ThemeProvider>,
    );
    expect(pan.onMoveShouldSetPanResponder?.(ev, move)).toBe(false);
    expect(queryByTestId('swipe-row-action')).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('iOS: a remove cut short by turning disabled does not remove the row', async () => {
    const onRemove = jest.fn();
    const row = (disabled: boolean) => (
      <SwipeRow onRemove={onRemove} disabled={disabled}>
        <Text>row</Text>
      </SwipeRow>
    );
    const view = await renderKit(row(false));
    // Start the 200ms collapse, then the download turns importing.
    await fireEvent.press(view.getByTestId('swipe-row-action'));
    await view.rerender(
      <ThemeProvider>
        <KitPlatformProvider platform="ios">{row(true)}</KitPlatformProvider>
      </ThemeProvider>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(onRemove).not.toHaveBeenCalled();
    expect(view.getByText('row')).toBeTruthy();
    expect(styleOf(view.getByTestId('swipe-row')).opacity).toBe(1);
  });

  it('iOS: turning disabled on mid-drag springs the row back to 0', async () => {
    type PanConfig = Parameters<typeof PanResponder.create>[0];
    const configs: PanConfig[] = [];
    const realCreate = PanResponder.create.bind(PanResponder);
    const spy = jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
      configs.push(config);
      return realCreate(config);
    });
    const row = (disabled: boolean) => (
      <SwipeRow onRemove={() => undefined} disabled={disabled} testID="drag">
        <Text>row</Text>
      </SwipeRow>
    );
    const view = await renderKit(row(false));
    const pan = configs[configs.length - 1]!;
    const ev = {} as Parameters<NonNullable<PanConfig['onPanResponderMove']>>[0];
    const g = { dx: -40, dy: 0 } as Parameters<NonNullable<PanConfig['onPanResponderMove']>>[1];
    // The sliding layer is the nearest ancestor of the content with a transform.
    type Node = { props: { style?: unknown }; parent: Node | null };
    const translateX = () => {
      let el: Node | null = view.getByText('row') as unknown as Node;
      while (el && styleOf(el).transform === undefined) el = el.parent;
      return el ? styleOf(el).transform[0].translateX : undefined;
    };
    await act(async () => pan.onPanResponderMove?.(ev, g));
    expect(translateX()).toBe(-40);
    // The spring runs on the native driver, so assert it was started toward 0.
    const spring = jest.spyOn(Animated, 'spring');
    await view.rerender(
      <ThemeProvider>
        <KitPlatformProvider platform="ios">{row(true)}</KitPlatformProvider>
      </ThemeProvider>,
    );
    expect(spring).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 0 }));
    // Further drags are ignored while disabled.
    expect(pan.onMoveShouldSetPanResponder?.(ev, g)).toBe(false);
    spring.mockRestore();
    spy.mockRestore();
  });

  it('iOS: a row unmounted mid-collapse is still removed, once', async () => {
    const onRemove = jest.fn();
    const view = await renderKit(
      <SwipeRow onRemove={onRemove}>
        <Text>row</Text>
      </SwipeRow>,
    );
    // E.g. the list refetches and drops the row before the 200ms collapse ends.
    await fireEvent.press(view.getByTestId('swipe-row-action'));
    await view.unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('iOS: a double tap on the action removes once', async () => {
    const onRemove = jest.fn();
    const view = await renderKit(
      <SwipeRow onRemove={onRemove}>
        <Text>row</Text>
      </SwipeRow>,
    );
    await fireEvent.press(view.getByTestId('swipe-row-action'));
    await fireEvent.press(view.getByTestId('swipe-row-action'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('Android: no swipe action; long press selects', async () => {
    const onLongPress = jest.fn();
    const { getByTestId, queryByTestId } = await renderKit(
      <SwipeRow onRemove={() => undefined} onLongPress={onLongPress}>
        <Text>row</Text>
      </SwipeRow>,
      'android',
    );
    expect(queryByTestId('swipe-row-action')).toBeNull();
    await fireEvent(getByTestId('swipe-row'), 'longPress');
    expect(onLongPress).toHaveBeenCalled();
  });
});

describe('ToastHost', () => {
  beforeEach(() => useToasts.setState({ toasts: [] }));

  it('renders a sub line and an Undo action', async () => {
    const undo = jest.fn();
    const { getByText, getByTestId, queryByText } = await render(
      <ThemeProvider>
        <ToastHost />
      </ThemeProvider>,
    );
    await act(async () => {
      toast({
        message: 'Removed 3 volumes',
        sub: '1.2 GB freed',
        action: { label: 'Undo', onPress: undo },
      });
    });
    expect(getByText('1.2 GB freed')).toBeTruthy();
    await act(async () => {
      await fireEvent.press(getByTestId('toast-action'));
    });
    expect(undo).toHaveBeenCalled();
    expect(queryByText('Removed 3 volumes')).toBeNull();
  });
});
