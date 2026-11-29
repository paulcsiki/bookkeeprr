import { Keyboard, Text, useWindowDimensions } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { OnbScreen } from '@/screens/onboarding/ui';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
const mockDims = useWindowDimensions as unknown as jest.Mock;

function setup() {
  const handlers: Record<string, () => void> = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, cb: () => void) => {
    handlers[name] = cb;
    return { remove: () => undefined };
  }) as never);
  return handlers;
}

const frame = () => (
  <ThemeProvider>
    <OnbScreen testID="s" title="Sign in" footer={<Text>Sign in button</Text>}>
      <Text>field</Text>
    </OnbScreen>
  </ThemeProvider>
);

it('landscape + keyboard: header goes and the footer scrolls with the form', async () => {
  mockDims.mockReturnValue({ width: 800, height: 360, scale: 1, fontScale: 1 });
  const h = setup();
  await render(frame());
  expect(screen.getByTestId('onb-header')).toBeTruthy();
  await act(async () => {
    (h.keyboardWillShow ?? h.keyboardDidShow)?.();
  });
  expect(screen.queryByTestId('onb-header')).toBeNull();
  expect(screen.getByTestId('onb-footer-inline')).toBeTruthy();
});

it('portrait + keyboard keeps the header and the pinned footer', async () => {
  mockDims.mockReturnValue({ width: 360, height: 800, scale: 1, fontScale: 1 });
  const h = setup();
  await render(frame());
  await act(async () => {
    (h.keyboardWillShow ?? h.keyboardDidShow)?.();
  });
  expect(screen.getByTestId('onb-header')).toBeTruthy();
  expect(screen.queryByTestId('onb-footer-inline')).toBeNull();
});
