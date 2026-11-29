import { Animated, Text } from 'react-native';
import { act } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, Sheet } from '@/components/kit';
import { renderKit } from './helpers';

let mockHeight = 874;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 402, height: mockHeight }),
}));

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 400));
  });

// Rotating or unfolding the device changes the window height. An open sheet
// must not slide in again (and must not refire onOpened, which focuses inputs).
describe('Sheet on a window height change', () => {
  beforeEach(() => {
    mockHeight = 874;
  });

  it('stays put while open and does not refire onOpened', async () => {
    const onOpened = jest.fn();
    const sheet = () => (
      <Sheet open onClose={() => undefined} onOpened={onOpened} label="Name">
        <Text>body</Text>
      </Sheet>
    );
    const view = await renderKit(sheet());
    await settle();
    expect(onOpened).toHaveBeenCalledTimes(1);
    // The slide runs on the native driver, so the rendered translateY doesn't
    // follow it under Jest; watch which animations start instead.
    const timing = jest.spyOn(Animated, 'timing');

    mockHeight = 402; // rotate to landscape
    await view.rerender(
      <ThemeProvider>
        <KitPlatformProvider platform="ios">{sheet()}</KitPlatformProvider>
      </ThemeProvider>,
    );
    await settle();
    expect(onOpened).toHaveBeenCalledTimes(1);
    expect(view.getByText('body')).toBeTruthy();
    // No slide (in or out) was started on the resize: the panel stays at 0.
    expect(timing).not.toHaveBeenCalled();
    timing.mockRestore();
    // The panel's cap follows the new height.
    expect(view.getByTestId('sheet').props.style.maxHeight).toBeCloseTo(402 * 0.8);
  });

  it('opens from the new height after a change while closed', async () => {
    const onOpened = jest.fn();
    const wrap = (open: boolean) => (
      <ThemeProvider>
        <KitPlatformProvider platform="ios">
          <Sheet open={open} onClose={() => undefined} onOpened={onOpened} label="Name">
            <Text>body</Text>
          </Sheet>
        </KitPlatformProvider>
      </ThemeProvider>
    );
    const view = await renderKit(
      <Sheet open={false} onClose={() => undefined} onOpened={onOpened} label="Name">
        <Text>body</Text>
      </Sheet>,
    );
    mockHeight = 402;
    await view.rerender(wrap(false));
    expect(onOpened).not.toHaveBeenCalled();
    // The open slide starts from just below the NEW window height.
    const realTiming = Animated.timing.bind(Animated);
    const timing = jest.spyOn(Animated, 'timing');
    let startY: number | undefined;
    timing.mockImplementation((value, config) => {
      if (startY === undefined && config.toValue === 0) {
        startY = (value as Animated.Value & { __getValue: () => number }).__getValue();
      }
      return realTiming(value, config);
    });
    await view.rerender(wrap(true));
    await settle();
    expect(onOpened).toHaveBeenCalledTimes(1);
    expect(startY).toBe(402);
    timing.mockRestore();
  });
});
