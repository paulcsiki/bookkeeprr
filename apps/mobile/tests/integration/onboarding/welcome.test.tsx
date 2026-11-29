import { Linking } from 'react-native';
import { render, screen, fireEvent, within } from '@testing-library/react-native';
import Welcome from '@/screens/onboarding/Welcome';
import { ThemeProvider } from '@/theme/ThemeProvider';

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return { ...actual, useNavigation: () => ({ navigate: mockNavigate }) };
});

beforeEach(() => jest.clearAllMocks());

function renderWelcome() {
  return render(
    <ThemeProvider>
      <Welcome />
    </ThemeProvider>,
  );
}

it('shows welcome content and both entry points', async () => {
  await renderWelcome();
  expect(screen.getByTestId('screen-welcome')).toBeTruthy();
  expect(screen.getByTestId('btn-scan-qr')).toBeTruthy();
  // The manual path keeps its historic testID; Maestro flows depend on it.
  expect(screen.getByTestId('btn-get-started')).toBeTruthy();
});

it('routes the scan path to the Scanner screen', async () => {
  await renderWelcome();
  await fireEvent.press(screen.getByTestId('btn-scan-qr'));
  expect(mockNavigate).toHaveBeenCalledWith('Scanner');
});

it('routes the manual path to the server address screen', async () => {
  await renderWelcome();
  await fireEvent.press(screen.getByTestId('btn-get-started'));
  expect(mockNavigate).toHaveBeenCalledWith('ServerUrl');
});

it('explains a server is needed and links the setup guide at bookkeeprr.com', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await renderWelcome();
  expect(screen.getByText("You'll need a bookkeeprr server")).toBeTruthy();
  await fireEvent.press(screen.getByTestId('welcome-server-help'));
  expect(open).toHaveBeenCalledWith('https://www.bookkeeprr.com');
});

it('shows a solid pill for each content type', async () => {
  await renderWelcome();
  for (const ty of ['manga', 'comic', 'novel', 'ebook', 'audio']) {
    expect(screen.getByTestId(`type-pill-${ty}`)).toBeTruthy();
  }
});

it('opens the address screen prefilled with a server refused at launch (MP3-4)', async () => {
  const { useOnboarding } = jest.requireActual(
    '@/state/onboardingStore',
  ) as typeof import('@/state/onboardingStore');
  useOnboarding.setState({ refusedServerUrl: 'http://bookkeeprr.example.com' });
  try {
    await renderWelcome();
    await fireEvent.press(screen.getByTestId('btn-get-started'));
    expect(mockNavigate).toHaveBeenCalledWith('ServerUrl', {
      initial: 'http://bookkeeprr.example.com',
    });
  } finally {
    useOnboarding.setState({ refusedServerUrl: null });
  }
});

it('puts the phone column in a ScrollView so a landscape window never loses its top', async () => {
  await renderWelcome();
  const scroll = screen.getByTestId('welcome-scroll');
  expect(scroll).toBeTruthy();
  // The headline and both actions live inside the scroller.
  expect(within(scroll).getByTestId('btn-scan-qr')).toBeTruthy();
  expect(within(scroll).getByTestId('btn-get-started')).toBeTruthy();
});
