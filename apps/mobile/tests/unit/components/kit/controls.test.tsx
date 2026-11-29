import { fireEvent } from '@testing-library/react-native';
import {
  Button,
  SaveBar,
  Segmented,
  Stepper,
  SwitchRow,
  TextField,
  Toggle,
} from '@/components/kit';
import { renderKit, styleOf, T } from './helpers';

describe('Segmented', () => {
  const opts = [
    { value: 'grid', label: 'Grid' },
    { value: 'list', label: 'List' },
  ] as const;

  it('marks the selected segment and reports changes', async () => {
    const onChange = jest.fn();
    const { getByTestId } = await renderKit(
      <Segmented label="Layout" value="grid" onChange={onChange} options={opts} testID="seg" />,
    );
    expect(getByTestId('seg-grid').props.accessibilityState).toMatchObject({ checked: true });
    expect(styleOf(getByTestId('seg-grid')).backgroundColor).toBe(T.primary);
    await fireEvent.press(getByTestId('seg-list'));
    expect(onChange).toHaveBeenCalledWith('list');
  });
});

describe('Toggle', () => {
  it('is a labelled switch that flips', async () => {
    const onChange = jest.fn();
    const { getByTestId } = await renderKit(
      <Toggle on={false} onChange={onChange} testID="sw" accessibilityLabel="Wi-Fi only" />,
    );
    const sw = getByTestId('sw');
    expect(sw.props.accessibilityLabel).toBe('Wi-Fi only');
    expect(sw.props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('disabled ignores presses', async () => {
    const onChange = jest.fn();
    const { getByTestId } = await renderKit(<Toggle on onChange={onChange} disabled testID="sw" />);
    await fireEvent.press(getByTestId('sw'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('SwitchRow passes the label to its switch', async () => {
    const { getByTestId, getByText } = await renderKit(
      <SwitchRow
        label="Adult content"
        hint="Hidden by default"
        on
        onChange={() => undefined}
        testID="row"
      />,
    );
    expect(getByText('Hidden by default')).toBeTruthy();
    expect(getByTestId('row').props.accessibilityLabel).toBe('Adult content');
  });
});

describe('Stepper', () => {
  it('steps within bounds', async () => {
    const onChange = jest.fn();
    const { getByTestId, getByText } = await renderKit(
      <Stepper value={0} min={0} max={10} step={5} onChange={onChange} unit="min" label="goal" />,
    );
    expect(getByText('min')).toBeTruthy();
    await fireEvent.press(getByTestId('stepper-dec'));
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(getByTestId('stepper-inc'));
    expect(onChange).toHaveBeenCalledWith(5);
  });
});

describe('SaveBar', () => {
  it('is hidden when clean', async () => {
    const { queryByTestId } = await renderKit(
      <SaveBar dirty={false} onDiscard={() => undefined} onSave={() => undefined} />,
    );
    expect(queryByTestId('save-bar')).toBeNull();
  });

  it('saves and discards; an error blocks saving', async () => {
    const onSave = jest.fn();
    const onDiscard = jest.fn();
    const { getByTestId, getByText } = await renderKit(
      <SaveBar dirty onDiscard={onDiscard} onSave={onSave} />,
    );
    expect(getByText('Unsaved changes')).toBeTruthy();
    await fireEvent.press(getByTestId('save-bar-save'));
    await fireEvent.press(getByTestId('save-bar-discard'));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);

    const blocked = jest.fn();
    const r = await renderKit(
      <SaveBar dirty error="Template needs {TITLE}" onDiscard={() => undefined} onSave={blocked} />,
    );
    await fireEvent.press(r.getByTestId('save-bar-save'));
    expect(blocked).not.toHaveBeenCalled();
  });
});

describe('Button', () => {
  it('danger is a solid err fill; loading blocks presses', async () => {
    const onPress = jest.fn();
    const { getByTestId } = await renderKit(
      <>
        <Button label="Delete" variant="danger" testID="del" />
        <Button label="Save" loading onPress={onPress} testID="save" />
      </>,
    );
    expect(styleOf(getByTestId('del')).backgroundColor).toBe(T.err);
    await fireEvent.press(getByTestId('save'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('lg size is the 52px CTA', async () => {
    const { getByTestId } = await renderKit(<Button label="Continue" size="lg" testID="b" />);
    expect(styleOf(getByTestId('b')).minHeight).toBe(52);
  });
});

describe('TextField', () => {
  it('secure fields toggle visibility', async () => {
    const { getByTestId } = await renderKit(
      <TextField
        label="Password"
        value="x"
        onChangeText={() => undefined}
        secureTextEntry
        testID="pw"
      />,
    );
    expect(getByTestId('pw').props.secureTextEntry).toBe(true);
    await fireEvent.press(getByTestId('pw-reveal'));
    expect(getByTestId('pw').props.secureTextEntry).toBe(false);
  });

  it('shows the error under the field', async () => {
    const { getByTestId } = await renderKit(
      <TextField
        label="Email"
        value=""
        onChangeText={() => undefined}
        error="Required"
        testID="em"
      />,
    );
    expect(getByTestId('em-error')).toBeTruthy();
  });
});
