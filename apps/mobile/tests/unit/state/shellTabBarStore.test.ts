import { renderHook } from '@testing-library/react-native';
import { useHideShellTabBar, useShellTabBarStore } from '@/state/shellTabBarStore';

beforeEach(() => useShellTabBarStore.setState({ hidden: false, count: 0 }));

it('two hiders: the bar returns only after both release', async () => {
  const a = await renderHook(() => useHideShellTabBar(true));
  const b = await renderHook(() => useHideShellTabBar(true));
  expect(useShellTabBarStore.getState().hidden).toBe(true);
  await a.unmount();
  expect(useShellTabBarStore.getState().hidden).toBe(true);
  await b.unmount();
  expect(useShellTabBarStore.getState().hidden).toBe(false);
  expect(useShellTabBarStore.getState().count).toBe(0);
});

it('a caller with hidden=false never hides the bar', async () => {
  await renderHook(() => useHideShellTabBar(false));
  expect(useShellTabBarStore.getState().hidden).toBe(false);
});
