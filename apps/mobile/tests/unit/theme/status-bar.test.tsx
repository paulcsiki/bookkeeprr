import { render } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ThemedStatusBar, statusBarStyleFor } from '@/theme/ThemedStatusBar';

const mockBarStyles: string[] = [];
jest.mock('react-native/Libraries/Components/StatusBar/StatusBar', () => ({
  __esModule: true,
  default: (props: { barStyle: string }) => {
    mockBarStyles.push(props.barStyle);
    return null;
  },
}));

async function styleIn(scheme: 'light' | 'dark') {
  mockBarStyles.length = 0;
  await render(
    <ThemeProvider initialMode={scheme}>
      <ThemedStatusBar />
    </ThemeProvider>,
  );
  return mockBarStyles.at(-1);
}

it('maps the scheme to readable status bar icons', () => {
  expect(statusBarStyleFor('light')).toBe('dark-content');
  expect(statusBarStyleFor('dark')).toBe('light-content');
});

it('light mode renders dark status bar icons (not the old hardcoded light-content)', async () => {
  expect(await styleIn('light')).toBe('dark-content');
});

it('dark mode renders light status bar icons', async () => {
  expect(await styleIn('dark')).toBe('light-content');
});
