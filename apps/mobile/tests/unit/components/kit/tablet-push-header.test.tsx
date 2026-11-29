import { Text } from 'react-native';
import { fireEvent } from '@testing-library/react-native';
import { TabletPushHeader } from '@/components/kit/tablet/TabletPushHeader';
import { ShellInsetsProvider } from '@/components/kit';
import { renderKit, styleOf } from './helpers';

describe('TabletPushHeader', () => {
  it('iPad: glass back, 30px display title, eyebrow and actions', async () => {
    const onBack = jest.fn();
    const { getByTestId, getByText } = await renderKit(
      <TabletPushHeader
        title="Downloads"
        eyebrow="Offline"
        backLabel="Settings"
        onBack={onBack}
        actions={<Text>act</Text>}
      />,
    );
    expect(styleOf(getByTestId('tablet-push-header-title')).fontSize).toBe(30);
    expect(getByText('Offline')).toBeTruthy();
    expect(getByText('act')).toBeTruthy();
    expect(getByTestId('back-button-glass')).toBeTruthy();
    await fireEvent.press(getByTestId('back-button'));
    expect(onBack).toHaveBeenCalled();
  });

  it('Android: 22px title and keeps the shell trailing room free', async () => {
    const { getByTestId, queryByTestId } = await renderKit(
      <ShellInsetsProvider value={{ top: 0, trailing: 112 }}>
        <TabletPushHeader title="Profile" backLabel="Home" onBack={() => undefined} />
      </ShellInsetsProvider>,
      'android',
    );
    expect(styleOf(getByTestId('tablet-push-header-title')).fontSize).toBe(22);
    expect(styleOf(getByTestId('tablet-push-header')).paddingRight).toBe(132);
    expect(queryByTestId('tablet-push-header-eyebrow')).toBeNull();
    expect(queryByTestId('back-button-glass')).toBeNull();
  });
});
