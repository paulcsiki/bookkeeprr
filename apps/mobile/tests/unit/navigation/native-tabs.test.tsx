import { render, screen, act } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ThemeProvider, useTokens } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { isIPhone } from '@/responsive/deviceKind';
import {
  SEARCH_TAB_ROUTE,
  nativeTabScreenOptions,
  openGlobalSearchFromTab,
  sfIcon,
  useNativeShellTabs,
  withNativeTabScene,
} from '@/navigation/nativeTabs';
import { usePhoneTabInset } from '@/navigation/AppTabs';
import { useNativeTabInsetStore } from '@/state/nativeTabInsetStore';
import { useShellTabBarStore } from '@/state/shellTabBarStore';

const mockedIPhone = isIPhone as jest.Mock;

function Options({ hidden, accessory }: { hidden: boolean; accessory?: () => null }) {
  const t = useTokens();
  const o = nativeTabScreenOptions({
    t,
    hidden,
    animateVisibility: true,
    accessory: accessory as never,
  });
  return (
    <Text testID="opts">{JSON.stringify({ ...o, bottomAccessory: !!o.bottomAccessory })}</Text>
  );
}

async function opts(hidden: boolean, accessory?: () => null) {
  await render(
    <ThemeProvider>
      <Options hidden={hidden} {...(accessory ? { accessory } : null)} />
    </ThemeProvider>,
  );
  return JSON.parse(String(screen.getByTestId('opts').props.children));
}

describe('nativeTabScreenOptions', () => {
  it('tints with the accent token, never minimises, never uses the sidebar', async () => {
    const o = await opts(false);
    expect(o.tabBarActiveTintColor).toEqual(expect.any(String));
    expect(o.tabBarMinimizeBehavior).toBe('none');
    expect(o.tabBarControllerMode).toBe('tabBar');
    expect(o.overrideScrollViewContentInsetAdjustmentBehavior).toBe(false);
    expect(o.tabBarStyle).toEqual({ display: 'flex' });
    expect(o.bottomAccessory).toBe(false);
  });

  it('hides the bar through tabBarStyle.display and passes the accessory through', async () => {
    const o = await opts(true, () => null);
    expect(o.tabBarStyle).toEqual({ display: 'none' });
    expect(o.bottomAccessory).toBe(true);
  });
});

describe('search-role tab', () => {
  const nav = (focused: string, navigate = jest.fn()) => ({
    navigate,
    api: {
      getState: () => ({
        index: 0,
        routes: [{ name: focused }],
      }),
      getParent: () => ({ navigate }),
    },
  });

  it('opens the global Search scoped by the focused tab', () => {
    for (const [tab, scope] of [
      ['Home', 'library'],
      ['Library', 'library'],
      ['Settings', 'library'],
      ['Discover', 'discover'],
    ] as const) {
      const n = nav(tab);
      openGlobalSearchFromTab(n.api);
      expect(n.navigate).toHaveBeenCalledWith('Search', { scope });
    }
  });

  it('is a distinct route from the iPad Search tab', () => {
    expect(SEARCH_TAB_ROUTE).not.toBe('Search');
  });
});

it('uses an outline SF Symbol idle and a filled one when selected', () => {
  const icon = sfIcon('house');
  expect(icon({ focused: false })).toEqual({ type: 'sfSymbol', name: 'house' });
  expect(icon({ focused: true })).toEqual({ type: 'sfSymbol', name: 'house.fill' });
});

describe('native tab inset', () => {
  function Inset() {
    return <Text testID="inset">{String(usePhoneTabInset().overlay)}</Text>;
  }
  const tree = (platform: 'ios' | 'android') => (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <Inset />
      </KitPlatformProvider>
    </ThemeProvider>
  );

  beforeEach(() => {
    useShellTabBarStore.setState({ hidden: false, count: 0 });
    useNativeTabInsetStore.setState({ bottom: 0 });
    mockedIPhone.mockReturnValue(true);
  });
  afterEach(() => mockedIPhone.mockReturnValue(false));

  it('is what UIKit measured on an iPhone, 0 when a screen hides the bar', async () => {
    await act(async () => useNativeTabInsetStore.setState({ bottom: 118 }));
    await render(tree('ios'));
    expect(screen.getByTestId('inset')).toHaveTextContent('118');
    await act(async () => useShellTabBarStore.setState({ hidden: true }));
    expect(screen.getByTestId('inset')).toHaveTextContent('0');
  });

  it('is not used off iPhone (iPad window keeps the drawn bar, Android none)', async () => {
    mockedIPhone.mockReturnValue(false);
    await act(async () => useNativeTabInsetStore.setState({ bottom: 118 }));
    await render(tree('ios'));
    expect(screen.getByTestId('inset')).not.toHaveTextContent('118');
  });

  it('useNativeShellTabs is iPhone and iOS only', async () => {
    function Probe() {
      return <Text testID="native">{String(useNativeShellTabs())}</Text>;
    }
    const { rerender } = await render(
      <KitPlatformProvider platform="ios">
        <Probe />
      </KitPlatformProvider>,
    );
    expect(screen.getByTestId('native')).toHaveTextContent('true');
    await rerender(
      <KitPlatformProvider platform="android">
        <Probe />
      </KitPlatformProvider>,
    );
    expect(screen.getByTestId('native')).toHaveTextContent('false');
  });

  it('a focused tab scene reports its measured bottom inset into the store', async () => {
    const Scene = withNativeTabScene(() => <Text>screen</Text>);
    (globalThis as { __measuredInsets?: unknown }).__measuredInsets = {
      top: 0,
      left: 0,
      right: 0,
      bottom: 97,
    };
    try {
      await render(<Scene />);
      expect(useNativeTabInsetStore.getState().bottom).toBe(97);
    } finally {
      delete (globalThis as { __measuredInsets?: unknown }).__measuredInsets;
    }
  });
});
