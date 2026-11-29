import { Platform, Text } from 'react-native';
import { Sheet } from '@/components/kit';
import { renderKit } from './helpers';

// The host View that KeyboardAvoidingView renders does not show whether it is
// enabled, so this stand-in exposes the prop.
jest.mock('react-native/Libraries/Components/Keyboard/KeyboardAvoidingView', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function KeyboardAvoidingView({
    enabled,
    testID,
    children,
  }: {
    enabled?: boolean;
    testID?: string;
    children?: React.ReactNode;
  }) {
    return React.createElement(
      View,
      { testID, accessibilityHint: enabled ? 'avoids-keyboard' : 'ignores-keyboard' },
      children,
    );
  }
  return { __esModule: true, default: KeyboardAvoidingView };
});

// Regression (Android e2e): keyboard avoidance was iOS-only on the assumption
// that Android resizes the window, but an edge-to-edge Modal is not resized, so
// a focused name field left its sheet hidden behind the keyboard.
describe('Sheet keyboard avoidance', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each(['ios', 'android'] as const)('avoids the keyboard on %s', async (platform) => {
    jest.replaceProperty(Platform, 'OS', platform);
    const { getByTestId } = await renderKit(
      <Sheet open avoidKeyboard onClose={() => undefined} label="Name">
        <Text>with input</Text>
      </Sheet>,
      platform,
    );
    expect(getByTestId('sheet-kav', { includeHiddenElements: true }).props.accessibilityHint).toBe(
      'avoids-keyboard',
    );
  });

  it('leaves the keyboard alone without avoidKeyboard', async () => {
    const { getByTestId } = await renderKit(
      <Sheet open onClose={() => undefined} label="Sort">
        <Text>body</Text>
      </Sheet>,
      'android',
    );
    expect(getByTestId('sheet-kav', { includeHiddenElements: true }).props.accessibilityHint).toBe(
      'ignores-keyboard',
    );
  });
});
