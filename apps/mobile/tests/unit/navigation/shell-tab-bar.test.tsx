import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';
import { ShellTabBar, searchScopeForTab } from '@/navigation/ShellTabBar';

const routes = ['Home', 'Library', 'Discover', 'Settings'].map((name) => ({
  key: `${name}-k`,
  name,
}));

function setup(index: number, platform: KitPlatform = 'ios', nested?: object) {
  const rootNavigate = jest.fn();
  const navigate = jest.fn();
  const emit = jest.fn(() => ({ defaultPrevented: false }));
  const stateRoutes = routes.map((r, i) => (i === index && nested ? { ...r, state: nested } : r));
  const props = {
    state: { index, routes: stateRoutes },
    navigation: { emit, navigate, getParent: () => ({ navigate: rootNavigate }) },
  } as unknown as BottomTabBarProps;
  return {
    rootNavigate,
    navigate,
    emit,
    ui: (
      <ThemeProvider>
        <KitPlatformProvider platform={platform}>
          <ShellTabBar {...props} />
        </KitPlatformProvider>
      </ThemeProvider>
    ),
  };
}

describe('ShellTabBar', () => {
  it('renders the four destinations; Activity and Add are gone', async () => {
    const { ui } = setup(0);
    await render(ui);
    for (const id of ['tab-home', 'tab-library', 'tab-discover', 'tab-settings', 'tab-search']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    expect(screen.queryByTestId('tab-activity')).toBeNull();
    expect(screen.queryByTestId('tab-add-fab')).toBeNull();
    expect(screen.getByTestId('tab-home').props.accessibilityState.selected).toBe(true);
  });

  it('switching tabs emits tabPress and navigates to the route', async () => {
    const { ui, emit, navigate } = setup(0);
    await render(ui);
    await fireEvent.press(screen.getByTestId('tab-discover'));
    expect(emit).toHaveBeenCalledWith({
      type: 'tabPress',
      target: 'Discover-k',
      canPreventDefault: true,
    });
    expect(navigate).toHaveBeenCalledWith('Discover');
  });

  it('re-tapping the focused tab only emits tabPress (pops its stack)', async () => {
    const { ui, emit, navigate } = setup(1);
    await render(ui);
    await fireEvent.press(screen.getByTestId('tab-library'));
    expect(emit).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('Search opens the root Search screen in Library scope from Home', async () => {
    const { ui, rootNavigate } = setup(0);
    await render(ui);
    await fireEvent.press(screen.getByTestId('tab-search'));
    expect(rootNavigate).toHaveBeenCalledWith('Search', { scope: 'library' });
  });

  it('Search starts in Discover scope from the Discover tab', async () => {
    const { ui, rootNavigate } = setup(2);
    await render(ui);
    await fireEvent.press(screen.getByTestId('tab-search'));
    expect(rootNavigate).toHaveBeenCalledWith('Search', { scope: 'discover' });
    expect(searchScopeForTab('settings')).toBe('library');
  });

  it('hides while the Reader is focused', async () => {
    const { ui } = setup(1, 'ios', {
      index: 1,
      routes: [{ name: 'LibraryHome' }, { name: 'Reader' }],
    });
    await render(ui);
    expect(screen.queryByTestId('tab-home')).toBeNull();
  });

  it('Android under the Reader: only a bottom safe-area spacer remains', async () => {
    const { ui } = setup(1, 'android', {
      index: 1,
      routes: [{ name: 'LibraryHome' }, { name: 'Reader' }],
    });
    await render(ui);
    expect(screen.queryByTestId('tab-home')).toBeNull();
    expect(screen.getByTestId('tab-bar-reader-inset')).toBeTruthy();
  });

  it('Android: M3 navigation bar without a Search button', async () => {
    const { ui } = setup(0, 'android');
    await render(ui);
    expect(screen.getByTestId('tab-home')).toBeTruthy();
    expect(screen.queryByTestId('tab-search')).toBeNull();
  });
});

describe('ShellTabBar keyboard (Android)', () => {
  const listeners: Record<string, () => void> = {};
  beforeEach(() => {
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((evt: string, cb: () => void) => {
      listeners[evt] = cb;
      return { remove: jest.fn() };
    }) as never);
  });
  afterEach(() => jest.restoreAllMocks());

  it('hides while the keyboard is up', async () => {
    const rn = jest.requireActual('react-native') as typeof import('react-native');
    const os = rn.Platform.OS;
    Object.defineProperty(rn.Platform, 'OS', { value: 'android', configurable: true });
    try {
      const { ui } = setup(0, 'android');
      await render(ui);
      expect(screen.getByTestId('tab-home')).toBeTruthy();
      await act(async () => listeners.keyboardDidShow?.());
      expect(screen.queryByTestId('tab-home')).toBeNull();
      await act(async () => listeners.keyboardDidHide?.());
      expect(screen.getByTestId('tab-home')).toBeTruthy();
    } finally {
      Object.defineProperty(rn.Platform, 'OS', { value: os, configurable: true });
    }
  });
});
