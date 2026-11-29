import { Pressable, Text } from 'react-native';
import { NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { PaneProvider, ShellInsetsProvider, Screen } from '@/components/kit';
import { renderKit, styleOf } from './helpers';

// The global setup stubs react-navigation; this suite drives a real navigator.
jest.mock('@react-navigation/native', () => jest.requireActual('@react-navigation/native'));

const Stack = createNativeStackNavigator();

function Root() {
  const nav = useNavigation<{ navigate: (n: string) => void; goBack: () => void }>();
  return (
    <Screen
      testID="screen-root"
      title="Accounts"
      back={{ label: 'Settings', onPress: () => nav.goBack() }}
      actions={<Text>root-action</Text>}
      floating={<Text>float</Text>}
    >
      <Pressable testID="to-child" onPress={() => nav.navigate('Child')}>
        <Text>open</Text>
      </Pressable>
    </Screen>
  );
}
function Child() {
  const nav = useNavigation<{ goBack: () => void }>();
  return (
    <Screen
      testID="screen-child"
      title="Two-factor"
      back={{ label: 'Accounts', onPress: () => nav.goBack() }}
    >
      <Text>child body</Text>
    </Screen>
  );
}

function host(kind: 'pane' | 'column', trailing = 0) {
  return (
    <ShellInsetsProvider value={{ top: 0, trailing }}>
      <PaneProvider value={{ kind, maxWidth: 680 }}>
        <NavigationContainer>
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            <Stack.Screen name="Root" component={Root} />
            <Stack.Screen name="Child" component={Child} />
          </Stack.Navigator>
        </NavigationContainer>
      </PaneProvider>
    </ShellInsetsProvider>
  );
}

describe('Screen in a master-detail pane', () => {
  it('draws the pane header (title, actions) instead of the push bar and large title', async () => {
    const { getByTestId, getByText, queryByTestId } = await renderKit(host('pane'));
    await waitFor(() => expect(getByTestId('pane-header')).toBeTruthy());
    expect(getByTestId('pane-header-title').props.children).toBe('Accounts');
    expect(styleOf(getByTestId('pane-header-title')).fontSize).toBe(28);
    expect(getByText('root-action')).toBeTruthy();
    expect(queryByTestId('push-bar')).toBeNull();
    expect(queryByTestId('large-title')).toBeNull();
    expect(queryByTestId('compact-title-bar')).toBeNull();
  });

  it('shows no back button at the pane root, and one below it that pops the pane stack', async () => {
    const { getByTestId, queryByTestId, getByText } = await renderKit(host('pane'));
    await waitFor(() => expect(getByTestId('pane-header')).toBeTruthy());
    expect(queryByTestId('back-button')).toBeNull();
    await fireEvent.press(getByTestId('to-child'));
    await waitFor(() => expect(getByText('child body')).toBeTruthy());
    expect(queryByTestId('back-button')).toBeTruthy();
    await fireEvent.press(getByTestId('back-button'));
    await waitFor(() => expect(queryByTestId('back-button')).toBeNull());
  });

  it('centres the content in a 680 column and the floating bar with it', async () => {
    const { getByTestId } = await renderKit(host('pane'));
    await waitFor(() => expect(getByTestId('screen-root-floating')).toBeTruthy());
    const bar = getByTestId('screen-root-floating').children[0] as never as {
      props: { style?: unknown };
    };
    expect(styleOf(bar).maxWidth).toBe(680);
    expect(styleOf(bar).alignSelf).toBe('center');
  });

  it('Android: keeps the shell trailing room free on the header and uses the 22px title', async () => {
    const { getByTestId } = await renderKit(host('pane', 112), 'android');
    await waitFor(() => expect(getByTestId('pane-header')).toBeTruthy());
    expect(styleOf(getByTestId('pane-header')).paddingRight).toBe(136);
    expect(styleOf(getByTestId('pane-header-title')).fontSize).toBe(22);
  });
});

describe('Screen in a readable column', () => {
  it('keeps the push bar and the large title', async () => {
    const { getByTestId } = await renderKit(host('column'));
    await waitFor(() => expect(getByTestId('push-bar')).toBeTruthy());
    expect(getByTestId('large-title')).toBeTruthy();
  });
});
