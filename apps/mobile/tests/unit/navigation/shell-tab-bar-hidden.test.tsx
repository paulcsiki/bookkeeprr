import { render, screen, act } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { ShellTabBar } from '@/navigation/ShellTabBar';
import { usePhoneTabInset } from '@/navigation/AppTabs';
import { useHideShellTabBar, useShellTabBarStore } from '@/state/shellTabBarStore';

const props = {
  state: {
    index: 0,
    routes: ['Home', 'Library', 'Discover', 'Settings'].map((n) => ({ key: n, name: n })),
  },
  navigation: { emit: jest.fn(), navigate: jest.fn(), getParent: () => undefined },
} as unknown as BottomTabBarProps;

function Inset() {
  return <Text testID="inset">{String(usePhoneTabInset().overlay)}</Text>;
}
function Hider({ hidden }: { hidden: boolean }) {
  useHideShellTabBar(hidden);
  return null;
}

function tree(hidden: boolean | null) {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform="ios">
        <ShellTabBar {...props} />
        <Inset />
        {hidden === null ? null : <Hider hidden={hidden} />}
      </KitPlatformProvider>
    </ThemeProvider>
  );
}

beforeEach(() => useShellTabBarStore.setState({ hidden: false }));

it('hides the bar and drops the overlay while a screen asks, restores on unmount', async () => {
  const { rerender } = await render(tree(null));
  expect(screen.getByTestId('tab-home')).toBeTruthy();
  expect(Number(screen.getByTestId('inset').props.children)).toBeGreaterThan(0);

  await rerender(tree(true));
  expect(screen.queryByTestId('tab-home')).toBeNull();
  expect(screen.getByTestId('inset')).toHaveTextContent('0');

  await rerender(tree(false));
  expect(screen.getByTestId('tab-home')).toBeTruthy();

  await rerender(tree(true));
  expect(screen.queryByTestId('tab-home')).toBeNull();
  await rerender(tree(null));
  expect(screen.getByTestId('tab-home')).toBeTruthy();
  await act(async () => undefined);
});
