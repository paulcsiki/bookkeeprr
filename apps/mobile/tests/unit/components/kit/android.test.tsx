import { act, fireEvent, render } from '@testing-library/react-native';
import { Plus } from 'lucide-react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import {
  Chip,
  Fab,
  KitPlatformProvider,
  SearchField,
  Segmented,
  SelectionBar,
  ToastHost,
  Toggle,
  toast,
} from '@/components/kit';
import { useToasts } from '@/state/toastStore';
import { renderKit, styleOf, T } from './helpers';

// Material 3 variants the design rulings require on Android.

it('Toggle renders the M3 switch (small muted thumb when off)', async () => {
  const { getByTestId } = await renderKit(
    <Toggle on={false} onChange={() => undefined} testID="sw" />,
    'android',
  );
  expect(styleOf(getByTestId('sw-thumb'))).toMatchObject({
    width: 16,
    backgroundColor: T.textMuted,
  });
});

it('Segmented renders M3 segmented buttons (tonal selection, not solid primary)', async () => {
  const { getByTestId } = await renderKit(
    <Segmented
      label="View"
      value="month"
      onChange={() => undefined}
      options={[
        { value: 'month', label: 'Month' },
        { value: 'agenda', label: 'Agenda' },
      ]}
      testID="seg"
    />,
    'android',
  );
  expect(styleOf(getByTestId('seg')).borderRadius).toBe(999);
  expect(styleOf(getByTestId('seg-month')).backgroundColor).not.toBe(T.primary);
});

it('Chip uses 8dp corners on Android', async () => {
  const { getByTestId } = await renderKit(
    <Chip active testID="c">
      Unread
    </Chip>,
    'android',
  );
  expect(styleOf(getByTestId('c'))).toMatchObject({ borderRadius: 8, height: 32 });
});

it('Fab fires and can collapse its label', async () => {
  const onPress = jest.fn();
  const { getByTestId, queryByText } = await renderKit(
    <Fab icon={Plus} label="Add series" onPress={onPress} collapsed />,
    'android',
  );
  expect(queryByText('Add series')).toBeNull();
  await fireEvent.press(getByTestId('fab'));
  expect(onPress).toHaveBeenCalled();
});

it('SelectionBar shows the count and clears', async () => {
  const onClose = jest.fn();
  const { getByText, getByTestId } = await renderKit(
    <SelectionBar count={3} onClose={onClose} />,
    'android',
  );
  expect(getByText('3 selected')).toBeTruthy();
  await fireEvent.press(getByTestId('selection-bar-close'));
  expect(onClose).toHaveBeenCalled();
});

it('SearchField: Android has a back arrow, clear empties the query', async () => {
  const onChangeText = jest.fn();
  const onBack = jest.fn();
  const { getByTestId } = await renderKit(
    <SearchField
      value="vin"
      onChangeText={onChangeText}
      onBack={onBack}
      placeholder="Search your library"
    />,
    'android',
  );
  await fireEvent.press(getByTestId('search-back'));
  expect(onBack).toHaveBeenCalled();
  await fireEvent.press(getByTestId('search-clear'));
  expect(onChangeText).toHaveBeenCalledWith('');
});

it('SearchField: iOS has no back arrow', async () => {
  const { queryByTestId } = await renderKit(
    <SearchField value="" onChangeText={() => undefined} placeholder="Search" scope="discover" />,
  );
  expect(queryByTestId('search-back')).toBeNull();
});

it('ToastHost renders an M3 snackbar on Android', async () => {
  useToasts.setState({ toasts: [] });
  const { getByText } = await render(
    <ThemeProvider>
      <KitPlatformProvider platform="android">
        <ToastHost />
      </KitPlatformProvider>
    </ThemeProvider>,
  );
  await act(async () => {
    toast({ message: 'Series removed' });
  });
  expect(styleOf(getByText('Series removed')).color).toBe(T.bg);
});
