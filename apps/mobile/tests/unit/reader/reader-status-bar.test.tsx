import { render } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import { ReaderStatusBar, readerStatusBarStyle } from '@/features/reader/ReaderStatusBar';

const mockBarStyles: string[] = [];
jest.mock('react-native/Libraries/Components/StatusBar/StatusBar', () => ({
  __esModule: true,
  default: (props: { barStyle: string }) => {
    mockBarStyles.push(props.barStyle);
    return null;
  },
}));

it('follows the reader page, not the app mode (MP2-4)', () => {
  expect(readerStatusBarStyle('paper')).toBe('dark-content');
  expect(readerStatusBarStyle('sepia')).toBe('dark-content');
  expect(readerStatusBarStyle('dark')).toBe('light-content');
  expect(readerStatusBarStyle('oled')).toBe('light-content');
});

it('a dark reader theme with the app in light mode gets light icons', async () => {
  mockBarStyles.length = 0;
  await render(
    <ThemeProvider initialMode="light">
      <ReaderThemeProvider initialThemeKey="oled" initialAuto={false}>
        <ReaderStatusBar />
      </ReaderThemeProvider>
    </ThemeProvider>,
  );
  expect(mockBarStyles.at(-1)).toBe('light-content');
});
