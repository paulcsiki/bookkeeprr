import { useState } from 'react';
import { Clipboard, Keyboard, Text } from 'react-native';
import { act, fireEvent } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import {
  Card,
  CodeBox,
  FloatingBar,
  Lead,
  ListGroup,
  ListRow,
  NumberStepper,
  RowAction,
  SecretField,
  TestButton,
  TypeChips,
  useDirty,
} from '@/components/kit';
import { useToasts } from '@/state/toastStore';
import type { ContentType } from '@/api/schemas';
import { renderKit, styleOf, T, wrapKit } from './helpers';

describe('Card', () => {
  it('renders a trailing header action that does not grow the header', async () => {
    const { getByTestId, getByText } = await renderKit(
      <Card title="Indexers" action={<Text>Add</Text>} testID="c">
        <Text>body</Text>
      </Card>,
    );
    expect(getByText('Indexers')).toBeTruthy();
    expect(getByTestId('c-action')).toBeTruthy();
    expect(styleOf(getByTestId('c-action')).marginVertical).toBe(-8);
  });

  it('warn tone borders in the warn colour, danger in err', async () => {
    const warn = await renderKit(
      <Card title="Careful" tone="warn" testID="c">
        <Text>x</Text>
      </Card>,
    );
    expect(styleOf(warn.getByTestId('c')).borderColor).toBe(T.warn);
    const danger = await renderKit(
      <Card title="Delete" tone="danger" testID="d">
        <Text>x</Text>
      </Card>,
    );
    expect(styleOf(danger.getByTestId('d')).borderColor).toBe(T.err);
  });
});

describe('ListGroup', () => {
  it('marks only the last real row last (conditional rows are skipped)', async () => {
    const show = false;
    const { getByTestId } = await renderKit(
      <ListGroup>
        <ListRow label="One" testID="r1" />
        <ListRow label="Two" testID="r2" />
        {show ? <ListRow label="Three" testID="r3" /> : null}
      </ListGroup>,
    );
    expect(styleOf(getByTestId('r1')).borderBottomWidth).toBe(1);
    expect(styleOf(getByTestId('r2')).borderBottomWidth).toBe(0);
  });
});

