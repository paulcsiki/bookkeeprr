import { Keyboard, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { act, render, screen, within } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, Sheet } from '@/components/kit';
import { focusScrollTarget, sheetMaxHeight } from '@/components/kit/Sheet';
import { quickReturnHidden } from '@/components/kit/useQuickReturn';
import {
  SideInsetsRoot,
  nativeModalSidePadding,
  normalizeFoldableInsets,
} from '@/components/SideInsets';
import { iosTabBarOverlay } from '@/components/kit/TabBarInset';
import { phoneColumns, phoneColumnsFor } from '@/features/library/libraryModel';
import { phoneShelfColumns } from '@/features/discover/model';
import { indexTrackFits, indexTrackHeight } from '@/features/library/LetterIndex';
import { isPhoneLandscape } from '@/responsive/usePhoneLandscape';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
const mockDims = useWindowDimensions as unknown as jest.Mock;

describe('isPhoneLandscape', () => {
  it('is a phone-class window wider than tall', () => {
    expect(isPhoneLandscape(800, 360)).toBe(true);
    expect(isPhoneLandscape(360, 800)).toBe(false);
    // tablets never report it
    expect(isPhoneLandscape(1280, 800)).toBe(false);
  });
});

describe('phone grid columns (MP5-1)', () => {
  it('keeps 4 / 3 / 2 in portrait', () => {
    for (const w of [360, 393, 430]) {
      for (const size of ['s', 'm', 'l'] as const) {
        expect(phoneColumnsFor(size, w, 800, w - 40)).toBe(phoneColumns(size));
      }
    }
  });
  it('follows the width in landscape and never drops below portrait', () => {
    expect(phoneColumnsFor('m', 800, 360, 760)).toBe(6);
    expect(phoneColumnsFor('s', 800, 360, 760)).toBe(8);
    expect(phoneColumnsFor('l', 800, 360, 760)).toBe(4);
    expect(phoneColumnsFor('l', 500, 300, 100)).toBe(2);
  });
  it('Discover see-all: 3 in portrait, more in landscape', () => {
    expect(phoneShelfColumns(360, 800, 320)).toBe(3);
    expect(phoneShelfColumns(800, 360, 760)).toBe(6);
    expect(phoneShelfColumns(500, 300, 200)).toBe(3);
  });
});

describe('quick-return decision (MP5-2)', () => {
  it('hides on scroll down, returns on scroll up and at the top', () => {
    expect(quickReturnHidden(false, 10, 200)).toBe(true);
    expect(quickReturnHidden(true, -10, 190)).toBe(false);
    expect(quickReturnHidden(true, 2, 192)).toBe(true); // jitter keeps state
    expect(quickReturnHidden(true, 20, 4)).toBe(false); // top of the page
  });
});

describe('slim tab bar and A-Z track', () => {
  it('iOS overlay is smaller in landscape only', () => {
    expect(iosTabBarOverlay(34)).toBe(96);
    expect(iosTabBarOverlay(21, true)).toBe(73);
  });
  it('hides a track that cannot hold the letters', () => {
    expect(indexTrackHeight(360, 100, 16)).toBe(244);
    expect(indexTrackFits(86, false)).toBe(false);
    expect(indexTrackFits(500, false)).toBe(true);
    expect(indexTrackFits(0, true)).toBe(false);
    expect(indexTrackFits(130, true)).toBe(true);
  });
});

describe('native modal side padding (MP5-7)', () => {
  it('pads on iOS only', () => {
    expect(nativeModalSidePadding('ios', { left: 59, right: 0 })).toEqual({
      paddingLeft: 59,
      paddingRight: 0,
    });
    expect(nativeModalSidePadding('android', { left: 59, right: 0 })).toEqual({});
  });
});

describe('Sheet body in landscape (MP5-3, MD5-4)', () => {
  const sheet = () => (
    <ThemeProvider>
      <KitPlatformProvider platform="android">
        <Sheet open avoidKeyboard onClose={() => undefined} label="Delete" testID="s">
          <Text>Delete my account</Text>
        </Sheet>
      </KitPlatformProvider>
    </ThemeProvider>
  );
  it('wraps the body in a ScrollView on a rotated phone', async () => {
    mockDims.mockReturnValue({ width: 800, height: 360, scale: 1, fontScale: 1 });
    await render(sheet());
    expect(screen.getByTestId('s-body')).toBeTruthy();
    expect(screen.getByText('Delete my account')).toBeTruthy();
  });
  it('leaves portrait sheets unwrapped', async () => {
    mockDims.mockReturnValue({ width: 360, height: 800, scale: 1, fontScale: 1 });
    await render(sheet());
    expect(screen.queryByTestId('s-body')).toBeNull();
  });
  it('caps the height above the keyboard', () => {
    expect(sheetMaxHeight(360, 0.8, 0)).toBeCloseTo(288);
    expect(sheetMaxHeight(360, 0.8, 190)).toBe(162);
    expect(sheetMaxHeight(800, 0.8, 300)).toBe(492);
  });
});

