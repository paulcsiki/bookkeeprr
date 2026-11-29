import { act, renderHook } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Plus } from 'lucide-react-native';
import {
  LargeTitle,
  PushBar,
  ShellInsetsProvider,
  useShellInsets,
  SHELL_TRAILING_ANDROID,
} from '@/components/kit';
import { TABLET_NAV_KEY, useTabletNav } from '@/state/tabletNavStore';
import { useShellFab, useShellFabStore } from '@/state/shellFabStore';
import { renderKit, styleOf } from './helpers';

describe('ShellInsets', () => {
  it('is zero outside the tablet shell', async () => {
    const { result } = await renderHook(() => useShellInsets());
    expect(result.current).toEqual({ top: 0, trailing: 0 });
  });

  it('the Android shell reserves 112 for Activity + avatar', () => {
    expect(SHELL_TRAILING_ANDROID).toBe(112);
  });

  it('LargeTitle keeps the trailing room free', async () => {
    const plain = await renderKit(<LargeTitle title="Library" testID="lt-plain" />);
    expect(styleOf(plain.getByTestId('lt-plain')).paddingRight).toBe(0);
    const inShell = await renderKit(
      <ShellInsetsProvider value={{ top: 0, trailing: 112 }}>
        <LargeTitle title="Library" testID="lt-shell" />
      </ShellInsetsProvider>,
    );
    expect(styleOf(inShell.getByTestId('lt-shell')).paddingRight).toBe(112);
  });

  it('the Android PushBar keeps the trailing room free for its actions', async () => {
    const bar = (
      <PushBar backLabel="Library" onBack={() => undefined} title="Series" scrolled={false} />
    );
    const plain = await renderKit(bar, 'android');
    const row = plain.getByTestId('push-bar-title').parent!;
    expect(styleOf(row).paddingRight).toBe(4);
    const inShell = await renderKit(
      <ShellInsetsProvider value={{ top: 0, trailing: 112 }}>{bar}</ShellInsetsProvider>,
      'android',
    );
    expect(styleOf(inShell.getByTestId('push-bar-title').parent!).paddingRight).toBe(116);
  });
});

describe('tablet nav mode store', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useTabletNav.setState({ mode: 'compact', hydrated: false });
  });

  it('starts compact, toggles and persists', async () => {
    expect(useTabletNav.getState().mode).toBe('compact');
    useTabletNav.getState().toggle();
    expect(useTabletNav.getState().mode).toBe('expanded');
    await new Promise((r) => setTimeout(r, 0));
    expect(await AsyncStorage.getItem(TABLET_NAV_KEY)).toBe('expanded');
    useTabletNav.getState().toggle();
    expect(useTabletNav.getState().mode).toBe('compact');
  });

  it('hydrates the stored mode once and ignores junk', async () => {
    await AsyncStorage.setItem(TABLET_NAV_KEY, 'expanded');
    await useTabletNav.getState().hydrate();
    expect(useTabletNav.getState().mode).toBe('expanded');
    useTabletNav.setState({ mode: 'compact' });
    await useTabletNav.getState().hydrate(); // already hydrated
    expect(useTabletNav.getState().mode).toBe('compact');
    useTabletNav.setState({ mode: 'compact', hydrated: false });
    await AsyncStorage.setItem(TABLET_NAV_KEY, 'nonsense');
    await useTabletNav.getState().hydrate();
    expect(useTabletNav.getState().mode).toBe('compact');
  });
});

describe('useShellFab', () => {
  beforeEach(() => useShellFabStore.setState({ fab: null }));

  it('registers while mounted and clears on unmount', async () => {
    const fab = { icon: Plus, label: 'Add series', onPress: () => undefined };
    const { unmount } = await renderHook(() => useShellFab(fab));
    expect(useShellFabStore.getState().fab).toBe(fab);
    await act(async () => unmount());
    expect(useShellFabStore.getState().fab).toBeNull();
  });

  it('does not clear a FAB another screen registered since', async () => {
    const a = { icon: Plus, label: 'A', onPress: () => undefined };
    const b = { icon: Plus, label: 'B', onPress: () => undefined };
    const first = await renderHook(() => useShellFab(a));
    await renderHook(() => useShellFab(b));
    await act(async () => first.unmount());
    expect(useShellFabStore.getState().fab).toBe(b);
  });
});
