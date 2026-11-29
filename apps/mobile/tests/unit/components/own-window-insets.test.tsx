import { Platform, StyleSheet, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { OwnWindowInsets, SideInsetsRoot, useWindowSideInsets } from '@/components/SideInsets';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import SearchScreen from '@/features/search/SearchScreen';
import TrustCert from '@/screens/onboarding/TrustCert';
import { TabletPopover } from '@/components/kit/tablet/TabletPopover';
import { TabletDialog } from '@/components/kit/tablet/TabletDialog';
import { ContextMenu } from '@/components/kit/tablet/ContextMenu';
import { Pencil } from 'lucide-react-native';

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useRoute: () => ({ key: 'search', name: 'Search', params: { scope: 'library' } }),
  };
});
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));
jest.mock('@/api/hooks/useLibrarySearch', () => ({
  useLibrarySearch: () => ({ data: [], isLoading: false }),
}));
jest.mock('@/api/hooks/useContinueReading', () => ({
  useContinueReading: () => ({ data: [], isLoading: false }),
}));
jest.mock('@/api/hooks/useDiscoverSearch', () => ({
  useDiscoverSearch: () => ({ data: undefined, isLoading: false, isFetching: false }),
}));
jest.mock('@/api/hooks/useAddSeries', () => ({
  useAddSeries: () => ({ mutate: jest.fn(), isPending: false }),
}));

// The root insets never change (a native modal covers the root view, which UIKit does
// not lay out again while hidden); the modal's own provider measures the live ones.
const ROOT = { top: 0, bottom: 0, left: 0, right: 0 };
const LIVE = { top: 0, bottom: 0, left: 0, right: 84 };
const setLive = (v: typeof LIVE | undefined) => {
  (globalThis as { __measuredInsets?: unknown }).__measuredInsets = v;
};
const shell = (node: React.ReactNode, platform: KitPlatform) => (
  <ThemeProvider>
    <SafeAreaInsetsContext.Provider value={ROOT}>
      <KitPlatformProvider platform={platform}>
        <SideInsetsRoot>{node}</SideInsetsRoot>
      </KitPlatformProvider>
    </SafeAreaInsetsContext.Provider>
  </ThemeProvider>
);

afterEach(() => {
  setLive(undefined);
  jest.restoreAllMocks();
});

function Probe() {
  const s = useWindowSideInsets();
  return <Text testID="probe">{`${s.left}/${s.right}`}</Text>;
}

describe('OwnWindowInsets', () => {
  it('iOS: the nested provider wins over the stale root', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    setLive(LIVE);
    await render(
      shell(
        <OwnWindowInsets>
          <Probe />
        </OwnWindowInsets>,
        'ios',
      ),
    );
    expect(screen.getByTestId('probe').props.children).toBe('0/84');
  });

  it('Android: passes through to the root', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    setLive(LIVE);
    await render(
      shell(
        <OwnWindowInsets>
          <Probe />
        </OwnWindowInsets>,
        'android',
      ),
    );
    expect(screen.getByTestId('probe').props.children).toBe('0/0');
  });
});

describe('the native modals measure their own insets', () => {
  it('Search pads by the live right inset on iOS, not by the stale root', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    setLive(LIVE);
    await render(shell(<SearchScreen />, 'ios'));
    // The modal's content wrapper carries the right padding from its own measure.
    const padded = JSON.stringify(screen.toJSON()).includes('"paddingRight":84');
    expect(padded).toBe(true);
  });

  it('the certificate prompt pads its content by the live right inset on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    setLive(LIVE);
    await render(shell(<TrustCert />, 'ios'));
    const style = StyleSheet.flatten(screen.getByTestId('screen-trust-cert').props.style);
    expect(Number(style.paddingRight)).toBeGreaterThanOrEqual(84);
  });
});

describe('tablet overlays keep clear of the side inset (the Duo strip)', () => {
  const STRIP = { top: 0, bottom: 0, left: 0, right: 84 };
  const withStrip = (node: React.ReactNode) => (
    <ThemeProvider>
      <SafeAreaInsetsContext.Provider value={STRIP}>
        <KitPlatformProvider platform="ios">
          <SideInsetsRoot>{node}</SideInsetsRoot>
        </KitPlatformProvider>
      </SafeAreaInsetsContext.Provider>
    </ThemeProvider>
  );

  it('the popover hangs 20 pt inside the strip, not under it', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await render(
      withStrip(
        <TabletPopover open onClose={() => {}} label="Display settings">
          <Text>x</Text>
        </TabletPopover>,
      ),
    );
    const style = StyleSheet.flatten(screen.getByTestId('tablet-popover-panel').props.style);
    expect(style.right).toBe(104);
  });

  it('the dialog is padded by the strip', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await render(
      withStrip(
        <TabletDialog open onClose={() => {}} title="T" confirm="OK" onConfirm={() => {}} />,
      ),
    );
    expect(JSON.stringify(screen.toJSON())).toContain('"paddingRight":108');
  });

  const withLeft = (node: React.ReactNode) => (
    <ThemeProvider>
      <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 84, right: 0 }}>
        <KitPlatformProvider platform="ios">
          <SideInsetsRoot>{node}</SideInsetsRoot>
        </KitPlatformProvider>
      </SafeAreaInsetsContext.Provider>
    </ThemeProvider>
  );

  it('the context menu clears a left inset', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await render(
      withLeft(
        <ContextMenu
          at={{ x: 10, y: 100 }}
          onClose={() => {}}
          groups={[[{ label: 'Rename', icon: Pencil, onPress: () => {} }]]}
        />,
      ),
    );
    const style = StyleSheet.flatten(screen.getByTestId('ctx-menu').props.style);
    expect(Number(style.left)).toBeGreaterThanOrEqual(84 + 12);
  });

  it('the anchored popover stays beside its anchor and inside the safe frame with a left inset', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const anchor = { x: 100, y: 300, width: 120, height: 40 };
    await render(
      withLeft(
        <TabletPopover open onClose={() => {}} label="Details" anchor={anchor}>
          <Text>x</Text>
        </TabletPopover>,
      ),
    );
    await fireEvent(screen.getByTestId('tablet-popover-panel'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 100, height: 60 } },
    });
    const style = StyleSheet.flatten(screen.getByTestId('tablet-popover-panel').props.style);
    // Right of the anchor by the 8 pt gap (not pushed a further 84 pt right), and
    // not under the left inset.
    expect(Number(style.left)).toBe(anchor.x + anchor.width + 8);
    expect(Number(style.left)).toBeGreaterThanOrEqual(84 + 12);
  });
});