describe('Sheet header and self-scrolling bodies', () => {
  const make = (selfScrolling: boolean) => (
    <ThemeProvider>
      <KitPlatformProvider platform="android">
        <Sheet
          open
          onClose={() => undefined}
          label="Filter"
          testID="s"
          selfScrolling={selfScrolling}
          header={<Text>pinned header</Text>}
        >
          <Text>body</Text>
        </Sheet>
      </KitPlatformProvider>
    </ThemeProvider>
  );
  it('keeps the header outside the landscape scroller', async () => {
    mockDims.mockReturnValue({ width: 800, height: 360, scale: 1, fontScale: 1 });
    await render(make(false));
    const body = screen.getByTestId('s-body');
    expect(within(body).queryByText('pinned header')).toBeNull();
    expect(within(body).getByText('body')).toBeTruthy();
  });
  it('adds no scroller around a sheet that scrolls itself', async () => {
    mockDims.mockReturnValue({ width: 800, height: 360, scale: 1, fontScale: 1 });
    await render(make(true));
    expect(screen.queryByTestId('s-body')).toBeNull();
    expect(screen.getByText('pinned header')).toBeTruthy();
  });
});

describe('Sheet header with the keyboard up', () => {
  it('moves into the scroller while the keyboard is up in landscape', async () => {
    mockDims.mockReturnValue({ width: 800, height: 360, scale: 1, fontScale: 1 });
    const handlers: Record<string, (e: unknown) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      n: string,
      cb: (e: unknown) => void,
    ) => {
      handlers[n] = cb;
      return { remove: () => undefined };
    }) as never);
    await render(
      <ThemeProvider>
        <KitPlatformProvider platform="android">
          <Sheet
            open
            avoidKeyboard
            onClose={() => undefined}
            label="x"
            testID="s"
            header={<Text>pinned header</Text>}
          >
            <Text>field</Text>
          </Sheet>
        </KitPlatformProvider>
      </ThemeProvider>,
    );
    expect(within(screen.getByTestId('s-body')).queryByText('pinned header')).toBeNull();
    await act(async () => {
      (handlers.keyboardDidShow ?? handlers.keyboardWillShow)?.({
        endCoordinates: { height: 190 },
      });
    });
    expect(within(screen.getByTestId('s-body')).getByText('pinned header')).toBeTruthy();
  });
});

describe('Sheet that scrolls itself, keyboard up in landscape (MP6-5)', () => {
  it('drops its handle and header so the field and the pinned button fit', async () => {
    mockDims.mockReturnValue({ width: 800, height: 360, scale: 1, fontScale: 1 });
    const handlers: Record<string, (e: unknown) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      n: string,
      cb: (e: unknown) => void,
    ) => {
      handlers[n] = cb;
      return { remove: () => undefined };
    }) as never);
    await render(
      <ThemeProvider>
        <KitPlatformProvider platform="android">
          <Sheet
            open
            avoidKeyboard
            selfScrolling
            onClose={() => undefined}
            label="x"
            testID="s"
            header={<Text>pinned header</Text>}
          >
            <Text>list and footer</Text>
          </Sheet>
        </KitPlatformProvider>
      </ThemeProvider>,
    );
    expect(screen.getByText('pinned header')).toBeTruthy();
    expect(screen.getByTestId('s-handle')).toBeTruthy();
    await act(async () => {
      (handlers.keyboardDidShow ?? handlers.keyboardWillShow)?.({
        endCoordinates: { height: 190 },
      });
    });
    expect(screen.queryByText('pinned header')).toBeNull();
    expect(screen.queryByTestId('s-handle')).toBeNull();
    expect(screen.getByText('list and footer')).toBeTruthy();
  });
});

describe('focusScrollTarget', () => {
  it('shows the button below the field when the field stays in view', () => {
    // viewport 170, content 260 (max scroll 90), field at 100..180
    expect(focusScrollTarget(100, 80, 170, 260)).toBe(90);
  });
  it('keeps the field in view when scrolling to the end would hide it', () => {
    expect(focusScrollTarget(60, 80, 100, 400)).toBe(44);
  });
});

describe('iOS tall Sheet clears foldable / notch side insets', () => {
  it('margins the sheet wrapper instead of bleeding panel surface into the sensor strip', async () => {
    mockDims.mockReturnValue({ width: 466, height: 678, scale: 3, fontScale: 1 });
    await render(
      <ThemeProvider>
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 20, left: 0, right: 84 }}>
          <SideInsetsRoot>
            <KitPlatformProvider platform="ios">
              <Sheet open tall onClose={() => undefined} label="Display settings" testID="s">
                <Text>Theme</Text>
              </Sheet>
            </KitPlatformProvider>
          </SideInsetsRoot>
        </SafeAreaInsetsContext.Provider>
      </ThemeProvider>,
    );
    const wrapperStyle = StyleSheet.flatten(screen.getByTestId('s').props.style);
    const panelStyle = StyleSheet.flatten(screen.getByTestId('s-panel').props.style);
    expect(wrapperStyle.marginRight).toBe(84);
    expect(panelStyle.paddingRight).toBeUndefined();
  });

  it('moves mis-rotated foldable inner landscape top sensor-strip inset to right', () => {
    expect(
      normalizeFoldableInsets('ios', 951, 669, { top: 84, bottom: 20, left: 0, right: 0 }),
    ).toEqual({ top: 0, bottom: 20, left: 0, right: 84 });
    // iPad landscape (top=24) and portrait iPhone (width<height) are untouched.
    expect(
      normalizeFoldableInsets('ios', 1376, 1032, { top: 24, bottom: 20, left: 0, right: 0 }),
    ).toEqual({ top: 24, bottom: 20, left: 0, right: 0 });
    expect(
      normalizeFoldableInsets('ios', 466, 678, { top: 0, bottom: 20, left: 0, right: 84 }),
    ).toEqual({ top: 0, bottom: 20, left: 0, right: 84 });
  });
});
