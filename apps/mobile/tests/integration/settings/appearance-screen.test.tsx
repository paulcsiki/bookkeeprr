import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import Appearance from '@/screens/settings/Appearance';
import { ThemeProvider } from '@/theme/ThemeProvider';

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: mockGoBack,
      reset: jest.fn(),
      setOptions: jest.fn(),
      addListener: jest.fn(() => () => undefined),
      isFocused: () => true,
    }),
    useRoute: () => ({ params: {}, key: 'mock-route', name: 'Appearance' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useIsFocused: () => true,
  };
});

beforeEach(() => {
  mockGoBack.mockClear();
});

async function renderScreen() {
  let utils!: ReturnType<typeof render>;
  await act(async () => {
    utils = render(
      <ThemeProvider>
        <Appearance />
      </ThemeProvider>,
    );
  });
  return utils;
}

it('renders the Appearance screen with mode cards and labelled accents', async () => {
  await renderScreen();
  expect(screen.getByTestId('screen-appearance')).toBeTruthy();
  for (const id of ['mode-light', 'mode-dark', 'mode-system']) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  expect(screen.getByText('Match system')).toBeTruthy();
  for (const label of ['Tsundoku', 'Kohaku', 'Sakura', 'Asagi', 'Sora', 'Moegi', 'Shiro', 'Sumi']) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  // The default is a fixed dark scheme.
  expect(screen.getByTestId('mode-dark').props.accessibilityState.selected).toBe(true);
});

it('selecting an accent swatch marks it active', async () => {
  await renderScreen();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('swatch-sakura'));
  });
  await waitFor(() => {
    expect(screen.getByTestId('swatch-sakura').props.accessibilityState?.selected).toBe(true);
  });
});

it('light mode enables Sumi and disables Shiro, with a note', async () => {
  await renderScreen();
  expect(screen.getByTestId('swatch-sumi').props.accessibilityState?.disabled).toBe(true);
  expect(screen.getByText('Sumi only works in light mode.')).toBeTruthy();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('mode-light'));
  });
  await waitFor(() => {
    expect(screen.getByTestId('swatch-galley').props.accessibilityState?.disabled).toBe(true);
    expect(screen.getByTestId('swatch-sumi').props.accessibilityState?.disabled).toBe(false);
  });
  expect(screen.getByText('Shiro only works in dark mode.')).toBeTruthy();
});

it('Match system selects that card and follows the phone', async () => {
  await renderScreen();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('mode-system'));
  });
  await waitFor(() =>
    expect(screen.getByTestId('mode-system').props.accessibilityState?.selected).toBe(true),
  );
  expect(screen.getByTestId('mode-dark').props.accessibilityState?.selected).toBe(false);
});

it('switching to dark while on Sumi moves the accent back to Tsundoku', async () => {
  await renderScreen();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('mode-light'));
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('swatch-sumi'));
  });
  await waitFor(() =>
    expect(screen.getByTestId('swatch-sumi').props.accessibilityState?.selected).toBe(true),
  );
  await act(async () => {
    await fireEvent.press(screen.getByTestId('mode-dark'));
  });
  await waitFor(() =>
    expect(screen.getByTestId('swatch-tsundoku').props.accessibilityState?.selected).toBe(true),
  );
});

it('back calls goBack', async () => {
  await renderScreen();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('back-button'));
  });
  expect(mockGoBack).toHaveBeenCalled();
});
