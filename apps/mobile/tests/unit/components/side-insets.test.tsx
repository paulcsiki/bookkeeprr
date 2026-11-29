import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, Sheet } from '@/components/kit';
import { BottomSheet } from '@/components/BottomSheet';
import { SideInsetsRoot, useWindowSideInsets } from '@/components/SideInsets';

const INSETS = { top: 24, bottom: 0, left: 0, right: 48 };

function withInsets(node: React.ReactNode, insets = INSETS) {
  return (
    <ThemeProvider>
      <SafeAreaInsetsContext.Provider value={insets}>{node}</SafeAreaInsetsContext.Provider>
    </ThemeProvider>
  );
}

const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

describe('SideInsetsRoot', () => {
  it('pads by the left/right insets and zeroes them for descendants', async () => {
    let seen: ReturnType<typeof useSafeAreaInsets> | null = null;
    let win: ReturnType<typeof useWindowSideInsets> | null = null;
    function Probe() {
      seen = useSafeAreaInsets();
      win = useWindowSideInsets();
      return <Text>probe</Text>;
    }
    await render(
      withInsets(
        <SideInsetsRoot>
          <Probe />
        </SideInsetsRoot>,
        { top: 24, bottom: 10, left: 30, right: 48 },
      ),
    );
    const style = flat('side-insets-root');
    expect(style.paddingLeft).toBe(30);
    expect(style.paddingRight).toBe(48);
    expect(seen).toEqual({ top: 24, bottom: 10, left: 0, right: 0 });
    // Modals read the real window insets through the hook.
    expect(win).toEqual({ left: 30, right: 48 });
  });

  it('adds no padding in portrait', async () => {
    await render(
      withInsets(
        <SideInsetsRoot>
          <View />
        </SideInsetsRoot>,
        { top: 24, bottom: 0, left: 0, right: 0 },
      ),
    );
    const style = flat('side-insets-root');
    expect(style.paddingLeft).toBe(0);
    expect(style.paddingRight).toBe(0);
  });
});

describe('Sheet in landscape', () => {
  it('pads a docked Android sheet by the right inset', async () => {
    await render(
      withInsets(
        <KitPlatformProvider platform="android">
          <Sheet open onClose={() => undefined} label="Sort" testID="s">
            <Text>body</Text>
          </Sheet>
        </KitPlatformProvider>,
      ),
    );
    const panel = flat('s-panel');
    expect(panel.paddingRight).toBe(48);
    expect(panel.paddingLeft).toBe(0);
  });

  it('keeps sheets read through a SideInsetsRoot on the real insets', async () => {
    await render(
      withInsets(
        <SideInsetsRoot>
          <KitPlatformProvider platform="android">
            <Sheet open onClose={() => undefined} label="Sort" testID="s">
              <Text>body</Text>
            </Sheet>
          </KitPlatformProvider>
        </SideInsetsRoot>,
      ),
    );
    expect(flat('s-panel').paddingRight).toBe(48);
  });
});

describe('BottomSheet in landscape', () => {
  it('pads the panel by the side insets', async () => {
    await render(
      withInsets(
        <BottomSheet testID="b" onDismiss={() => undefined}>
          <Text>hi</Text>
        </BottomSheet>,
        { top: 0, bottom: 0, left: 40, right: 0 },
      ),
    );
    const root = screen.getByTestId('b');
    const panel = root.children[1] as unknown as { props: { style: unknown } };
    const style = StyleSheet.flatten(panel.props.style as ViewStyle);
    expect(style.paddingLeft).toBe(40);
  });
});