describe('NumberStepper', () => {
  function Harness({
    initial = 4,
    onChange,
  }: {
    initial?: number;
    onChange?: (v: number) => void;
  }) {
    const [v, setV] = useState(initial);
    return (
      <NumberStepper
        label="Downloads at once"
        value={v}
        min={1}
        max={10}
        unit="items"
        hint="Per client"
        onChange={(n) => {
          setV(n);
          onChange?.(n);
        }}
        testID="ns"
      />
    );
  }

  it('steps and clamps at the bounds', async () => {
    const onChange = jest.fn();
    const { getByTestId } = await renderKit(<Harness initial={9} onChange={onChange} />);
    await fireEvent.press(getByTestId('ns-inc'));
    expect(onChange).toHaveBeenLastCalledWith(10);
    expect(getByTestId('ns-inc').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(getByTestId('ns-dec'));
    expect(onChange).toHaveBeenLastCalledWith(9);
  });

  it('accepts typing and clamps on blur', async () => {
    const onChange = jest.fn();
    const { getByTestId } = await renderKit(<Harness onChange={onChange} />);
    const input = getByTestId('ns-input');
    await fireEvent.changeText(input, '7');
    expect(onChange).toHaveBeenLastCalledWith(7);
    await fireEvent.changeText(input, '99');
    expect(onChange).toHaveBeenLastCalledWith(7);
    await fireEvent(input, 'blur');
    expect(onChange).toHaveBeenLastCalledWith(10);
    expect(getByTestId('ns-input').props.value).toBe('10');
  });

  it('shows the unit, the hint, and an error in place of the hint', async () => {
    const { getByText, queryByText, rerender } = await renderKit(
      <NumberStepper
        label="Poll"
        value={5}
        min={1}
        max={9}
        unit="min"
        hint="How often"
        onChange={() => undefined}
      />,
    );
    expect(getByText('min')).toBeTruthy();
    expect(getByText('How often')).toBeTruthy();
    await rerender(
      wrapKit(
        <NumberStepper
          label="Poll"
          value={5}
          min={1}
          max={9}
          hint="How often"
          error="Too slow"
          onChange={() => undefined}
        />,
      ),
    );
    expect(getByText('Too slow')).toBeTruthy();
    expect(queryByText('How often')).toBeNull();
  });
});

describe('SecretField', () => {
  it('stored: shows Stored encrypted, Replace opens a masked field, Cancel clears it', async () => {
    const onChangeText = jest.fn();
    const { getByTestId, getByText, queryByTestId } = await renderKit(
      <SecretField label="API key" stored value="" onChangeText={onChangeText} testID="sk" />,
    );
    expect(getByText('Stored encrypted')).toBeTruthy();
    expect(queryByTestId('sk-input')).toBeNull();
    await fireEvent.press(getByTestId('sk-replace'));
    expect(getByTestId('sk-input').props.secureTextEntry).toBeFalsy();
    expect(getByText('The current value stays until you save a new one.')).toBeTruthy();
    await fireEvent.press(getByTestId('sk-cancel'));
    expect(onChangeText).toHaveBeenLastCalledWith('');
    expect(getByText('Stored encrypted')).toBeTruthy();
  });

  it('not stored: starts as an empty field with no Cancel', async () => {
    const onChangeText = jest.fn();
    const { getByTestId, queryByTestId } = await renderKit(
      <SecretField label="Key" stored={false} value="" onChangeText={onChangeText} testID="sk" />,
    );
    await fireEvent.changeText(getByTestId('sk-input'), 'abc');
    expect(onChangeText).toHaveBeenCalledWith('abc');
    expect(queryByTestId('sk-cancel')).toBeNull();
  });

  it('is not an autofill password: no Save Password prompt for an API key', async () => {
    const { getByTestId } = await renderKit(
      <SecretField label="Key" stored={false} value="" onChangeText={jest.fn()} testID="sk" />,
    );
    expect(getByTestId('sk-input').props.autoComplete).toBe('off');
    expect(getByTestId('sk-input').props.textContentType).toBe('none');
    expect(getByTestId('sk-input').props.secureTextEntry).toBeFalsy();
    expect(getByTestId('sk-input').props.spellCheck).toBe(false);
    expect(getByTestId('sk-input').props.autoCorrect).toBe(false);
  });

  // A tiny controlled host so typing feeds the value back like a screen does.
  function Host({ initial = '' }: { initial?: string }) {
    const [v, setV] = useState(initial);
    return <SecretField label="Key" stored={false} value={v} onChangeText={setV} testID="sk" />;
  }

  it('masks an idle value with bullets, keeps the real value editable while focused', async () => {
    const { getByTestId } = await renderKit(<Host initial="abcd" />);
    const input = () => getByTestId('sk-input');
    expect(input().props.value).toBe('\u2022\u2022\u2022\u2022');
    expect(input().props.contextMenuHidden).toBe(true);
    await fireEvent(input(), 'focus');
    expect(input().props.value).toBe('abcd');
    expect(input().props.contextMenuHidden).toBe(false);
    // insert in the middle, delete, then paste a whole value
    await fireEvent.changeText(input(), 'abXcd');
    expect(input().props.value).toBe('abXcd');
    await fireEvent.changeText(input(), 'abcd');
    await fireEvent.changeText(input(), 'abc');
    expect(input().props.value).toBe('abc');
    await fireEvent.changeText(input(), 'pasted-secret-key');
    await fireEvent(input(), 'blur');
    expect(input().props.value).toBe('\u2022'.repeat('pasted-secret-key'.length));
  });

  it('the eye reveals and re-masks; hiding while focused leaves the field', async () => {
    const { getByTestId } = await renderKit(<Host initial="abc" />);
    await fireEvent.press(getByTestId('sk-reveal'));
    expect(getByTestId('sk-input').props.value).toBe('abc');
    await fireEvent.press(getByTestId('sk-reveal'));
    expect(getByTestId('sk-input').props.value).toBe('\u2022\u2022\u2022');
    // focused (plain) then Hide: masks immediately
    await fireEvent(getByTestId('sk-input'), 'focus');
    await fireEvent.press(getByTestId('sk-reveal'));
    await fireEvent(getByTestId('sk-input'), 'blur');
    expect(getByTestId('sk-input').props.value).toBe('\u2022\u2022\u2022');
  });

  it('masked: labelled hidden with only a length exposed; focused or revealed: the value', async () => {
    const { getByTestId } = await renderKit(<Host initial="abcd" />);
    const input = () => getByTestId('sk-input');
    expect(input().props.accessibilityLabel).toBe('Key, hidden');
    expect(input().props.accessibilityValue).toEqual({ text: '4 characters' });
    await fireEvent(input(), 'focus');
    expect(input().props.accessibilityLabel).toBe('Key');
    expect(input().props.accessibilityValue).toBeUndefined();
  });

  it('focus puts the caret at the end of the real text', async () => {
    const { getByTestId } = await renderKit(<Host initial="abcd" />);
    expect(getByTestId('sk-input').props.selection).toBeUndefined();
    await fireEvent(getByTestId('sk-input'), 'focus');
    expect(getByTestId('sk-input').props.selection).toEqual({ start: 4, end: 4 });
    await fireEvent(getByTestId('sk-input'), 'selectionChange', {
      nativeEvent: { selection: { start: 4, end: 4 } },
    });
    expect(getByTestId('sk-input').props.selection).toBeUndefined();
  });

  it('token keyboard hints: no suggestions, no autofill', async () => {
    const { getByTestId } = await renderKit(<Host />);
    expect(getByTestId('sk-input').props.importantForAutofill).toBe('no');
    expect(getByTestId('sk-input').props.autoCapitalize).toBe('none');
  });

  it('kind="password" keeps the platform secure field and never shows bullets', async () => {
    const { getByTestId } = await renderKit(
      <SecretField
        kind="password"
        label="Password"
        stored={false}
        value="hunter2"
        onChangeText={jest.fn()}
        testID="pw"
      />,
    );
    const input = () => getByTestId('pw-input');
    expect(input().props.secureTextEntry).toBe(true);
    expect(input().props.value).toBe('hunter2');
    expect(input().props.contextMenuHidden).toBe(true);
    expect(input().props.accessibilityLabel).toBe('Password');
    await fireEvent(input(), 'focus');
    expect(input().props.secureTextEntry).toBe(true);
    await fireEvent.press(getByTestId('pw-reveal'));
    expect(input().props.secureTextEntry).toBe(false);
  });
});

describe('TestButton', () => {
  it('idle presses, busy blocks, ok and fail show their messages', async () => {
    const onPress = jest.fn();
    const mk = (status: 'idle' | 'busy' | 'ok' | 'fail') => (
      <TestButton
        label="Test connection"
        status={status}
        onPress={onPress}
        okMessage="Connected"
        failMessage="Could not connect"
        testID="tb"
      />
    );
    const { getByTestId, getByText, queryByTestId, rerender } = await renderKit(mk('idle'));
    await fireEvent.press(getByTestId('tb'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await rerender(wrapKit(mk('busy')));
    expect(getByText('Testing...')).toBeTruthy();
    await fireEvent.press(getByTestId('tb'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await rerender(wrapKit(mk('ok')));
    expect(getByText('Connected')).toBeTruthy();
    expect(queryByTestId('tb-fail')).toBeNull();
    await rerender(wrapKit(mk('fail')));
    expect(getByText('Could not connect')).toBeTruthy();
  });
});

describe('TypeChips', () => {
  it('toggles types and fills the chip with the solid type colour', async () => {
    const onChange = jest.fn();
    const { getByTestId } = await renderKit(
      <TypeChips
        label="Content types"
        value={new Set<ContentType>(['manga'])}
        onChange={onChange}
        testID="tc"
      />,
    );
    expect(styleOf(getByTestId('tc-manga')).backgroundColor).toBe(T.manga);
    expect(styleOf(getByTestId('tc-comic')).backgroundColor).toBe(T.elevated);
    await fireEvent.press(getByTestId('tc-comic'));
    expect([...onChange.mock.calls[0][0]].sort()).toEqual(['comic', 'manga']);
    await fireEvent.press(getByTestId('tc-manga'));
    expect([...onChange.mock.calls[1][0]]).toEqual([]);
  });

  it('uses pills on iOS and 8dp chips on Android', async () => {
    const value = new Set<ContentType>();
    const ios = await renderKit(
      <TypeChips label="Types" value={value} onChange={() => undefined} testID="tc" />,
      'ios',
    );
    expect(styleOf(ios.getByTestId('tc-novel')).borderRadius).toBe(999);
    const android = await renderKit(
      <TypeChips label="Types" value={value} onChange={() => undefined} testID="ta" />,
      'android',
    );
    expect(styleOf(android.getByTestId('ta-novel')).borderRadius).toBe(8);
  });

  it('can be limited to some types and names them in the plural', async () => {
    const { getByText, queryByTestId } = await renderKit(
      <TypeChips
        label="Types"
        types={['novel', 'audio']}
        value={new Set()}
        onChange={() => undefined}
        testID="tc"
      />,
    );
    expect(getByText('Light novels')).toBeTruthy();
    expect(getByText('Audiobooks')).toBeTruthy();
    expect(queryByTestId('tc-manga')).toBeNull();
  });
});

describe('useDirty', () => {
  function Harness() {
    const f = useDirty({ host: 'a', port: 1 });
    return (
      <>
        <Text testID="v">{`${f.v.host}:${f.v.port}`}</Text>
        <Text testID="dirty">{String(f.dirty)}</Text>
        <Text testID="set" onPress={() => f.set({ port: 2 })} />
        <Text testID="commit" onPress={f.commit} />
        <Text testID="discard" onPress={f.discard} />
        <Text testID="rebase" onPress={() => f.rebase({ host: 'z', port: 9 })} />
      </>
    );
  }

  it('tracks, discards, commits and rebases', async () => {
    const { getByTestId } = await renderKit(<Harness />);
    expect(getByTestId('dirty').props.children).toBe('false');
    await fireEvent.press(getByTestId('set'));
    expect(getByTestId('v').props.children).toBe('a:2');
    expect(getByTestId('dirty').props.children).toBe('true');
    await fireEvent.press(getByTestId('discard'));
    expect(getByTestId('v').props.children).toBe('a:1');
    await fireEvent.press(getByTestId('set'));
    await fireEvent.press(getByTestId('commit'));
    expect(getByTestId('dirty').props.children).toBe('false');
    await fireEvent.press(getByTestId('rebase'));
    expect(getByTestId('v').props.children).toBe('z:9');
    expect(getByTestId('dirty').props.children).toBe('false');
  });
});

describe('FloatingBar', () => {
  it('pins children to the bottom edge outside the phone shell', async () => {
    const { getByTestId, getByText } = await renderKit(
      <FloatingBar>
        <Text>Unsaved</Text>
      </FloatingBar>,
    );
    const s = styleOf(getByTestId('floating-bar'));
    expect(s.position).toBe('absolute');
    expect(s.left).toBe(12);
    expect(s.right).toBe(12);
    expect(getByText('Unsaved')).toBeTruthy();
  });

  it('sits above a keyboard that was already open when it appeared', async () => {
    // A form's save bar mounts on the first keystroke, after the keyboard's
    // show event has fired: it must read the open keyboard, not wait for one.
    const visible = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    const metrics = jest
      .spyOn(Keyboard, 'metrics')
      .mockReturnValue({ height: 300, screenX: 0, screenY: 500, width: 400 });
    try {
      const { getByTestId } = await renderKit(
        <FloatingBar>
          <Text>Unsaved</Text>
        </FloatingBar>,
      );
      expect(styleOf(getByTestId('floating-bar')).bottom).toBe(308);
      // Lifted by layout, never a transform: the accessibility frame (VoiceOver,
      // XCUITest) follows layout, and iOS 27 can lag behind a transform.
      expect(styleOf(getByTestId('floating-bar')).transform).toBeUndefined();
      // Android edge-to-edge: the reported height leaves out the navigation
      // bar under the keyboard.
      const android = await renderKit(
        <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: 48, left: 0 }}>
          <FloatingBar testID="fb-android">
            <Text>Unsaved</Text>
          </FloatingBar>
        </SafeAreaInsetsContext.Provider>,
        'android',
      );
      expect(styleOf(android.getByTestId('fb-android')).bottom).toBe(356);
    } finally {
      visible.mockRestore();
      metrics.mockRestore();
    }
  });
});

describe('CodeBox', () => {
  beforeEach(() => useToasts.setState({ toasts: [] }));

  it('copies the value and toasts', async () => {
    const spy = jest.spyOn(Clipboard, 'setString').mockImplementation(() => undefined);
    const { getByTestId, getByText } = await renderKit(
      <CodeBox value="bkr_abc123" copyLabel="Copy key" testID="cb" />,
    );
    expect(getByText('bkr_abc123')).toBeTruthy();
    await fireEvent.press(getByTestId('cb-copy'));
    expect(spy).toHaveBeenCalledWith('bkr_abc123');
    expect(useToasts.getState().toasts[0]?.message).toBe('Copied');
    spy.mockRestore();
  });

  it('onCopy replaces the default copy', async () => {
    const onCopy = jest.fn();
    const { getByLabelText } = await renderKit(
      <CodeBox value="x" copyLabel="Copy address" onCopy={onCopy} />,
    );
    await act(async () => {
      await fireEvent.press(getByLabelText('Copy address'));
    });
    expect(onCopy).toHaveBeenCalled();
  });
});

describe('RowAction and Lead', () => {
  it('RowAction presses, shows busy and honours disabled', async () => {
    const onPress = jest.fn();
    const { getByTestId, getByText, rerender } = await renderKit(
      <RowAction label="Revoke" onPress={onPress} testID="ra" />,
    );
    expect(getByText('Revoke')).toBeTruthy();
    await fireEvent.press(getByTestId('ra'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await rerender(wrapKit(<RowAction label="Revoke" onPress={onPress} loading testID="ra" />));
    await fireEvent.press(getByTestId('ra'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('Lead renders its text', async () => {
    const { getByText } = await renderKit(<Lead>Personal keys for scripts.</Lead>);
    expect(getByText('Personal keys for scripts.')).toBeTruthy();
  });
});
