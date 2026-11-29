import { Text } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { ThemeProvider, useTokens } from '@/theme/ThemeProvider';
import { SwipeToDelete } from '@/features/activity/SwipeToDelete';

let tokens: ReturnType<typeof useTokens>;
function Capture() {
  tokens = useTokens();
  return null;
}

async function renderSwipe(
  secondary?: { label: string; onPress: () => void; testID: string },
  details?: { label: string; onPress: () => void },
) {
  const onDelete = jest.fn();
  await render(
    <ThemeProvider>
      <Capture />
      <SwipeToDelete
        testID="swipe-delete-1"
        rowTestID="row-1"
        label="Remove"
        onDelete={onDelete}
        accessibilityLabel="Berserk, failed, STALLED"
        {...(secondary ? { secondary } : {})}
        {...(details ? { details } : {})}
      >
        <Text>Row</Text>
      </SwipeToDelete>
    </ThemeProvider>,
  );
  return onDelete;
}

describe('SwipeToDelete', () => {
  it('makes the row one accessible element with the caller label', async () => {
    await renderSwipe();
    const row = screen.getByTestId('row-1');
    expect(row.props.accessible).toBe(true);
    expect(row.props.accessibilityLabel).toBe('Berserk, failed, STALLED');
  });

  it('offers details, secondary and delete, each dispatching to its handler', async () => {
    const onSecondary = jest.fn();
    const onDetails = jest.fn();
    const onDelete = await renderSwipe(
      { label: 'Re-search', onPress: onSecondary, testID: 'swipe-research-1' },
      { label: 'Show full error', onPress: onDetails },
    );
    const row = screen.getByTestId('row-1');
    expect(row.props.accessibilityActions).toEqual([
      { name: 'details', label: 'Show full error' },
      { name: 'secondary', label: 'Re-search' },
      { name: 'delete', label: 'Remove' },
    ]);
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'details' } });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'secondary' } });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(onDetails).toHaveBeenCalledTimes(1);
    expect(onSecondary).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('exposes delete as an accessibility action that calls onDelete', async () => {
    const onDelete = await renderSwipe();
    const row = screen.getByTestId('row-1');
    expect(row.props.accessibilityActions).toEqual([{ name: 'delete', label: 'Remove' }]);
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('exposes the secondary action first when present and routes it to its handler', async () => {
    const onSecondary = jest.fn();
    const onDelete = await renderSwipe({
      label: 'Re-search',
      onPress: onSecondary,
      testID: 'swipe-research-1',
    });
    const row = screen.getByTestId('row-1');
    expect(row.props.accessibilityActions).toEqual([
      { name: 'secondary', label: 'Re-search' },
      { name: 'delete', label: 'Remove' },
    ]);
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'secondary' } });
    expect(onSecondary).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('paints the destructive action label with the errOn token', async () => {
    await renderSwipe();
    const label = screen.getByText('REMOVE');
    expect(StyleSheet.flatten(label.props.style).color).toBe(tokens.errOn);
  });
});
