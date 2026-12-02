import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Appearance, Platform, Text, Pressable } from 'react-native';
import { ThemeProvider, useTokens, useTheme, accentFitsScheme } from '@/theme/ThemeProvider';
import * as SecureStore from '@/lib/secure-storage';

const mockSystem: { value: 'light' | 'dark' | null } = { value: 'light' };
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockSystem.value,
}));

function Probe() {
  const tokens = useTokens();
  const { accent, scheme, mode, setAccent, setScheme, setMode } = useTheme();
  return (
    <>
      <Text testID="primary">{tokens.primary}</Text>
      <Text testID="accent">{accent}</Text>
      <Text testID="scheme">{scheme}</Text>
      <Text testID="mode">{mode}</Text>
      <Pressable testID="set-foxed" onPress={() => setAccent('foxed')}>
        <Text>foxed</Text>
      </Pressable>
      <Pressable testID="set-system" onPress={() => setMode('system')}>
        <Text>system</Text>
      </Pressable>
      <Pressable testID="set-sumi" onPress={() => setAccent('sumi')}>
        <Text>sumi</Text>
      </Pressable>
      <Pressable testID="set-light" onPress={() => setScheme('light')}>
        <Text>light</Text>
      </Pressable>
      <Pressable testID="set-dark" onPress={() => setScheme('dark')}>
        <Text>dark</Text>
      </Pressable>
    </>
  );
}

describe('ThemeProvider', () => {
  it('provides tokens for default accent/scheme', async () => {
    await render(
      <ThemeProvider initialAccent="tsundoku" initialScheme="dark">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('primary').props.children).toBe('hsl(263 70% 60%)');
    expect(screen.getByTestId('accent').props.children).toBe('tsundoku');
    expect(screen.getByTestId('scheme').props.children).toBe('dark');
  });

  it('updates tokens on setAccent', async () => {
    await render(
      <ThemeProvider initialAccent="tsundoku" initialScheme="dark">
        <Probe />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByTestId('set-foxed'));
    await waitFor(() => expect(screen.getByTestId('accent').props.children).toBe('foxed'));
    // foxed maps to @bookkeeprr/tokens amber (canonical); was hsl(28 85% 58%) locally
    expect(screen.getByTestId('primary').props.children).toBe('hsl(38 82% 58%)');
  });

  it('updates tokens on setScheme', async () => {
    await render(
      <ThemeProvider initialAccent="tsundoku" initialScheme="dark">
        <Probe />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByTestId('set-light'));
    await waitFor(() => expect(screen.getByTestId('scheme').props.children).toBe('light'));
  });

  it('a fixed scheme is its own mode', async () => {
    await render(
      <ThemeProvider initialAccent="tsundoku" initialScheme="dark">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('mode').props.children).toBe('dark');
    await fireEvent.press(screen.getByTestId('set-light'));
    await waitFor(() => expect(screen.getByTestId('mode').props.children).toBe('light'));
  });

  it("'system' follows the phone's scheme", async () => {
    mockSystem.value = 'light';
    await render(
      <ThemeProvider initialAccent="tsundoku" initialScheme="dark">
        <Probe />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByTestId('set-system'));
    await waitFor(() => expect(screen.getByTestId('mode').props.children).toBe('system'));
    expect(screen.getByTestId('scheme').props.children).toBe('light');
  });

  it("'system' with no phone setting resolves to dark", async () => {
    mockSystem.value = null;
    await render(
      <ThemeProvider initialMode="system">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('scheme').props.children).toBe('dark');
    mockSystem.value = 'light';
  });

  it("tells the OS the app's scheme: forced modes force it, 'system' hands it back", async () => {
    const spy = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    try {
      mockSystem.value = 'light';
      await render(
        <ThemeProvider initialMode="dark">
          <Probe />
        </ThemeProvider>,
      );
      expect(spy).toHaveBeenLastCalledWith('dark');
      await fireEvent.press(screen.getByTestId('set-light'));
      await waitFor(() => expect(spy).toHaveBeenLastCalledWith('light'));
      // While forced, RN reports the forced value; going back to System must
      // read the real phone scheme (the mock stands in for the refreshed store).
      mockSystem.value = 'dark';
      await fireEvent.press(screen.getByTestId('set-system'));
      await waitFor(() => expect(spy).toHaveBeenLastCalledWith('unspecified'));
      await waitFor(() => expect(screen.getByTestId('scheme').props.children).toBe('dark'));
    } finally {
      spy.mockRestore();
      mockSystem.value = 'light';
    }
  });

  it('tells the OS the scheme on Android too (uiMode handled in place without recreation)', async () => {
    const spy = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      await render(
        <ThemeProvider initialMode="dark">
          <Probe />
        </ThemeProvider>,
      );
      expect(spy).toHaveBeenLastCalledWith('dark');
      await fireEvent.press(screen.getByTestId('set-light'));
      await waitFor(() => expect(screen.getByTestId('scheme').props.children).toBe('light'));
      expect(spy).toHaveBeenLastCalledWith('light');
      await fireEvent.press(screen.getByTestId('set-system'));
      await waitFor(() => expect(spy).toHaveBeenLastCalledWith('unspecified'));
    } finally {
      Platform.OS = os;
      spy.mockRestore();
    }
  });

  it('an accent that does not fit the scheme in effect goes back to the default', async () => {
    await render(
      <ThemeProvider initialAccent="tsundoku" initialScheme="light">
        <Probe />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByTestId('set-sumi'));
    await waitFor(() => expect(screen.getByTestId('accent').props.children).toBe('sumi'));
    await fireEvent.press(screen.getByTestId('set-dark'));
    await waitFor(() => expect(screen.getByTestId('accent').props.children).toBe('tsundoku'));
  });

  it('persists the mode and reads an older scheme-only value as a fixed pick', async () => {
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(
      JSON.stringify({ accent: 'sakura', scheme: 'light' }),
    );
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('mode').props.children).toBe('light'));
    expect(screen.getByTestId('accent').props.children).toBe('sakura');
    await fireEvent.press(screen.getByTestId('set-system'));
    await waitFor(() =>
      expect(SecureStore.setItemAsync).toHaveBeenLastCalledWith(
        'bookkeeprr.theme.v1',
        JSON.stringify({ accent: 'sakura', scheme: 'light', mode: 'system' }),
      ),
    );
  });

  it('accentFitsScheme: Sumi is light only, Shiro is dark only', () => {
    expect(accentFitsScheme('sumi', 'light')).toBe(true);
    expect(accentFitsScheme('sumi', 'dark')).toBe(false);
    expect(accentFitsScheme('galley', 'dark')).toBe(true);
    expect(accentFitsScheme('galley', 'light')).toBe(false);
    expect(accentFitsScheme('sakura', 'dark')).toBe(true);
  });

  it('throws if useTokens called outside provider', async () => {
    const Bad = () => {
      useTokens();
      return null;
    };
    await expect(render(<Bad />)).rejects.toThrow(/ThemeProvider/);
  });
});
